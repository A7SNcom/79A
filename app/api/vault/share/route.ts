import {env} from '@/lib/selfhost-storage';
import {decryptUserVault,encryptUserVault,isManagedVaultData} from '@/lib/server-encryption';
import {isDateOnly,isTaskColor} from '@/app/lib/task-options';
import {intervalOccurrence,recurrenceKey,saudiDate} from '@/app/lib/recurrence';
import type {EncryptedAppData} from '@/app/lib/encrypted-vault-model';
import {getChatGPTUser} from '../../../chatgpt-auth';
import {actorName,hashToken,newToken,reply,validId,validPost} from '../../../lib/collaboration';

export const dynamic='force-dynamic';

export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user||user.isGuest)return reply({error:'unauthorized'},401);
 if(!validPost(request))return reply({error:'invalid'},403);
 try{
  const body=await request.json() as {action?:string;taskId?:unknown;token?:unknown;ownerId?:unknown;revision?:unknown;title?:unknown;done?:unknown;description?:unknown;note?:unknown;color?:unknown;startDate?:unknown;dueDate?:unknown;repeat?:unknown;repeatInterval?:unknown;createTitle?:unknown;createNote?:unknown;archive?:unknown;removeAttachment?:unknown;moveTo?:unknown};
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
  if(body.action==='update'){
   if(!validId(body.ownerId)||!validId(body.taskId)||!Number.isSafeInteger(body.revision))return reply({error:'invalid'},400);
   const member=await env.DB!.prepare('SELECT task_id FROM encrypted_share_members WHERE owner_id=? AND user_id=?').bind(body.ownerId,user.userId).all<{task_id:string}>();
   if(!member.results.length)return reply({error:'not_found'},404);
   const owner=await env.DB!.prepare('SELECT ciphertext,revision FROM server_encrypted_vaults WHERE user_id=?').bind(body.ownerId).first<{ciphertext:string;revision:number}>();
   if(!owner)return reply({error:'not_found'},404);
   if(owner.revision!==body.revision)return reply({error:'conflict'},409);
   const data=decryptUserVault<unknown>(body.ownerId,JSON.parse(owner.ciphertext));
   if(!isManagedVaultData(data))return reply({error:'invalid_vault'},500);
   const vault=data as EncryptedAppData,allowed=new Set(member.results.map(row=>row.task_id).filter(id=>vault.tasks.some(task=>task.id===id&&task.deletedAt===null)));
   let size=0;while(size!==allowed.size){size=allowed.size;for(const task of vault.tasks)if(task.deletedAt===null&&task.parentId&&allowed.has(task.parentId))allowed.add(task.id)}
   const task=vault.tasks.find(row=>row.id===body.taskId&&row.deletedAt===null&&allowed.has(row.id));
   if(!task)return reply({error:'not_found'},404);
   const ancestors=new Set<string>();
   let cursor:typeof task|undefined=task;
   while(cursor&&!ancestors.has(cursor.id)){ancestors.add(cursor.id);cursor=cursor.parentId?vault.tasks.find(row=>row.id===cursor?.parentId):undefined}
   const authorizedRoots=member.results.map(row=>row.task_id).filter(id=>ancestors.has(id));
   const before={title:task.title,done:task.done,note:task.isNote,color:task.color,start:task.startDate,end:task.dueDate,daily:task.isDaily,weekly:task.isWeekly,interval:task.repeatInterval??null,description:vault.details[task.id]?.description??''};
   if(body.moveTo!==undefined){
    if(!validId(body.moveTo)||!allowed.has(body.moveTo)||body.moveTo===task.id)return reply({error:'invalid_destination'},400);
    const destination=vault.tasks.find(row=>row.id===body.moveTo&&row.deletedAt===null);
    if(!destination||destination.isDaily||destination.isWeekly||destination.repeatInterval)return reply({error:'invalid_destination'},409);
    let cursor:typeof destination|undefined=destination;
    const visited=new Set<string>();
    while(cursor&&!visited.has(cursor.id)){if(cursor.id===task.id)return reply({error:'invalid_destination'},409);visited.add(cursor.id);cursor=cursor.parentId?vault.tasks.find(row=>row.id===cursor?.parentId):undefined}
    const destinationAncestors=new Set(visited);
    const sharedRoots=authorizedRoots.filter(root=>destinationAncestors.has(root));
    if(!sharedRoots.length)return reply({error:'invalid_destination'},409);
    const before=task.parentId;task.parentId=destination.id;task.sortOrder=Date.now();if(!task.isNote)destination.done=0;
    vault.activity.push({id:crypto.randomUUID(),taskId:task.id,actorName:(await actorName(user))||'مستخدم حصى',action:'moved',taskTitle:task.title,beforeValue:before,afterValue:destination.id,createdAt:Date.now()});
    const marks=sharedRoots.map(()=>'?').join(',');
    const saved=await env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${marks}))`).bind(JSON.stringify(encryptUserVault(body.ownerId,vault)),Date.now(),body.ownerId,body.revision,body.ownerId,user.userId,...sharedRoots).run();
    return saved.meta.changes?reply({ok:true}):reply({error:'conflict'},409);
   }
   if(validId(body.removeAttachment)){
    const detail=vault.details[task.id],index=detail?.attachments.findIndex(item=>item.id===body.removeAttachment)??-1;
    if(index<0)return reply({error:'not_found'},404);
    const [removed]=detail.attachments.splice(index,1),now=Date.now();
    vault.activity.push({id:crypto.randomUUID(),taskId:task.id,actorName:(await actorName(user))||'مستخدم حصى',action:'detached',taskTitle:task.title,beforeValue:removed.name,afterValue:null,createdAt:now});
    const ciphertext=JSON.stringify(encryptUserVault(body.ownerId,vault)),placeholders=authorizedRoots.map(()=>'?').join(',');
    const saved=await env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${placeholders}))`).bind(ciphertext,now,body.ownerId,body.revision,body.ownerId,user.userId,...authorizedRoots).run();
    if(!saved.meta.changes)return reply({error:'conflict'},409);
    if(removed.kind==='file'){
     const file=await env.DB!.prepare('SELECT object_key FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(body.ownerId,removed.id).first<{object_key:string}>();
     await env.DB!.prepare('DELETE FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(body.ownerId,removed.id).run();
     if(file)await env.BUCKET!.delete(file.object_key).catch(()=>{});
    }
    return reply({ok:true});
   }
   if(body.archive===true){
    const subtree=new Set([task.id]);let previous=0;
    while(previous!==subtree.size){previous=subtree.size;for(const child of vault.tasks)if(child.parentId&&subtree.has(child.parentId))subtree.add(child.id)}
    const now=Date.now(),batch=crypto.randomUUID();
    for(const child of vault.tasks)if(subtree.has(child.id)&&child.deletedAt===null){child.deletedAt=now;child.archivedBy=batch}
    vault.activity.push({id:crypto.randomUUID(),taskId:task.id,actorName:(await actorName(user))||'مستخدم حصى',action:'archived',taskTitle:task.title,beforeValue:task.title,afterValue:null,createdAt:now});
    const ciphertext=JSON.stringify(encryptUserVault(body.ownerId,vault)),placeholders=authorizedRoots.map(()=>'?').join(',');
    const saved=await env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${placeholders}))`).bind(ciphertext,now,body.ownerId,body.revision,body.ownerId,user.userId,...authorizedRoots).run();
    if(!saved.meta.changes)return reply({error:'conflict'},409);
    return reply({ok:true});
   }
   if(typeof body.createTitle==='string'&&body.createTitle.trim()&&body.createTitle.length<=10000){
    if(task.isDaily||task.isWeekly||task.repeatInterval)return reply({error:'invalid_parent'},409);
    const child={id:crypto.randomUUID(),parentId:task.id,title:body.createTitle.trim(),done:0,createdAt:Date.now(),deletedAt:null,startDate:null,dueDate:null,color:null,isDaily:0,isWeekly:0,repeatSince:null,dailyAnchor:null,weeklyAnchor:null,isNote:body.createNote===true?1:0,sortOrder:null};
    vault.tasks.push(child);
    vault.activity.push({id:crypto.randomUUID(),taskId:child.id,actorName:(await actorName(user))||'مستخدم حصى',action:'created',taskTitle:child.title,beforeValue:null,afterValue:null,createdAt:Date.now()});
    if(!child.isNote)task.done=0;
    const ciphertext=JSON.stringify(encryptUserVault(body.ownerId,vault)),placeholders=authorizedRoots.map(()=>'?').join(',');
    const saved=await env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${placeholders}))`).bind(ciphertext,Date.now(),body.ownerId,body.revision,body.ownerId,user.userId,...authorizedRoots).run();
    if(!saved.meta.changes)return reply({error:'conflict'},409);
    return reply(child);
   }
   if(typeof body.description==='string'&&body.description.length<=20000){const detail=vault.details[task.id]??={description:'',attachments:[]};detail.description=body.description}
   else if(typeof body.title==='string'&&body.title.trim()&&body.title.length<=10000)task.title=body.title.trim();
   else if(body.repeat!==undefined){
    if(!['none','daily','weekly'].includes(String(body.repeat))||!isDateOnly(body.startDate)||!isDateOnly(body.dueDate)||
       (body.startDate&&body.dueDate&&body.startDate>body.dueDate)||
       (body.repeatInterval!=null&&body.repeatInterval!=='monthly'&&(!Number.isSafeInteger(body.repeatInterval)||Number(body.repeatInterval)<1||Number(body.repeatInterval)>36500)))return reply({error:'invalid'},400);
    const daily=body.repeat==='daily'?1:0,weekly=body.repeat==='weekly'?1:0,interval=body.repeatInterval as 'monthly'|number|null;
    const changed=task.isDaily!==daily||task.isWeekly!==weekly||(task.repeatInterval??null)!==interval;
    task.startDate=body.startDate;task.dueDate=body.dueDate;task.isDaily=daily;task.isWeekly=weekly;task.repeatInterval=interval;
    if(changed){task.repeatSince=daily||weekly||interval?Date.now():null;task.scheduleEpoch=task.repeatSince?`${interval?'interval':daily?'daily':'weekly'}:${task.repeatSince}`:null;task.done=0}
   }
   else if(typeof body.note==='boolean')task.isNote=body.note?1:0;
   else if(body.color!==undefined&&isTaskColor(body.color))task.color=body.color;
   else if(typeof body.done==='boolean'){
    const done=body.done?1:0;
    if(task.isDaily||task.isWeekly||task.repeatInterval){
     const kind=task.isDaily?'daily':'weekly';
     const date=task.repeatInterval?intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),saudiDate(),task.repeatInterval):recurrenceKey(kind,saudiDate());
     if(!date)return reply({error:'invalid_occurrence'},400);
     const storageKind=task.scheduleEpoch||(task.repeatInterval?'interval':kind);
     const check=vault.recurrenceChecks.find(row=>row.taskId===task.id&&row.kind===storageKind&&row.date===date);
     if(check){check.done=done;check.updatedAt=Date.now()}else vault.recurrenceChecks.push({taskId:task.id,kind:storageKind,date,done,updatedAt:Date.now()});
    }else task.done=done;
   }
   else return reply({error:'invalid'},400);
   const action=typeof body.description==='string'?'described':typeof body.title==='string'?'edited':typeof body.note==='boolean'?'note':body.color!==undefined?'colored':typeof body.done==='boolean'?(body.done?'completed':'reopened'):'scheduled';
   const after={title:task.title,done:task.done,note:task.isNote,color:task.color,start:task.startDate,end:task.dueDate,daily:task.isDaily,weekly:task.isWeekly,interval:task.repeatInterval??null,description:vault.details[task.id]?.description??''};
   const values=action==='scheduled'?[JSON.stringify(before),JSON.stringify(after)]:action==='edited'?[before.title,after.title]:action==='described'?[before.description,after.description]:action==='colored'?[before.color,after.color]:[null,null];
   vault.activity.push({id:crypto.randomUUID(),taskId:task.id,actorName:(await actorName(user))||'مستخدم حصى',action,taskTitle:task.title,beforeValue:values[0],afterValue:values[1],createdAt:Date.now()});
   const ciphertext=JSON.stringify(encryptUserVault(body.ownerId,vault));
   const placeholders=authorizedRoots.map(()=>'?').join(',');
   const updated=await env.DB!.prepare(`UPDATE server_encrypted_vaults SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM encrypted_share_members WHERE owner_id=? AND user_id=? AND task_id IN (${placeholders}))`).bind(ciphertext,Date.now(),body.ownerId,body.revision,body.ownerId,user.userId,...authorizedRoots).run();
   if(!updated.meta.changes)return reply({error:'conflict'},409);
   return reply({ok:true,revision:owner.revision+1});
  }
  if(body.action==='revoke'){
   if(!validId(body.taskId))return reply({error:'invalid'},400);
   const taskId=body.taskId,now=Date.now();
   const owner=await env.DB!.prepare('SELECT ciphertext FROM server_encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ciphertext:string}>();
   if(!owner)return reply({error:'not_found'},404);
   const data=decryptUserVault<unknown>(user.userId,JSON.parse(owner.ciphertext));
   if(!isManagedVaultData(data)||!(data as EncryptedAppData).tasks.some(task=>task.id===taskId))return reply({error:'not_found'},404);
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
   while(size!==ids.size){size=ids.size;for(const task of data.tasks)if(task.deletedAt===null&&task.parentId&&ids.has(task.parentId))ids.add(task.id)}
   const tasks=data.tasks.filter(task=>ids.has(task.id)).map(task=>task.id===membership.task_id?{...task,parentId:null}:task);
   const details=Object.fromEntries(Object.entries(data.details).filter(([id])=>ids.has(id)));
   shares.push({ownerId:membership.owner_id,rootTaskId:membership.task_id,revision:row.revision,tasks,details,activity:data.activity.filter(item=>ids.has(item.taskId)),recurrenceChecks:data.recurrenceChecks.filter(item=>ids.has(item.taskId))});
  }
  return reply({shares});
 }catch(error){console.error('encrypted share list failed',error);return reply({error:'failed'},500)}
}
