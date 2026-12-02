import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../chatgpt-auth';
import {accessTask,actorName,hashToken,lineage,newToken,reply,validId,validPost} from '../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);if(!validPost(request))return reply({error:'invalid'},403);const name=(await actorName(user))||'مستخدم حصى';
 try{const b=await request.json() as {action:string,taskId?:unknown,token?:unknown};const db=env.DB!,uid=user.userId,now=Date.now();
  if(b.action==='join'){
   if(typeof b.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(b.token))return reply({error:'invalid'},400);
   const hash=await hashToken(b.token);const link=await db.prepare('SELECT s.id,s.root_task_id,s.owner_id FROM share_links s JOIN tasks t ON t.id=s.root_task_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.created_at>? AND t.deleted_at IS NULL').bind(hash,now-300_000).first<{id:string,root_task_id:string,owner_id:string}>();if(!link)return reply({error:'expired'},404);
   if(link.owner_id===uid)return reply({taskId:link.root_task_id});
   const insert=db.prepare('INSERT OR IGNORE INTO share_members(share_id,user_id,joined_at) SELECT s.id,?,? FROM share_links s JOIN tasks t ON t.id=s.root_task_id WHERE s.id=? AND s.revoked_at IS NULL AND s.created_at>? AND t.deleted_at IS NULL').bind(uid,now,link.id,now-300_000);
   const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'joined',t.title,NULL,NULL,${lineage('t')},? FROM share_links s JOIN share_members m ON m.share_id=s.id JOIN tasks t ON t.id=s.root_task_id WHERE s.id=? AND s.revoked_at IS NULL AND t.deleted_at IS NULL AND m.user_id=? AND m.joined_at=?`).bind(crypto.randomUUID(),uid,name,now,link.id,uid,now);
   await db.batch([insert,log]);const task=await accessTask(link.root_task_id,uid);if(!task)return reply({error:'expired'},404);return reply({taskId:task.id});
  }
  if(!validId(b.taskId))return reply({error:'invalid'},400);const target=await accessTask(b.taskId,uid);if(!target||target.user_id!==uid)return reply({error:'not_found'},404);
  if(b.action==='create'){
   const token=newToken(),hash=await hashToken(token),id=crypto.randomUUID();
   const insert=db.prepare('INSERT INTO share_links(id,root_task_id,owner_id,token_hash,created_at) SELECT ?,t.id,t.user_id,?,? FROM tasks t WHERE t.id=? AND t.user_id=? AND t.deleted_at IS NULL').bind(id,hash,now,b.taskId,uid);
   const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'shared',t.title,NULL,NULL,${lineage('t')},? FROM tasks t JOIN share_links s ON s.root_task_id=t.id WHERE s.id=? AND t.deleted_at IS NULL`).bind(crypto.randomUUID(),uid,name,now,id);
   const result=await db.batch([insert,log]);if(!result[0].meta.changes)return reply({error:'conflict'},409);return reply({token});
  }
  if(b.action==='revoke'){
   const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'unshared',t.title,NULL,NULL,${lineage('t')},? FROM tasks t WHERE t.id=? AND t.user_id=? AND t.deleted_at IS NULL AND EXISTS(SELECT 1 FROM share_links s WHERE s.root_task_id=t.id AND s.revoked_at IS NULL)`).bind(crypto.randomUUID(),uid,name,now,b.taskId,uid);
   const update=db.prepare('UPDATE share_links SET revoked_at=? WHERE root_task_id=? AND owner_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=? AND t.user_id=? AND t.deleted_at IS NULL)').bind(now,b.taskId,uid,b.taskId,uid);await db.batch([log,update]);return reply({ok:true});
  }
  return reply({error:'invalid'},400)
 }catch(error){console.error('share failed',error);return reply({error:'failed'},500)}
}
