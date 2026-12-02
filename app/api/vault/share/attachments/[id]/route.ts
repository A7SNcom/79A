import {env} from '@/lib/selfhost-storage';
import {decryptUserAttachment,decryptUserVault,isManagedVaultData} from '@/lib/server-encryption';
import type {EncryptedAppData} from '@/app/lib/encrypted-vault-model';
import {getChatGPTUser} from '../../../../../chatgpt-auth';
import {reply,validId} from '../../../../../lib/collaboration';

export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 const user=await getChatGPTUser();
 if(!user||user.isGuest)return reply({error:'unauthorized'},401);
 const {id}=await context.params,ownerId=new URL(request.url).searchParams.get('owner');
 if(!validId(id)||!validId(ownerId))return reply({error:'invalid'},400);
 try{
  const memberships=await env.DB!.prepare('SELECT task_id FROM encrypted_share_members WHERE owner_id=? AND user_id=?').bind(ownerId,user.userId).all<{task_id:string}>();
  if(!memberships.results.length)return reply({error:'not_found'},404);
  const row=await env.DB!.prepare('SELECT ciphertext FROM server_encrypted_vaults WHERE user_id=?').bind(ownerId).first<{ciphertext:string}>();
  if(!row)return reply({error:'not_found'},404);
  const value=decryptUserVault<unknown>(ownerId,JSON.parse(row.ciphertext));
  if(!isManagedVaultData(value))return reply({error:'not_found'},404);
  const data=value as EncryptedAppData,ids=new Set(memberships.results.map(item=>item.task_id).filter(id=>data.tasks.some(task=>task.id===id&&task.deletedAt===null)));
  let size=0;while(size!==ids.size){size=ids.size;for(const task of data.tasks)if(task.deletedAt===null&&task.parentId&&ids.has(task.parentId))ids.add(task.id)}
  const permitted=Object.entries(data.details).some(([taskId,detail])=>ids.has(taskId)&&data.tasks.some(task=>task.id===taskId&&task.deletedAt===null)&&detail.attachments.some(item=>item.id===id&&item.kind==='file'));
  if(!permitted)return reply({error:'not_found'},404);
  const attachment=await env.DB!.prepare('SELECT object_key,size FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(ownerId,id).first<{object_key:string;size:number}>();
  if(!attachment)return reply({error:'not_found'},404);
  const object=await env.BUCKET!.get(attachment.object_key);if(!object)return reply({error:'not_found'},404);
  const bytes=decryptUserAttachment(ownerId,id,new Uint8Array(await object.arrayBuffer()));
  if(bytes.length!==attachment.size)return reply({error:'failed'},500);
  return new Response(bytes as unknown as BodyInit,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return reply({error:'failed'},500)}
}

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
 const user=await getChatGPTUser();
 if(!user||user.isGuest)return reply({error:'unauthorized'},401);
 const {appConfig}=await import('@/lib/runtime-config');
 if(request.headers.get('origin')!==appConfig('ORIGIN')||request.headers.get('content-type')!=='application/octet-stream')return reply({error:'invalid'},403);
 const {id}=await context.params,params=new URL(request.url).searchParams;
 const owner=params.get('owner'),taskId=params.get('taskId'),revision=Number(params.get('revision'));
 const length=Number(request.headers.get('content-length'));
 if(!validId(owner)||!validId(taskId)||!/^[0-9a-f-]{36}$/i.test(id)||!Number.isSafeInteger(revision)||!Number.isSafeInteger(length)||length<1||length>80*1024*1024)return reply({error:'invalid'},400);
 const {acquireUpload,MAX_USER_ATTACHMENT_BYTES}=await import('@/lib/upload-guard');
 const release=await acquireUpload(length);if(!release)return reply({error:'storage_busy_or_full'},503);
 let objectKey='';
 try{
  const memberships=await env.DB!.prepare('SELECT task_id FROM encrypted_share_members WHERE owner_id=? AND user_id=?').bind(owner,user.userId).all<{task_id:string}>();
  const row=await env.DB!.prepare('SELECT ciphertext,revision FROM server_encrypted_vaults WHERE user_id=?').bind(owner).first<{ciphertext:string;revision:number}>();
  if(!row||row.revision!==revision)return reply({error:'conflict'},409);
  const data=decryptUserVault<unknown>(owner,JSON.parse(row.ciphertext));if(!isManagedVaultData(data))return reply({error:'invalid_vault'},500);
  const vault=data as EncryptedAppData,roots=new Set(memberships.results.map(item=>item.task_id).filter(root=>vault.tasks.some(task=>task.id===root&&task.deletedAt===null)));
  let count=0;while(count!==roots.size){count=roots.size;for(const task of vault.tasks)if(task.deletedAt===null&&task.parentId&&roots.has(task.parentId))roots.add(task.id)}
  if(!roots.has(taskId))return reply({error:'not_found'},404);
  await env.DB!.prepare('CREATE TABLE IF NOT EXISTS server_encrypted_attachments (id TEXT NOT NULL,owner_id TEXT NOT NULL,object_key TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner_id,id))').run();
  const usage=await env.DB!.prepare('SELECT COALESCE(SUM(size),0) AS used FROM server_encrypted_attachments WHERE owner_id=?').bind(owner).first<{used:number}>();
  if((usage?.used??0)+length>MAX_USER_ATTACHMENT_BYTES)return reply({error:'storage_limit'},413);
  const bytes=new Uint8Array(await request.arrayBuffer());if(bytes.length!==length)return reply({error:'invalid'},400);
  const {encryptUserAttachment,encryptUserVault}=await import('@/lib/server-encryption');
  const encrypted=encryptUserAttachment(owner,id,bytes);bytes.fill(0);objectKey=`attachments/${crypto.randomUUID()}`;
  await env.BUCKET!.put(objectKey,new Blob([encrypted]).stream() as ReadableStream,{httpMetadata:{contentType:'application/octet-stream'}});
  const name=(params.get('name')||'file').slice(0,255),mime=(params.get('mime')||'application/octet-stream').slice(0,255);
  const detail=vault.details[taskId]??={description:'',attachments:[]};
  detail.attachments.push({id,kind:'file',name,url:null,mime,size:length,width:null,height:null,createdAt:Date.now(),encrypted:{version:1,id,iv:'AAAAAAAAAAAAAAAA'}});
  const authorized=memberships.results.map(item=>item.task_id).filter(root=>roots.has(root)),marks=authorized.map(()=>'?').join(',');
  const result=await env.DB!.batch([
   env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${marks}))`).bind(JSON.stringify(encryptUserVault(owner,vault)),Date.now(),owner,revision,owner,user.userId,...authorized),
   env.DB!.prepare('INSERT INTO server_encrypted_attachments(id,owner_id,object_key,size,created_at) SELECT ?,?,?,?,? WHERE changes()>0').bind(id,owner,objectKey,length,Date.now()),
  ]);
  if(!result[0].meta.changes||!result[1].meta.changes){await env.BUCKET!.delete(objectKey);return reply({error:'conflict'},409)}
  return reply({id});
 }catch{if(objectKey)await env.BUCKET!.delete(objectKey).catch(()=>{});return reply({error:'failed'},500)}finally{release()}
}
