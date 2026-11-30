import { appConfig } from '@/lib/runtime-config';
import {decryptUserVault} from '@/lib/server-encryption';
import {GET as readManagedFile} from '../vault/attachments/[id]/route';
import {env} from '@/lib/selfhost-storage';
import {acquireUpload, MAX_USER_ATTACHMENT_BYTES} from '@/lib/upload-guard';
import {getChatGPTUser} from '../../chatgpt-auth';
import {normalizeDigits} from '../../lib/digits';
import {byteRange} from '../../lib/byte-range';
import {imageSize} from '../../lib/image-size';
import {accessGuard,accessTask,actorName,lineage,reply,validId,validPost} from '../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
const maxSize=80*1024*1024;
const safeImage=/^image\/(png|jpeg|gif|webp)$/i;
const safeVideo=/^video\/(mp4|webm|quicktime|ogg)$/i;
const safeInline=(mime:string)=>safeImage.test(mime)||safeVideo.test(mime)||mime.toLowerCase()==='application/pdf';
async function authenticate(taskId:string|null){const user=await getChatGPTUser();if(!user||!validId(taskId)||await rejectLegacyDataAccess(user.userId))return null;const task=await accessTask(taskId,user.userId);return task?{user,task}:null}
function sameOrigin(request:Request){const origin=request.headers.get('origin');return !!origin&&origin===appConfig('ORIGIN')}
function logStatement(taskId:string,uid:string,name:string,action:string,value:string|null,before:string|null=null){return env.DB!.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,?,t.title,?,?,${lineage('t')},? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')}`).bind(crypto.randomUUID(),uid,name,action,before,value,Date.now(),taskId,uid,uid)}
export async function GET(request:Request){
 const url=new URL(request.url),taskId=url.searchParams.get('taskId'),id=url.searchParams.get('id');
 if(taskId&&id&&validId(taskId)&&validId(id)){
  const user=await getChatGPTUser();
  if(user){
   const row=await env.DB.prepare('SELECT ciphertext FROM server_encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ciphertext:string}>();
   if(row){
    type Metadata={tasks:{id:string,deletedAt?:number|null}[],details:Record<string,{attachments:{id:string,kind:string,name:string,mime:string|null}[]}>};
    const data=decryptUserVault<Metadata>(user.userId,JSON.parse(row.ciphertext));
    const task=data.tasks.find(t=>t.id===taskId&&!t.deletedAt);
    const file=task?data.details[taskId]?.attachments.find(a=>a.id===id&&a.kind==='file'):null;
    if(!file)return reply({error:'not_found'},404);
    const response=await readManagedFile(request,{params:Promise.resolve({id})});if(!response.ok)return response;
    const clear=new Uint8Array(await response.arrayBuffer()),range=byteRange(request.headers.get('range'),clear.length);
    if(range==='unsatisfiable')return new Response(null,{status:416,headers:{'Content-Range':`bytes */${clear.length}`}});
    const inline=safeInline(file.mime||'');
    const headers:Record<string,string>={'Content-Type':inline?file.mime!:'application/octet-stream','Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Accept-Ranges':'bytes','Content-Length':String(range?range.length:clear.length)};
    if(range)headers['Content-Range']=`bytes ${range.offset}-${range.offset+range.length-1}/${clear.length}`;
    return new Response((range?clear.subarray(range.offset,range.offset+range.length):clear) as unknown as BodyInit,{status:range?206:200,headers});
   }
  }
 }
 const auth=await authenticate(taskId);if(!auth)return reply({error:'not_found'},404);
 if(id){
  if(!validId(id))return reply({error:'invalid'},400);
  const file=await env.DB!.prepare('SELECT object_key,mime,name,size FROM task_attachments WHERE id=? AND task_id=? AND kind=?').bind(id,taskId,'file').first<{object_key:string,mime:string,name:string,size:number}>();
  if(!file)return reply({error:'not_found'},404);
  const range=byteRange(request.headers.get('range'),file.size);
  if(range==='unsatisfiable')return new Response(null,{status:416,headers:{'Content-Range':`bytes */${file.size}`,'Cache-Control':'private, no-store'}});
  const object=await env.BUCKET!.get(file.object_key,range?{range}:undefined);if(!object)return reply({error:'not_found'},404);
  const inline=safeInline(file.mime||''),mime=inline?file.mime:'application/octet-stream';
  const headers:Record<string,string>={'Content-Type':mime,'Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'private, no-store','Accept-Ranges':'bytes','Content-Length':String(range?range.length:file.size)};
  if(range)headers['Content-Range']=`bytes ${range.offset}-${range.offset+range.length-1}/${file.size}`;
  return new Response(object.body as unknown as BodyInit,{status:range?206:200,headers})
 }
 const [details,files]=await Promise.all([env.DB!.prepare('SELECT description FROM task_details WHERE task_id=?').bind(taskId).first<{description:string}>(),env.DB!.prepare('SELECT id,kind,name,url,mime,size,width,height,object_key AS objectKey,created_at AS createdAt FROM task_attachments WHERE task_id=? ORDER BY created_at,id').bind(taskId).all<{id:string,kind:string,mime:string|null,size:number|null,width:number|null,height:number|null,objectKey:string|null}>()]);
 // Legacy images had no dimensions. Read a bounded prefix before returning their layout.
 const rows=[];for(let offset=0;offset<files.results.length;offset+=6){const batch=files.results.slice(offset,offset+6);rows.push(...await Promise.all(batch.map(async row=>{if(row.kind==='file'&&row.mime&&safeImage.test(row.mime)&&!row.width&&row.objectKey&&row.size){try{const obj=await env.BUCKET!.get(row.objectKey,{range:{offset:0,length:Math.min(row.size,131072)}});const dimensions=obj&&imageSize(new Uint8Array(await obj.arrayBuffer()));if(dimensions){row.width=dimensions.width;row.height=dimensions.height;await env.DB!.prepare(`UPDATE task_attachments SET width=?,height=? WHERE id=? AND task_id=? AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')})`).bind(row.width,row.height,row.id,taskId,taskId,auth.user.userId,auth.user.userId).run()}}catch{}}const {objectKey,...publicRow}=row;return publicRow})));}return reply({description:details?.description||'',attachments:rows});
}
export async function POST(request:Request){
 if(!validPost(request))return reply({error:'invalid'},403);let body:{taskId?:string,action?:string,description?:unknown,url?:unknown};try{body=await request.json()}catch{return reply({error:'invalid'},400)}
 const auth=await authenticate(body.taskId||null);if(!auth)return reply({error:'not_found'},404);const {user,task}=auth,uid=user.userId,name=(await actorName(user))||user.email,db=env.DB!,id=body.taskId!;
 if(body.action==='description'){
  if(typeof body.description!=='string'||body.description.length>20000)return reply({error:'invalid'},400);const description=normalizeDigits(body.description).trim();const old=await db.prepare('SELECT description FROM task_details WHERE task_id=?').bind(id).first<{description:string}>();if((old?.description||'')===description)return reply({ok:true});
  const save=db.prepare(`INSERT INTO task_details(task_id,description) SELECT t.id,? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')} ON CONFLICT(task_id) DO UPDATE SET description=excluded.description`).bind(description,id,uid,uid);const result=await db.batch([save,logStatement(id,uid,name,'described',description,old?.description||null)]);return result[0].meta.changes?reply({ok:true}):reply({error:'not_found'},404)
 }
 if(body.action==='link'){
  if(typeof body.url!=='string'||body.url.length>4000)return reply({error:'invalid'},400);let url:URL;try{url=new URL(body.url)}catch{return reply({error:'invalid_url'},400)}if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return reply({error:'invalid_url'},400);
  const linkId=crypto.randomUUID(),value=url.toString(),insert=db.prepare(`INSERT INTO task_attachments(id,task_id,kind,name,url,created_at) SELECT ?,t.id,'link',?,?,? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')}`).bind(linkId,url.hostname,value,Date.now(),id,uid,uid);const result=await db.batch([insert,logStatement(id,uid,name,'attached',value)]);return result[0].meta.changes?reply({id:linkId}):reply({error:'not_found'},404)
 }
 return reply({error:'invalid'},400)
}
export async function PUT(request:Request){
 if(!sameOrigin(request))return reply({error:'invalid'},403);const q=new URL(request.url).searchParams,taskId=q.get('taskId'),auth=await authenticate(taskId);if(!auth)return reply({error:'not_found'},404);
 const size=Number(request.headers.get('content-length')),name=(q.get('name')||'').replace(/[\x00-\x1f\x7f]/g,'').slice(0,255),mime=(request.headers.get('content-type')||'application/octet-stream').slice(0,120);if(!name||!request.body||!Number.isSafeInteger(size)||size<=0||size>maxSize)return reply({error:'size_limit',maxSize},413);
 const dimension=(x:string|null)=>{const n=Number(x);return Number.isInteger(n)&&n>0&&n<=100000?n:null},width=dimension(q.get('width')),height=dimension(q.get('height'));
 const release=await acquireUpload(size);if(!release)return reply({error:'storage_busy_or_full'},503);
 const key=`attachments/${crypto.randomUUID()}`,id=crypto.randomUUID(),uid=auth.user.userId;let stored=false;
 try{const actor=(await actorName(auth.user))||auth.user.email;const usage=await env.DB!.prepare(`SELECT COALESCE(SUM(a.size),0) AS used FROM task_attachments a JOIN tasks t ON t.id=a.task_id WHERE t.user_id=? AND a.kind='file'`).bind(auth.task.user_id).first<{used:number}>();if((usage?.used??0)+size>MAX_USER_ATTACHMENT_BYTES)return reply({error:'storage_limit'},413);const object=await env.BUCKET!.put(key,request.body as unknown as ReadableStream,{httpMetadata:{contentType:mime}});stored=true;if(!object||object.size!==size||object.size>maxSize){await env.BUCKET!.delete(key);return reply({error:'size_limit',maxSize},413)}const insert=env.DB!.prepare(`INSERT INTO task_attachments(id,task_id,kind,name,object_key,mime,size,width,height,created_at) SELECT ?,t.id,'file',?,?,?,?,?,?,? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')}`).bind(id,name,key,mime,size,width,height,Date.now(),taskId,uid,uid);const result=await env.DB!.batch([insert,logStatement(taskId!,uid,actor,'attached',name)]);if(!result[0].meta.changes){await env.BUCKET!.delete(key);return reply({error:'not_found'},404)}return reply({id})}catch{if(stored)await env.BUCKET!.delete(key).catch(()=>{});return reply({error:'upload_failed'},500)}finally{release()}
}
export async function DELETE(request:Request){
 if(!sameOrigin(request))return reply({error:'invalid'},403);const q=new URL(request.url).searchParams,taskId=q.get('taskId'),id=q.get('id'),auth=await authenticate(taskId);if(!auth||!validId(id))return reply({error:'not_found'},404);const uid=auth.user.userId,name=(await actorName(auth.user))||auth.user.email;const record=await env.DB!.prepare('SELECT name,object_key FROM task_attachments WHERE id=? AND task_id=?').bind(id,taskId).first<{name:string,object_key:string|null}>();if(!record)return reply({error:'not_found'},404);
 const remove=env.DB!.prepare(`DELETE FROM task_attachments WHERE id=? AND task_id=? AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')})`).bind(id,taskId,taskId,uid,uid);const result=await env.DB!.batch([remove,logStatement(taskId!,uid,name,'detached',record.name)]);if(!result[0].meta.changes)return reply({error:'not_found'},404);if(record.object_key)await env.BUCKET!.delete(record.object_key).catch(()=>{});return reply({ok:true})
}
