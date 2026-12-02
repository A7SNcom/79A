import {env} from '@/lib/selfhost-storage';
import {decryptUserVault,isManagedVaultData} from '@/lib/server-encryption';
import type {EncryptedAppData} from '@/app/lib/encrypted-vault-model';
import {getChatGPTUser} from '../../../chatgpt-auth';
import {hashToken,newToken,reply,validId,validPost} from '../../../lib/collaboration';

export const dynamic='force-dynamic';

export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||user.isGuest)return reply({error:'unauthorized'},401);
 if(!validPost(request))return reply({error:'invalid'},403);
 try{
  const body=await request.json() as {action?:string;taskId?:unknown;token?:unknown};
  await env.DB!.prepare('CREATE TABLE IF NOT EXISTS encrypted_share_invites (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, task_id TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER)').run();
  await env.DB!.prepare('CREATE TABLE IF NOT EXISTS encrypted_share_members (owner_id TEXT NOT NULL, task_id TEXT NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY(owner_id,task_id,user_id))').run();
  if(body.action==='join'){
   if(typeof body.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(body.token))return reply({error:'invalid'},400);
   const hash=await hashToken(body.token),now=Date.now();
   const invite=await env.DB!.prepare('SELECT owner_id,task_id FROM encrypted_share_invites WHERE token_hash=? AND revoked_at IS NULL AND created_at>?').bind(hash,now-300_000).first<{owner_id:string;task_id:string}>();
   if(!invite)return reply({error:'expired'},404);
   const owner=await env.DB!.prepare('SELECT ciphertext FROM server_encrypted_vaults WHERE user_id=?').bind(invite.owner_id).first<{ciphertext:string}>();
   if(!owner)return reply({error:'expired'},404);
   const data=decryptUserVault<unknown>(invite.owner_id,JSON.parse(owner.ciphertext));
   if(!isManagedVaultData(data)||!(data as EncryptedAppData).tasks.some(task=>task.id===invite.task_id&&task.deletedAt===null))return reply({error:'expired'},404);
   if(invite.owner_id!==user.userId){
    const inserted=await env.DB!.prepare('INSERT OR IGNORE INTO encrypted_share_members(owner_id,task_id,user_id,joined_at) SELECT owner_id,task_id,?,? FROM encrypted_share_invites WHERE token_hash=? AND revoked_at IS NULL AND created_at>?').bind(user.userId,now,hash,now-300_000).run();
    if(!inserted.meta.changes){const member=await env.DB!.prepare('SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND task_id=? AND user_id=?').bind(invite.owner_id,invite.task_id,user.userId).first();if(!member)return reply({error:'expired'},404)}
   }
   return reply({taskId:invite.task_id});
  }
  if(body.action==='revoke'){
   if(!validId(body.taskId))return reply({error:'invalid'},400);
   const taskId=body.taskId,now=Date.now();
   await env.DB!.batch([
    env.DB!.prepare('UPDATE encrypted_share_invites SET revoked_at=? WHERE owner_id=? AND task_id=? AND revoked_at IS NULL').bind(now,user.userId,taskId),
    env.DB!.prepare('DELETE FROM encrypted_share_members WHERE owner_id=? AND task_id=?').bind(user.userId,taskId),
   ]);
   return reply({ok:true});
  }
  if(body.action!=='create'||!validId(body.taskId))return reply({error:'invalid'},400);
  const row=await env.DB!.prepare('SELECT ciphertext FROM server_encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ciphertext:string}>();
  if(!row)return reply({error:'not_found'},404);
  const data=decryptUserVault<unknown>(user.userId,JSON.parse(row.ciphertext));
  if(!isManagedVaultData(data))return reply({error:'invalid_vault'},500);
  if(!(data as EncryptedAppData).tasks.some(task=>task.id===body.taskId&&task.deletedAt===null))return reply({error:'not_found'},404);
  const token=newToken();
  await env.DB!.prepare('INSERT INTO encrypted_share_invites(id,owner_id,task_id,token_hash,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,body.taskId,await hashToken(token),Date.now()).run();
  return reply({token,expiresIn:300});
 }catch(error){console.error('encrypted share invitation failed',error);return reply({error:'failed'},500)}
}

export async function GET(){
 const user=await getChatGPTUser();
 if(!user||user.isGuest)return reply({error:'unauthorized'},401);
 try{
  await env.DB!.prepare('CREATE TABLE IF NOT EXISTS encrypted_share_members (owner_id TEXT NOT NULL, task_id TEXT NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY(owner_id,task_id,user_id))').run();
  const memberships=await env.DB!.prepare('SELECT owner_id,task_id FROM encrypted_share_members WHERE user_id=?').bind(user.userId).all<{owner_id:string;task_id:string}>();
  const shares=[];
  for(const membership of memberships.results){
   const row=await env.DB!.prepare('SELECT ciphertext,revision FROM server_encrypted_vaults WHERE user_id=?').bind(membership.owner_id).first<{ciphertext:string;revision:number}>();
   if(!row)continue;
   const value=decryptUserVault<unknown>(membership.owner_id,JSON.parse(row.ciphertext));
   if(!isManagedVaultData(value))continue;
   const data=value as EncryptedAppData;
   if(!data.tasks.some(task=>task.id===membership.task_id&&task.deletedAt===null))continue;
   const ids=new Set([membership.task_id]);
   let size=0;
   while(size!==ids.size){size=ids.size;for(const task of data.tasks)if(task.parentId&&ids.has(task.parentId))ids.add(task.id)}
   const tasks=data.tasks.filter(task=>ids.has(task.id)).map(task=>task.id===membership.task_id?{...task,parentId:null}:task);
   const details=Object.fromEntries(Object.entries(data.details).filter(([id])=>ids.has(id)).map(([id,detail])=>[id,{...detail,attachments:detail.attachments.filter(item=>item.kind==='link')}]));
   shares.push({ownerId:membership.owner_id,rootTaskId:membership.task_id,revision:row.revision,tasks,details,activity:data.activity.filter(item=>ids.has(item.taskId)),recurrenceChecks:data.recurrenceChecks.filter(item=>ids.has(item.taskId))});
  }
  return reply({shares});
 }catch(error){console.error('encrypted share list failed',error);return reply({error:'failed'},500)}
}
