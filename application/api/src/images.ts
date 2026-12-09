import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { inflateSync } from 'node:zlib';
export interface ImageStore {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Uint8Array | undefined>;
  ready(): Promise<void>;
}
export class S3ImageStore implements ImageStore {
  private client: S3Client;
  constructor(private bucket: string, endpoint: string, accessKeyId: string, secretAccessKey: string, region = 'us-east-1') {
    this.client = new S3Client({endpoint,region,forcePathStyle:true,credentials:{accessKeyId,secretAccessKey},maxAttempts:2});
  }
  async put(key: string, body: Buffer) {
    await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:key,Body:body,ContentType:'image/png'}),{abortSignal:AbortSignal.timeout(5000)});
  }
  async get(key: string) {
    try {
      const result = await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:key}),{abortSignal:AbortSignal.timeout(5000)});
      if (result.ContentLength && result.ContentLength > 2 * 1024 * 1024) throw new Error('Oversized image');
      return await result.Body?.transformToByteArray();
    } catch (error) {
      if ((error as {name?:string}).name === 'NoSuchKey') return undefined;
      throw error;
    }
  }
  async ready() { await this.client.send(new HeadBucketCommand({Bucket:this.bucket}),{abortSignal:AbortSignal.timeout(1500)}); }
}
// Validate PNG framing and checksums, not just the user-provided MIME type.
export function validPng(body: Buffer): boolean {
  if (body.length < 45 || !body.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return false;
  let offset=8, header=false, data=false, width=0, height=0, bits=0, channels=0, interlace=0;
  const compressed: Buffer[]=[];
  while (offset+12 <= body.length) {
    const length=body.readUInt32BE(offset), end=offset+8+length;
    if (end+4>body.length) return false;
    const type=body.toString('ascii',offset+4,offset+8);
    let crc=0xffffffff;
    for (const byte of body.subarray(offset+4,end)) { crc^=byte; for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
    if (((crc^0xffffffff)>>>0)!==body.readUInt32BE(end)) return false;
    if (!header) {
      if(type!=='IHDR'||length!==13) return false;
      width=body.readUInt32BE(offset+8);height=body.readUInt32BE(offset+12);
      if (!width||!height||width>8192||height>8192||width*height>16777216) return false;
      bits=body[offset+16];const color=body[offset+17];
      const depths:Record<number,number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
      if(!depths[color]?.includes(bits)||body[offset+18]!==0||body[offset+19]!==0||body[offset+20]>1)return false;
      channels=({0:1,2:3,3:1,4:2,6:4} as Record<number,number>)[color];interlace=body[offset+20];
      header=true;
    } else if(type==='IHDR') return false;
    if(type==='IDAT') {data=true;compressed.push(body.subarray(offset+8,end));}
    if(type==='IEND') {
      if(length!==0||!data||end+4!==body.length)return false;
      // Validate the zlib stream, scanline lengths, and filter bytes (including Adam7).
      const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
      const rows=passes.map(([x,y,dx,dy])=>{const w=Math.max(0,Math.ceil((width-x)/dx)),h=Math.max(0,Math.ceil((height-y)/dy));return {length:Math.ceil(w*bits*channels/8)+1,count:w?h:0};});
      const expected=rows.reduce((sum,row)=>sum+row.length*row.count,0);
      // Bound decoded memory even for a highly compressed image.
      if(expected>64*1024*1024)return false;
      try {
        const decoded=inflateSync(Buffer.concat(compressed),{maxOutputLength:expected});
        if(decoded.length!==expected)return false;
        let position=0;for(const row of rows)for(let n=0;n<row.count;n++){if(decoded[position]>4)return false;position+=row.length;}
        return true;
      }catch{return false;}
    }
    offset=end+4;
  }
  return false;
}
