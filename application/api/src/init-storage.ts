import { S3Client, HeadBucketCommand, CreateBucketCommand, type BucketLocationConstraint } from '@aws-sdk/client-s3';
const names=['S3_ENDPOINT','S3_BUCKET','S3_ACCESS_KEY','S3_SECRET_KEY'] as const;
if(names.some(name=>!process.env[name]))throw new Error('Storage configuration requires '+names.join(', '));
const region=process.env.S3_REGION??'us-east-1';
const client=new S3Client({endpoint:process.env.S3_ENDPOINT,region,forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY!,secretAccessKey:process.env.S3_SECRET_KEY!},maxAttempts:3});
const Bucket=process.env.S3_BUCKET!;
try {
  try {
    await client.send(new HeadBucketCommand({Bucket}),{abortSignal:AbortSignal.timeout(5000)});
    console.log(JSON.stringify({event:'storage_bucket_ready'}));
  } catch(error) {
    if((error as {$metadata?:{httpStatusCode?:number}}).$metadata?.httpStatusCode!==404)throw error;
    try {
      await client.send(new CreateBucketCommand({Bucket,...(region==='us-east-1'?{}:{CreateBucketConfiguration:{LocationConstraint:region as BucketLocationConstraint}})}),{abortSignal:AbortSignal.timeout(5000)});
    } catch(createError) {
      // A simultaneous local startup may have created this same owned bucket.
      if((createError as {name?:string}).name!=='BucketAlreadyOwnedByYou')throw createError;
    }
    await client.send(new HeadBucketCommand({Bucket}),{abortSignal:AbortSignal.timeout(5000)});
    console.log(JSON.stringify({event:'storage_bucket_ready'}));
  }
} catch {
  console.error(JSON.stringify({event:'storage_bucket_init_failed',message:'Check storage endpoint, credentials and bucket permissions'}));
  process.exitCode=1;
} finally {client.destroy();}
