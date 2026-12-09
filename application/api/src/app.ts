import express, { type RequestHandler, type ErrorRequestHandler } from 'express';
import cors from 'cors';
import type { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { context, propagation } from '@opentelemetry/api';
import { z } from 'zod';
import { loginLimit } from './login-limit.js';
import { ApiError } from './errors.js';
import { checkout } from './checkout.js';
import { validPng, type ImageStore } from './images.js';
import { telemetry } from './telemetry.js';
type AuthUser={id:string;email:string;role:'customer'|'admin'};
declare global { namespace Express { interface Request { user?: AuthUser } } }
const idSchema=z.union([z.string().regex(/^[1-9][0-9]{0,18}$/),z.number().int().positive().max(Number.MAX_SAFE_INTEGER).transform(String)]).refine(v=>BigInt(v)<=9223372036854775807n);
const integer=z.number().int().min(0).max(2147483647);
const imageUrl=z.string().max(2048).refine(value=>/^\/api\/images\/[0-9a-f-]{36}\.png$/.test(value)||(/^https?:\/\//.test(value)&&URL.canParse(value)));
const productSchema=z.object({sku:z.string().trim().min(1).max(100),name:z.string().trim().min(1).max(200),description:z.string().max(10000).optional(),price_minor:integer,stock:integer,image_url:imageUrl.nullable().optional()}).strict();
const loginSchema=z.object({email:z.string().email().max(254).transform(v=>v.trim().toLowerCase()),password:z.string().min(8).max(72).refine(value=>Buffer.byteLength(value,'utf8')<=72)}).strict();
const claimsSchema=z.object({id:z.uuid(),email:z.string().email(),role:z.enum(['customer','admin']),exp:z.number().int(),iat:z.number().int()});
const orderSchema=z.object({items:z.array(z.object({product_id:idSchema,quantity:z.number().int().min(1).max(1000000)}).strict()).min(1).max(100)}).strict().refine(v=>new Set(v.items.map(i=>i.product_id)).size===v.items.length);
const fields='id,sku,name,description,price_minor,stock,image_url,image_key';
function parse<T>(schema:z.ZodType<T>,value:unknown):T {const r=schema.safeParse(value);if(!r.success)throw new ApiError(400,'INVALID_INPUT','Invalid request input');return r.data;}
export function createApp({pool,secret,images,log=entry=>console.log(JSON.stringify(entry))}:{pool:Pool;secret:string;images?:ImageStore;log?:(entry:object)=>void}) {
  const app=express();app.disable('x-powered-by');
  const metrics=telemetry(log);app.use(metrics.middleware);app.use(cors());
  const auth:RequestHandler=async(req,res,next)=>{
    const value=req.header('authorization');
    if(!value)throw new ApiError(401,'UNAUTHORIZED','Authentication required');
    const match=/^Bearer ([^\s]+)$/i.exec(value);
    if(!match)throw new ApiError(401,'INVALID_TOKEN','Invalid authentication token');
    let claims:AuthUser;
    try {
      const payload=jwt.verify(match[1],secret,{algorithms:['HS256'],issuer:'nexus-api',audience:'nexus-commerce'});
      const parsed=claimsSchema.safeParse(payload);
      if(!parsed.success)throw new Error('claims');
      claims=parsed.data;
    } catch(error) {throw new ApiError(401,error instanceof jwt.TokenExpiredError?'TOKEN_EXPIRED':'INVALID_TOKEN','Invalid or expired authentication token');}
    const result=await pool.query('SELECT id,email,role FROM users WHERE id=$1',[claims.id]);
    if(!result.rowCount)throw new ApiError(401,'INVALID_TOKEN','Invalid authentication token');
    req.user=result.rows[0];next();
  };
  const admin:RequestHandler=(req,_res,next)=>{if(req.user?.role!=='admin')throw new ApiError(403,'FORBIDDEN','Admin role required');next();};
  const saveImage: RequestHandler = async(req,res) => {
    if(!Buffer.isBuffer(req.body)||!validPng(req.body))throw new ApiError(400,'INVALID_IMAGE','A valid PNG image is required');
    if(!images)throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable');
    const id=parse(idSchema,req.params.id);
    const exists=await pool.query('SELECT id FROM products WHERE id=$1 AND deleted_at IS NULL',[id]);
    if(!exists.rowCount)throw new ApiError(404,'NOT_FOUND','Product not found');
    const key=randomUUID()+'.png';
    try {
      await images.put(key,req.body);
      const imageUrl='/api/products/'+id+'/image';
      await pool.query('UPDATE products SET image_key=$1,image_url=$2 WHERE id=$3',[key,imageUrl,id]);
      res.status(201).json({data:{image_key:key,image_url:imageUrl}});
    } catch { throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable'); }
  };
  app.post('/api/admin/products/:id/image',auth,admin,(req,_res,next)=>{if(!req.is('image/png'))throw new ApiError(415,'UNSUPPORTED_MEDIA_TYPE','Content-Type must be image/png');next();},express.raw({type:'image/png',limit:'2mb'}),saveImage);
  app.post('/api/admin/images/:id',auth,admin,(req,_res,next)=>{if(!req.is('image/png'))throw new ApiError(415,'UNSUPPORTED_MEDIA_TYPE','Content-Type must be image/png');next();},express.raw({type:'image/png',limit:'2mb'}),saveImage);
  const sendProductImage: RequestHandler = async(req,res) => {
    const id=parse(idSchema,req.params.id);
    const result=await pool.query('SELECT image_key FROM products WHERE id=$1 AND deleted_at IS NULL',[id]);
    if(!result.rowCount)throw new ApiError(404,'NOT_FOUND','Product not found');
    if(!result.rows[0].image_key)throw new ApiError(404,'NOT_FOUND','Product image not found');
    if(!images)throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable');
    let body: Uint8Array|undefined;
    try { body=await images.get(result.rows[0].image_key); } catch { throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable'); }
    if(!body)throw new ApiError(404,'NOT_FOUND','Product image not found');
    res.set({'Content-Type':'image/png','X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=31536000, immutable'}).send(Buffer.from(body));
  };
  app.get('/api/products/:id/image',sendProductImage);
  app.get('/api/images/:key',async(req,res)=>{
    const key=parse(z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/),req.params.key);
    if(!images)throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable');
    let body;try{body=await images.get(key);}catch{throw new ApiError(503,'STORAGE_UNAVAILABLE','Image storage is unavailable');}
    if(!body)throw new ApiError(404,'NOT_FOUND','Image not found');
    res.set({'Content-Type':'image/png','X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=31536000, immutable'}).send(Buffer.from(body));
  });
  app.use(express.json({limit:'64kb'}));
  app.get('/health',(_req,res)=>res.json({status:'ok'}));
  app.get('/ready',async(_req,res)=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{await Promise.race([Promise.all([pool.query('SELECT 1'),images?.ready()]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),2000);})]);res.json({status:'ready'});}
    catch{res.status(503).json({code:'NOT_READY',message:'Dependencies unavailable',requestId:res.getHeader('x-request-id')});}
    finally{clearTimeout(timer);}
  });
  app.get('/metrics',(_req,res)=>res.type('text/plain; version=0.0.4').send(metrics.render()));
  app.use('/api/auth',loginLimit());
  app.post('/api/auth/register',async(req,res)=>{
    const p=parse(loginSchema,req.body);const hash=await bcrypt.hash(p.password,10);
    try{const result=await pool.query('INSERT INTO users(email,password_hash,role) VALUES($1,$2,\'customer\') RETURNING id,email,role',[p.email,hash]);res.status(201).json({data:result.rows[0]});}
    catch(error){if((error as {code?:string}).code==='23505')throw new ApiError(409,'EMAIL_EXISTS','Email is already registered');throw error;}
  });
  app.post('/api/auth/login',async(req,res)=>{
    const p=parse(loginSchema,req.body);const result=await pool.query('SELECT id,email,password_hash,role FROM users WHERE email=$1',[p.email]);const row=result.rows[0];
    if(!row||!await bcrypt.compare(p.password,row.password_hash))throw new ApiError(401,'INVALID_CREDENTIALS','Email or password is incorrect');
    const user:AuthUser={id:row.id,email:row.email,role:row.role};
    res.json({data:{token:jwt.sign(user,secret,{algorithm:'HS256',expiresIn:'2h',issuer:'nexus-api',audience:'nexus-commerce'}),user}});
  });
  app.get('/api/products',async(req,res)=>{
    const p=parse(z.object({limit:z.coerce.number().int().min(1).max(100).default(20),offset:z.coerce.number().int().min(0).max(1000000).default(0)}),req.query);
    const result=await pool.query(`SELECT ${fields} FROM products WHERE deleted_at IS NULL ORDER BY id LIMIT $1 OFFSET $2`,[p.limit,p.offset]);res.json({data:result.rows,pagination:p});
  });
  app.get('/api/products/:id',async(req,res)=>{
    const id=parse(idSchema,req.params.id);const result=await pool.query(`SELECT ${fields} FROM products WHERE id=$1 AND deleted_at IS NULL`,[id]);
    if(!result.rowCount)throw new ApiError(404,'NOT_FOUND','Product not found');res.json({data:result.rows[0]});
  });
  app.post('/api/admin/products',auth,admin,async(req,res)=>{
    const p=parse(productSchema,req.body);const result=await pool.query(`INSERT INTO products(sku,name,description,price_minor,stock,image_url,image_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${fields}`,[p.sku,p.name,p.description??'',p.price_minor,p.stock,p.image_url??null,p.image_url?.startsWith('/api/images/')?p.image_url.slice('/api/images/'.length):null]);res.status(201).json({data:result.rows[0]});
  });
  app.patch('/api/admin/products/:id',auth,admin,async(req,res)=>{
    const id=parse(idSchema,req.params.id);const p=parse(productSchema.partial().refine(v=>Object.keys(v).length>0),req.body);
    const entries=Object.entries(p);if('image_url' in p)entries.push(['image_key',p.image_url?.startsWith('/api/images/')?p.image_url.slice('/api/images/'.length):null]);const assignments=entries.map(([key],i)=>`${key}=$${i+1}`).join(',');
    const result=await pool.query(`UPDATE products SET ${assignments} WHERE id=$${entries.length+1} AND deleted_at IS NULL RETURNING ${fields}`,[...entries.map(([,v])=>v),id]);
    if(!result.rowCount)throw new ApiError(404,'NOT_FOUND','Product not found');res.json({data:result.rows[0]});
  });
  app.delete('/api/admin/products/:id',auth,admin,async(req,res)=>{
    const id=parse(idSchema,req.params.id);const result=await pool.query('UPDATE products SET deleted_at=NOW() WHERE id=$1 AND deleted_at IS NULL RETURNING id',[id]);
    if(!result.rowCount)throw new ApiError(404,'NOT_FOUND','Product not found');res.status(204).end();
  });
  app.post('/api/orders',auth,async(req,res)=>{
    const p=parse(orderSchema,req.body);const key=parse(z.string().regex(/^[\x21-\x7e]{1,128}$/),req.header('idempotency-key'));
    const carrier:Record<string,string>={};propagation.inject(context.active(),carrier);
    const result=await checkout(pool,req.user!.id,key,p.items,carrier.traceparent);res.status(result.idempotent?200:201).json(result);
  });
  app.get('/api/orders/:id',auth,async(req,res)=>{
    const id=parse(z.uuid(),req.params.id);const result=await pool.query('SELECT id,user_id,status,total_minor,idempotency_key,created_at FROM orders WHERE id=$1 AND (user_id=$2 OR $3::boolean)',[id,req.user!.id,req.user!.role==='admin']);
    if(!result.rowCount)throw new ApiError(404,'NOT_FOUND','Order not found');
    const items=await pool.query('SELECT product_id,quantity,unit_price_minor FROM order_items WHERE order_id=$1 ORDER BY product_id',[id]);res.json({data:{...result.rows[0],items:items.rows}});
  });
  app.use((_req,_res,next)=>next(new ApiError(404,'NOT_FOUND','Route not found')));
  const handler:ErrorRequestHandler=(error,_req,res,_next)=>{
    if(res.headersSent)return;
    let e=error instanceof ApiError?error:undefined;
    if(!e&&error.type==='entity.too.large')e=new ApiError(413,'PAYLOAD_TOO_LARGE','Request body is too large');
    if(!e&&error.type==='entity.parse.failed')e=new ApiError(400,'INVALID_JSON','Request body is not valid JSON');
    if(!e&&error.code==='23505')e=new ApiError(409,'PRODUCT_EXISTS','SKU already exists');
    if(!e&&(['ECONNREFUSED','ETIMEDOUT','57P01','53300','55P03','57014','40P01'].includes(error.code)||String(error.code).startsWith('08')))e=new ApiError(503,'DEPENDENCY_UNAVAILABLE','Service temporarily unavailable');
    if(!e)e=new ApiError(500,'INTERNAL_ERROR','Unable to complete request');
    if(e.status===401)res.setHeader('WWW-Authenticate','Bearer');
    res.status(e.status).json({code:e.code,message:e.message,requestId:res.getHeader('x-request-id')});
  };app.use(handler);return app;
}

