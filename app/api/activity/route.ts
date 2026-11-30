import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../chatgpt-auth';
import { normalizeDigits } from '../../lib/digits';
import {reply,validId} from '../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
export async function GET(request:Request){const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);try{
 const url=new URL(request.url),taskId=url.searchParams.get('taskId'),before=url.searchParams.get('before'),beforeId=url.searchParams.get('beforeId');if(taskId!==null&&!validId(taskId))return reply({error:'invalid'},400);if((before===null)!==(beforeId===null))return reply({error:'invalid'},400);const ts=before===null?null:Number(before);if(ts!==null&&(!Number.isSafeInteger(ts)||ts<0||!validId(beforeId)))return reply({error:'invalid'},400);
 const query=`SELECT e.id,e.task_id AS taskId,e.actor_name AS actorName,e.action,e.task_title AS taskTitle,e.before_value AS beforeValue,e.after_value AS afterValue,e.created_at AS createdAt FROM activity e WHERE (e.owner_id=? OR EXISTS(SELECT 1 FROM share_members m JOIN share_links s ON s.id=m.share_id WHERE m.user_id=? AND s.revoked_at IS NULL AND EXISTS(SELECT 1 FROM json_each(e.scope_ids) j WHERE j.value=s.root_task_id))) AND (? IS NULL OR EXISTS(SELECT 1 FROM json_each(e.scope_ids) j WHERE j.value=?)) AND (? IS NULL OR e.created_at<? OR (e.created_at=? AND e.id<?)) ORDER BY e.created_at DESC,e.id DESC LIMIT 101`;
 const res=await env.DB!.prepare(query).bind(user.userId,user.userId,taskId,taskId,ts,ts,ts,beforeId).all();const rows=res.results.map(row=>({...row,actorName:normalizeDigits(String(row.actorName)),taskTitle:normalizeDigits(String(row.taskTitle)),beforeValue:typeof row.beforeValue==='string'?normalizeDigits(row.beforeValue):row.beforeValue,afterValue:typeof row.afterValue==='string'?normalizeDigits(row.afterValue):row.afterValue}));return reply({items:rows.slice(0,100),hasMore:rows.length>100});
 }catch(error){console.error('activity failed',error);return reply({error:'failed'},500)}}
