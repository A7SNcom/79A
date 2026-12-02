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
