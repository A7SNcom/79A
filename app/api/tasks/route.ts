import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../chatgpt-auth';
import { normalizeDigits } from '../../lib/digits';
import {recurrenceKey,saudiDate,type RecurrenceKind} from '../../lib/recurrence';
import {isViewId} from '../../lib/view-order';
import { isDateOnly, isTaskColor } from '../../lib/task-options';
import { accessTask,accessGuard,actorName,lineage,reply,validId,validPost } from '../../lib/collaboration';
import { rejectLegacyDataAccess } from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
export async function GET(){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);
 if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);
 try{
  const today=saudiDate(),week=recurrenceKey('weekly',today);
  const rows=await env.DB!.prepare(`WITH RECURSIVE visible(id) AS (SELECT id FROM tasks WHERE user_id=? AND deleted_at IS NULL UNION SELECT s.root_task_id FROM share_members m JOIN share_links s ON s.id=m.share_id JOIN tasks r ON r.id=s.root_task_id WHERE m.user_id=? AND s.revoked_at IS NULL AND r.deleted_at IS NULL UNION SELECT t.id FROM tasks t JOIN visible v ON t.parent_id=v.id WHERE t.deleted_at IS NULL)
   SELECT t.id,CASE WHEN t.parent_id IN (SELECT id FROM visible) THEN t.parent_id ELSE NULL END AS parentId,t.title,
   CASE WHEN t.daily=1 OR t.weekly=1 THEN COALESCE((SELECT rc.done FROM recurrence_checks rc WHERE rc.task_id=t.id AND rc.kind=COALESCE((SELECT json_extract(a.after_value,'$.epoch') FROM activity a WHERE a.task_id=t.id AND a.action='scheduled' AND a.created_at=t.daily_since AND json_valid(a.after_value) AND json_extract(a.after_value,'$.epoch') IS NOT NULL LIMIT 1),CASE WHEN t.daily=1 THEN 'daily' ELSE 'weekly' END) AND rc.occurrence_date=CASE WHEN t.daily=1 THEN ? ELSE ? END),0) ELSE t.done END AS done,
   t.created_at AS createdAt,t.start_date AS startDate,CASE WHEN t.daily=1 THEN NULL ELSE t.due_date END AS dueDate,t.color,t.daily AS isDaily,t.weekly AS isWeekly,t.is_note AS isNote,
   CASE WHEN t.daily=1 OR t.weekly=1 THEN COALESCE(t.daily_since,t.created_at) ELSE NULL END AS repeatSince,
   CASE WHEN t.daily=1 THEN (SELECT COUNT(*) FROM recurrence_checks rc WHERE rc.task_id=t.id AND rc.kind=COALESCE((SELECT json_extract(a.after_value,'$.epoch') FROM activity a WHERE a.task_id=t.id AND a.action='scheduled' AND a.created_at=t.daily_since AND json_valid(a.after_value) AND json_extract(a.after_value,'$.epoch') IS NOT NULL LIMIT 1),'daily') AND rc.done=1 AND rc.occurrence_date BETWEEN date(COALESCE(t.daily_since,t.daily_anchor,t.created_at)/1000,'unixepoch','+3 hours') AND ?) END AS dailyCompleted,
   o.position AS sortOrder,CASE WHEN t.user_id=? THEN 1 ELSE 0 END AS canShare FROM tasks t JOIN visible v ON v.id=t.id LEFT JOIN task_order o ON o.task_id=t.id AND o.user_id=? WHERE t.deleted_at IS NULL ORDER BY COALESCE(o.position,t.created_at) ASC,t.created_at ASC,t.id ASC`).bind(user.userId,user.userId,today,week,today,user.userId,user.userId).all();return reply(rows.results.map(row=>({...row,title:normalizeDigits(String(row.title))})))
 }catch(error){console.error('task list failed',error);return reply({error:'failed'},500)}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);if(!validPost(request))return reply({error:'invalid'},403);const name=(await actorName(user)) || user.email;
 try{const b=await request.json() as {action:string,id?:string,parentId?:string|null,title?:string,done?:boolean,startDate?:unknown,dueDate?:unknown,color?:unknown,ids?:unknown,daily?:unknown,repeat?:unknown,note?:unknown};const db=env.DB!;const uid=user.userId,now=Date.now();
 if(b.action==='create'){
  const title=typeof b.title==='string'?normalizeDigits(b.title).trim():'';if(!title||title.length>10000)return reply({error:'invalid'},400);if(b.parentId!=null&&!validId(b.parentId))return reply({error:'invalid'},400);const dueDate=b.dueDate===undefined?null:b.dueDate;if(!isDateOnly(dueDate))return reply({error:'invalid_dates'},400);
  if((b.done!==undefined&&typeof b.done!=='boolean')||(b.note!==undefined&&typeof b.note!=='boolean')||(b.done&&b.note))return reply({error:'invalid'},400);
  const done=b.done?1:0,isNote=b.note?1:0;
  const id=crypto.randomUUID(),event=crypto.randomUUID();
  const insert=b.parentId?db.prepare(`INSERT INTO tasks(id,user_id,parent_id,title,done,created_at,due_date,is_note) SELECT ?,t.user_id,t.id,?,?,?,?,? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND t.daily=0 AND t.weekly=0 AND ${accessGuard('t')}`).bind(id,title,done,now,dueDate,isNote,b.parentId,uid,uid):db.prepare('INSERT INTO tasks(id,user_id,parent_id,title,done,created_at,due_date,is_note) VALUES(?,?,NULL,?,?,?,?,?)').bind(id,uid,title,done,now,dueDate,isNote);
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'created',t.title,NULL,t.title,${lineage('t')},? FROM tasks t WHERE t.id=?`).bind(event,uid,name,now,id);
  const statements=[insert,log];
  if(done)statements.push(db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'completed',t.title,'0','1',${lineage('t')},? FROM tasks t WHERE t.id=?`).bind(crypto.randomUUID(),uid,name,now+1,id));
  if(b.parentId&&!isNote)statements.push(db.prepare('UPDATE tasks SET done=0 WHERE id=? AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND deleted_at IS NULL)').bind(b.parentId,id));
  const result=await db.batch(statements);if(!result[0].meta.changes)return reply({error:'unavailable'},409);
  const row=await accessTask(id,uid);return reply({id,parentId:b.parentId||null,title,done,createdAt:now,startDate:null,dueDate,color:null,isDaily:0,isWeekly:0,isNote,repeatSince:null,sortOrder:null,canShare:row?.user_id===uid?1:0});
 }
 if(b.action==='reorder'){
  if(!Array.isArray(b.ids)||b.ids.length<2||b.ids.length>500||new Set(b.ids).size!==b.ids.length||!b.ids.every(validId))return reply({error:'invalid'},400);
  const taskIds=b.ids.filter(id=>!isViewId(id)),views=b.ids.filter(isViewId);
  const rows=await Promise.all(taskIds.map(id=>accessTask(id,uid)));if(rows.some(row=>!row))return reply({error:'not_found'},404);
  const parentIds=[...new Set(rows.map(row=>row!.parent_id).filter((id):id is string=>!!id))];
  const visibleParents=new Set((await Promise.all(parentIds.map(async id=>await accessTask(id,uid)?id:null))).filter((id):id is string=>!!id));
  const parentOf=(parent:string|null)=>parent&&visibleParents.has(parent)?parent:null;
  if(rows.some(row=>parentOf(row!.parent_id)!==parentOf(rows[0]!.parent_id))||(views.length&&rows.some(row=>parentOf(row!.parent_id)!==null)))return reply({error:'invalid'},400);
  const result=await db.batch(b.ids.map((id,index)=>isViewId(id)?db.prepare(`INSERT INTO task_order(user_id,task_id,position) VALUES(?,?,?) ON CONFLICT(user_id,task_id) DO UPDATE SET position=excluded.position`).bind(uid,id,index*1000):db.prepare(`INSERT INTO task_order(user_id,task_id,position) SELECT ?,t.id,? FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')} ON CONFLICT(user_id,task_id) DO UPDATE SET position=excluded.position`).bind(uid,index*1000,id,uid,uid)));
  if(result.some(r=>!r.meta.changes))return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='delete'||b.action==='restore')return reply({error:'archive_required'},409);
 if(!validId(b.id))return reply({error:'invalid'},400);const target=await accessTask(b.id,uid);if(!target)return reply({error:'not_found'},404);
 if(b.action==='move'){
  if(b.parentId!==null&&(typeof b.parentId!=='string'||!validId(b.parentId)))return reply({error:'invalid'},400);
  if(b.parentId===b.id)return reply({error:'invalid_destination'},400);
  const source=await db.prepare('SELECT user_id,parent_id,daily,weekly FROM tasks WHERE id=? AND deleted_at IS NULL').bind(b.id).first<{user_id:string,parent_id:string|null,daily:number,weekly:number}>();
  if(!source)return reply({error:'not_found'},404);
  if(b.parentId&&!await accessTask(b.parentId,uid))return reply({error:'not_found'},404);
  const destination=b.parentId?await db.prepare('SELECT user_id,daily,weekly,is_note FROM tasks WHERE id=? AND deleted_at IS NULL').bind(b.parentId).first<{user_id:string,daily:number,weekly:number,is_note:number}>():null;
  if(b.parentId&&!destination)return reply({error:'not_found'},404);
  if(source.daily||source.weekly||source.user_id!==(destination?.user_id??uid)||(destination&&(destination.daily||destination.weekly)))return reply({error:'invalid_destination'},409);
  if(source.parent_id===b.parentId)return reply({ok:true});
  if(b.parentId){const cycle=await db.prepare(`WITH RECURSIVE descendants(id) AS (SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL UNION ALL SELECT child.id FROM tasks child JOIN descendants d ON child.parent_id=d.id WHERE child.deleted_at IS NULL) SELECT 1 AS found FROM descendants WHERE id=? LIMIT 1`).bind(b.id,b.parentId).first<{found:number}>();if(cycle)return reply({error:'invalid_destination'},409)}
  const update=db.prepare(`UPDATE tasks AS t SET parent_id=? WHERE t.id=? AND t.deleted_at IS NULL AND t.parent_id IS ? AND ${accessGuard('t')}`).bind(b.parentId,b.id,source.parent_id,uid,uid);
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'moved',t.title,?, ?,${lineage('t')},? FROM tasks t WHERE t.id=? AND t.parent_id IS ? AND ${accessGuard('t')}`).bind(crypto.randomUUID(),uid,name,source.parent_id,b.parentId,now,b.id,b.parentId,uid,uid);
  const statements=[update,log];
  if(b.parentId)statements.push(db.prepare(`INSERT INTO task_order(user_id,task_id,position) SELECT ?,?,COALESCE(MAX(o.position),0)+1000 FROM task_order o JOIN tasks t ON t.id=o.task_id WHERE t.parent_id=? AND t.deleted_at IS NULL AND o.user_id=? ON CONFLICT(user_id,task_id) DO UPDATE SET position=excluded.position`).bind(uid,b.id,b.parentId,uid));
  if(b.parentId)statements.push(db.prepare('UPDATE tasks SET done=0 WHERE id=? AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND deleted_at IS NULL)').bind(b.parentId,b.id));
  const result=await db.batch(statements);if(!result[0].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='toggle'&&typeof b.done==='boolean'){
  const state=await db.prepare("SELECT t.daily,t.weekly,t.is_note,t.daily_since,(SELECT json_extract(a.after_value,'$.epoch') FROM activity a WHERE a.task_id=t.id AND a.action='scheduled' AND a.created_at=t.daily_since AND json_valid(a.after_value) AND json_extract(a.after_value,'$.epoch') IS NOT NULL LIMIT 1) AS epoch FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL").bind(b.id).first<{daily:number,weekly:number,is_note:number,daily_since:number|null,epoch:string|null}>();
  if(!state||state.is_note)return reply({error:'unavailable'},409);
  const value=b.done?1:0,event=crypto.randomUUID();
  if(state.daily||state.weekly){
   const kind:RecurrenceKind=state.daily?'daily':'weekly',today=saudiDate(now),date=recurrenceKey(kind,today);
   const predicate=`t.id=? AND t.deleted_at IS NULL AND t.is_note=0 AND t.daily=? AND t.weekly=? AND t.daily_since IS ? AND COALESCE((SELECT rc.done FROM recurrence_checks rc WHERE rc.task_id=t.id AND rc.kind=? AND rc.occurrence_date=?),0)<>? AND ${accessGuard('t')}`;
   const storedKind=state.epoch||kind;
   const args=[b.id,state.daily,state.weekly,state.daily_since,storedKind,date,value,uid,uid] as const;
   const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,?,t.title,?,?,${lineage('t')},? FROM tasks t WHERE ${predicate}`).bind(event,uid,name,value?'completed':'reopened',date,String(value),now,...args);
   const update=db.prepare(`INSERT INTO recurrence_checks(task_id,kind,occurrence_date,done,updated_at) SELECT t.id,?,?,?,? FROM tasks t WHERE ${predicate} ON CONFLICT(task_id,kind,occurrence_date) DO UPDATE SET done=excluded.done,updated_at=excluded.updated_at`).bind(storedKind,date,value,now,...args);
   const result=await db.batch([log,update]);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
  }
  const predicate=`t.id=? AND t.deleted_at IS NULL AND t.done<>? AND t.is_note=0 AND t.daily=0 AND t.weekly=0 AND NOT EXISTS(SELECT 1 FROM tasks c WHERE c.parent_id=t.id AND c.deleted_at IS NULL AND c.is_note=0) AND ${accessGuard('t')}`;
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,?,t.title,CAST(t.done AS TEXT),?,${lineage('t')},? FROM tasks t WHERE ${predicate}`).bind(event,uid,name,value?'completed':'reopened',String(value),now,b.id,value,uid,uid);
  const update=db.prepare(`UPDATE tasks AS t SET done=? WHERE ${predicate}`).bind(value,b.id,value,uid,uid);const result=await db.batch([log,update]);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='note'&&typeof b.note==='boolean'){
  const value=b.note?1:0,predicate=`t.id=? AND t.deleted_at IS NULL AND t.is_note<>? AND ${accessGuard('t')}`;
  const update=db.prepare(`UPDATE tasks AS t SET is_note=? WHERE ${predicate}`).bind(value,b.id,value,uid,uid);
  const result=await update.run();if(!result.meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='rename'){
  const title=typeof b.title==='string'?normalizeDigits(b.title).trim():'';if(!title||title.length>10000)return reply({error:'invalid'},400);const predicate=`t.id=? AND t.deleted_at IS NULL AND t.title<>? AND ${accessGuard('t')}`;
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'edited',?,t.title,?,${lineage('t')},? FROM tasks t WHERE ${predicate}`).bind(crypto.randomUUID(),uid,name,title,title,now,b.id,title,uid,uid);
  const update=db.prepare(`UPDATE tasks AS t SET title=? WHERE ${predicate}`).bind(title,b.id,title,uid,uid);const result=await db.batch([log,update]);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='schedule'){
  if(!isDateOnly(b.startDate)||!isDateOnly(b.dueDate)||(b.daily!==undefined&&typeof b.daily!=='boolean')||(b.repeat!==undefined&&!['none','daily','weekly'].includes(String(b.repeat))))return reply({error:'invalid_dates'},400);
  const existing=await db.prepare('SELECT daily,weekly,daily_since,daily_anchor,weekly_anchor,created_at FROM tasks WHERE id=? AND deleted_at IS NULL').bind(b.id).first<{daily:number,weekly:number,daily_since:number|null,daily_anchor:number|null,weekly_anchor:number|null,created_at:number}>();if(!existing)return reply({error:'not_found'},404);
  const nextDaily=b.repeat!==undefined?(b.repeat==='daily'?1:0):b.daily!==undefined?(b.daily?1:0):existing.daily;
  const nextWeekly=b.repeat!==undefined?(b.repeat==='weekly'?1:0):b.daily===true?0:existing.weekly;
  const dueDate=nextDaily?null:b.dueDate;
  if(b.startDate&&dueDate&&b.startDate>dueDate)return reply({error:'invalid_dates'},400);
  const changed=nextDaily!==existing.daily||nextWeekly!==existing.weekly;
  const since=nextDaily||nextWeekly?(changed||existing.daily_since===null?now:existing.daily_since):null;
  const dailyAnchor=existing.daily_anchor??(existing.daily?(existing.daily_since??existing.created_at):nextDaily?now:null);
  const weeklyAnchor=existing.weekly_anchor??(existing.weekly?(existing.daily_since??existing.created_at):nextWeekly?now:null);
  const predicate=`t.id=? AND t.deleted_at IS NULL AND (t.start_date IS NOT ? OR t.due_date IS NOT ? OR t.daily<>? OR t.weekly<>?) AND t.daily=? AND t.weekly=? AND t.daily_since IS ? AND ${accessGuard('t')}`;
  const next=JSON.stringify({start:b.startDate,end:dueDate,daily:nextDaily,weekly:nextWeekly,...(changed&&(nextDaily||nextWeekly)?{epoch:`${nextDaily?'daily':'weekly'}:${now}`}:{})});
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'scheduled',t.title,json_object('start',t.start_date,'end',t.due_date,'daily',t.daily,'weekly',t.weekly),?,${lineage('t')},? FROM tasks t WHERE ${predicate}`).bind(crypto.randomUUID(),uid,name,next,now,b.id,b.startDate,dueDate,nextDaily,nextWeekly,existing.daily,existing.weekly,existing.daily_since,uid,uid);
  const update=db.prepare(`UPDATE tasks AS t SET start_date=?,due_date=?,daily_since=?,daily=?,weekly=?,daily_anchor=?,weekly_anchor=? WHERE ${predicate}`).bind(b.startDate,dueDate,since,nextDaily,nextWeekly,dailyAnchor,weeklyAnchor,b.id,b.startDate,dueDate,nextDaily,nextWeekly,existing.daily,existing.weekly,existing.daily_since,uid,uid);
  const result=await db.batch([log,update]);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='color'){
  if(!isTaskColor(b.color))return reply({error:'invalid_color'},400);const predicate=`t.id=? AND t.deleted_at IS NULL AND t.color IS NOT ? AND ${accessGuard('t')}`;
  const log=db.prepare(`INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT ?,t.user_id,t.id,?,?,'colored',t.title,t.color,?,${lineage('t')},? FROM tasks t WHERE ${predicate}`).bind(crypto.randomUUID(),uid,name,b.color,now,b.id,b.color,uid,uid);
  const update=db.prepare(`UPDATE tasks AS t SET color=? WHERE ${predicate}`).bind(b.color,b.id,b.color,uid,uid);const result=await db.batch([log,update]);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 if(b.action==='archive'){
  const subtree=`WITH RECURSIVE subtree(id) AS (SELECT t.id FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND ${accessGuard('t')} UNION ALL SELECT c.id FROM tasks c JOIN subtree s ON c.parent_id=s.id WHERE c.deleted_at IS NULL)`;
  const log=db.prepare(`${subtree} INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,before_value,after_value,scope_ids,created_at) SELECT lower(hex(randomblob(16))),t.user_id,t.id,?,?,'deleted',t.title,t.title,NULL,${lineage('t')},? FROM tasks t JOIN subtree s ON s.id=t.id`).bind(b.id,uid,uid,uid,name,now);
  const remove=db.prepare(`${subtree} UPDATE tasks SET deleted_at=? WHERE id IN (SELECT id FROM subtree) AND deleted_at IS NULL`).bind(b.id,uid,uid,now);
  const statements=[log,remove];if(target.parent_id)statements.push(db.prepare(`UPDATE tasks AS p SET done=0 WHERE p.id=? AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM tasks WHERE parent_id=? AND deleted_at IS NULL) AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND deleted_at=?) AND ${accessGuard('p')}`).bind(target.parent_id,target.parent_id,b.id,now,uid,uid));
  const result=await db.batch(statements);if(!result[1].meta.changes)return reply({error:'conflict'},409);return reply({ok:true});
 }
 return reply({error:'invalid'},400)
 }catch(error){console.error('tasks failed',error);return reply({error:'failed'},500)}
}
