import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
const require=createRequire(new URL('../../application/api/package.json',import.meta.url));
const {Pool}=require('pg');
const jwt=require('jsonwebtoken');
const bcrypt=require('bcryptjs');
import { createApp } from '../../application/api/src/app.js';
import { S3ImageStore } from '../../application/api/src/images.js';
const connectionString=process.env.TEST_DATABASE_URL;
if(!connectionString)throw new Error('TEST_DATABASE_URL is required; use a disposable PostgreSQL database');
const schema='api_test_'+randomUUID().replaceAll('-','');
const control=new Pool({connectionString});
const pool=new Pool({connectionString,options:`-c search_path=${schema},public`,max:20,connectionTimeoutMillis:1500,statement_timeout:10000});
const secret=randomUUID()+randomUUID();
let server:any,base:string,customer:string,other:string,admin:string,userId:string;
const logs:object[]=[];
const memory=new Map<string,Buffer>();
const images=process.env.TEST_S3_ENDPOINT?new S3ImageStore(process.env.S3_BUCKET??'nexus-images',process.env.TEST_S3_ENDPOINT,process.env.S3_ACCESS_KEY!,process.env.S3_SECRET_KEY!):{put:async(k:string,b:Buffer)=>{memory.set(k,b);},get:async(k:string)=>memory.get(k),ready:async()=>{}};
async function request(path:string,options:{method?:string;token?:string;body?:unknown;key?:string;headers?:Record<string,string>}={}) {
 const headers:Record<string,string>={...options.headers};if(options.token)headers.authorization='Bearer '+options.token;if(options.key)headers['idempotency-key']=options.key;
 let body:any;if(options.body!==undefined){headers['content-type']??='application/json';body=typeof options.body==='string'||Buffer.isBuffer(options.body)?options.body:JSON.stringify(options.body);}
 const response=await fetch(base+path,{method:options.method??'GET',headers,body});
 const value=response.status===204?null:response.headers.get('content-type')?.includes('json')?await response.json():await response.text();return {status:response.status,body:value,headers:response.headers};
}
async function product(stock=100){const r=await request('/api/admin/products',{method:'POST',token:admin,body:{sku:randomUUID(),name:'Test product',price_minor:25,stock}});assert.equal(r.status,201);return r.body.data;}
const cart=(id:string,quantity=1)=>({items:[{product_id:id,quantity}]});
before(async()=>{
 await control.query(`CREATE SCHEMA ${schema}`);
 for(const file of ['001_initial.sql','002_api.sql'])await pool.query(await readFile(new URL('../../application/db/migrations/'+file,import.meta.url),'utf8'));
 const password=await bcrypt.hash('integration-password',4);
 for(const role of ['customer','customer','admin']){
  const r=await pool.query('INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING id,email,role',[randomUUID()+'@example.test',password,role]);const user=r.rows[0];
  const token=jwt.sign(user,secret,{issuer:'nexus-api',audience:'nexus-commerce',expiresIn:'1h'});
  if(role==='admin')admin=token;else if(!customer){customer=token;userId=user.id;}else other=token;
 }
 const app=createApp({pool,secret,images,log:entry=>logs.push(entry)});
 server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));await pool.end();await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await control.end();});
test('concurrent replay creates exactly one order, debit and outbox event',async()=>{
 const p=await product();const key=randomUUID();
 const results=await Promise.all(Array.from({length:12},()=>request('/api/orders',{method:'POST',token:customer,key,body:cart(p.id,2)})));
 assert.equal(results.filter(r=>r.status===201).length,1);assert.equal(results.filter(r=>r.status===200).length,11);
 const ids=new Set(results.map(r=>r.body.data.id));assert.equal(ids.size,1);
 assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1',[p.id])).rows[0].stock,98);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM outbox WHERE payload->>'orderId'=$1",[[...ids][0]])).rows[0].n,1);
 const conflict=await request('/api/orders',{method:'POST',token:customer,key,body:cart(p.id,3)});assert.equal(conflict.status,409);assert.equal(conflict.body.code,'IDEMPOTENCY_CONFLICT');
 const scoped=await request('/api/orders',{method:'POST',token:other,key,body:cart(p.id,1)});assert.equal(scoped.status,201);
});
test('opposite cart ordering does not deadlock and canonical replay succeeds',async()=>{
 const a=await product(),b=await product();const key=randomUUID();const items=[{product_id:a.id,quantity:1},{product_id:b.id,quantity:1}];
 const results=await Promise.all(Array.from({length:10},(_,i)=>request('/api/orders',{method:'POST',token:customer,key:i===0?key:randomUUID(),body:{items:i%2?items:[...items].reverse()}})));
 assert.ok(results.every(r=>r.status===201));assert.equal((await request('/api/orders',{method:'POST',token:customer,key,body:{items}})).status,200);
});
test('stock competition, rollback and duplicate item validation',async()=>{
 const p=await product(1);const results=await Promise.all([1,2].map(()=>request('/api/orders',{method:'POST',token:customer,key:randomUUID(),body:cart(p.id)})));
 assert.deepEqual(results.map(r=>r.status).sort(),[201,422]);assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1',[p.id])).rows[0].stock,0);
 const duplicate=await request('/api/orders',{method:'POST',token:customer,key:randomUUID(),body:{items:[...cart(p.id).items,...cart(p.id).items]}});assert.equal(duplicate.status,400);
 const a=await product(10),b=await product(0);const key=randomUUID();
 const failed=await request('/api/orders',{method:'POST',token:customer,key,body:{items:[...cart(a.id).items,...cart(b.id).items]}});assert.equal(failed.status,422);
 assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1',[a.id])).rows[0].stock,10);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM orders WHERE idempotency_key=$1',[key])).rows[0].n,0);
});
test('auth rejects missing, malformed, expired and invalid claims; role and ownership checks',async()=>{
 assert.equal((await request('/api/admin/products',{method:'POST',body:{}})).status,401);
 assert.equal((await request('/api/admin/products',{method:'POST',token:customer,body:{}})).status,403);
 const claims={id:userId,email:'test@example.test',role:'customer'};
 for(const token of ['garbage',jwt.sign(claims,secret,{expiresIn:-1,issuer:'nexus-api',audience:'nexus-commerce'}),jwt.sign({...claims,role:'superadmin'},secret,{expiresIn:100,issuer:'nexus-api',audience:'nexus-commerce'}),jwt.sign(claims,secret,{algorithm:'HS384',expiresIn:100,issuer:'nexus-api',audience:'nexus-commerce'}),jwt.sign(claims,secret,{expiresIn:100,issuer:'wrong',audience:'nexus-commerce'}),jwt.sign(claims,secret,{issuer:'nexus-api',audience:'nexus-commerce'})]){
  const r=await request('/api/orders/'+randomUUID(),{token});assert.equal(r.status,401);assert.ok(r.body.requestId);assert.equal(r.headers.get('www-authenticate'),'Bearer');
 }
 const p=await product();const created=await request('/api/orders',{method:'POST',token:customer,key:randomUUID(),body:cart(p.id)});
 assert.equal((await request('/api/orders/'+created.body.data.id,{token:other})).status,404);
 assert.equal((await request('/api/orders/'+created.body.data.id,{token:admin})).status,200);
});
test('soft deletion retains order items and hides catalog product',async()=>{
 const p=await product();const order=await request('/api/orders',{method:'POST',token:customer,key:randomUUID(),body:cart(p.id)});
 assert.equal((await request('/api/admin/products/'+p.id,{method:'PATCH',token:admin,body:{name:'Updated',image_url:null}})).status,200);
 assert.equal((await request('/api/admin/products/'+p.id,{method:'DELETE',token:admin})).status,204);
 assert.equal((await request('/api/products/'+p.id)).status,404);
 assert.equal((await request('/api/orders',{method:'POST',token:customer,key:randomUUID(),body:cart(p.id)})).status,422);
 const retained=await request('/api/orders/'+order.body.data.id,{token:customer});assert.equal(retained.body.data.items[0].product_id,p.id);
});
test('PNG upload requires admin and public proxy returns stored content',async()=>{
 const chunk=(type:string,data:Buffer)=>{const result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);result.write(type,4);data.copy(result,8);return result;};
 const header=Buffer.from('00000001000000010806000000','hex');
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,255,0,0,255]))),chunk('IEND',Buffer.alloc(0))]);
 // Compute PNG checksums on a generated one-pixel RGBA fixture.
 for(let offset=8;offset+12<=png.length;){const end=offset+8+png.readUInt32BE(offset);let crc=0xffffffff;for(const byte of png.subarray(offset+4,end)){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}png.writeUInt32BE((crc^0xffffffff)>>>0,end);offset=end+4;}
 const options={method:'POST',body:png,headers:{'content-type':'image/png'}};
 assert.equal((await request('/api/admin/images',options)).status,401);
 assert.equal((await request('/api/admin/images',{...options,token:customer})).status,403);
 assert.equal((await request('/api/admin/images',{...options,token:admin,body:Buffer.from('bad')})).status,400);
 const upload=await request('/api/admin/images',{...options,token:admin});assert.equal(upload.status,201);
 const image=await fetch(base+upload.body.data.image_url);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
});
test('malformed JSON, pagination, metrics and logs have bounded safe shapes',async()=>{
 const bad=await request('/api/auth/login',{method:'POST',body:'{',headers:{'x-request-id':'test-request'}});assert.equal(bad.status,400);assert.equal(bad.body.code,'INVALID_JSON');assert.equal(bad.body.requestId,'test-request');
 assert.equal((await request('/api/products?limit=101')).status,400);
 assert.equal((await request('/api/products/9223372036854775808')).status,400);
 assert.equal((await request('/health')).status,200);assert.equal((await request('/ready')).status,200);
 const metrics=await request('/metrics');assert.match(metrics.body,/nexus_http_requests_total/);assert.match(metrics.body,/route="\/api\/products\/:id"/);
 assert.ok(logs.length>0);assert.ok(!JSON.stringify(logs).includes(customer));assert.ok(!JSON.stringify(logs).includes('password'));
});
test('registration/login errors and role cannot be chosen by a customer',async()=>{
 const email=randomUUID()+'@example.test';const credentials={email,password:'integration-password'};
 assert.equal((await request('/api/auth/register',{method:'POST',body:{...credentials,role:'admin'}})).status,400);
 const registered=await request('/api/auth/register',{method:'POST',body:credentials});assert.equal(registered.status,201);assert.equal(registered.body.data.role,'customer');
 assert.equal((await request('/api/auth/register',{method:'POST',body:credentials})).status,409);
 assert.equal((await request('/api/auth/login',{method:'POST',body:{...credentials,password:'wrong-password'}})).status,401);
 const login=await request('/api/auth/login',{method:'POST',body:credentials});assert.equal(login.status,200);
 assert.equal((await request('/api/admin/products',{method:'POST',token:login.body.data.token,body:{}})).status,403);
 let limited;for(let i=0;i<10;i++)limited=await request('/api/auth/login',{method:'POST',body:credentials});assert.equal(limited!.status,429);assert.ok(limited!.headers.get('retry-after'));
});
test('concurrent mismatched payloads conflict without second stock debit',async()=>{
 const p=await product();const key=randomUUID();const results=await Promise.all([1,2].map(quantity=>request('/api/orders',{method:'POST',token:customer,key,body:cart(p.id,quantity)})));
 assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 const count=await pool.query('SELECT count(*)::int AS n FROM orders WHERE user_id=$1 AND idempotency_key=$2',[userId,key]);assert.equal(count.rows[0].n,1);
});
test('order total overflow rolls back and a failed key can be retried',async()=>{
 const p=await product(2);await pool.query('UPDATE products SET price_minor=2147483647 WHERE id=$1',[p.id]);const key=randomUUID();
 const failed=await request('/api/orders',{method:'POST',token:customer,key,body:cart(p.id,2)});assert.equal(failed.status,422);assert.equal(failed.body.code,'ORDER_TOO_LARGE');
 assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1',[p.id])).rows[0].stock,2);
 assert.equal((await request('/api/orders',{method:'POST',token:customer,key,body:cart(p.id,1)})).status,201);
});
