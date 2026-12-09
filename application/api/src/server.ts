import { Pool } from 'pg';
import { readConfig } from './config.js';
import { createApp } from './app.js';
import { S3ImageStore } from './images.js';
const config=readConfig(process.env);
const pool=new Pool({connectionString:config.DATABASE_URL,connectionTimeoutMillis:1500,statement_timeout:10000,idleTimeoutMillis:30000});
pool.on('error',()=>console.error(JSON.stringify({event:'database_pool_error'})));
const images=config.S3_ENDPOINT?new S3ImageStore(config.S3_BUCKET!,config.S3_ENDPOINT,config.S3_ACCESS_KEY!,config.S3_SECRET_KEY!,config.S3_REGION):undefined;
const app=createApp({pool,secret:config.AUTH_SECRET,images});
const server=app.listen(config.PORT,()=>console.log(JSON.stringify({event:'api_started',port:config.PORT})));
let closing=false;
function shutdown(){if(closing)return;closing=true;const timer=setTimeout(()=>process.exit(1),10000);timer.unref();server.close(()=>{void pool.end().then(()=>{clearTimeout(timer);});});}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
