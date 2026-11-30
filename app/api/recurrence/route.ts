import {env} from '@/lib/selfhost-storage';
import {getChatGPTUser} from '../../chatgpt-auth';
import {accessTask,reply,validId} from '../../lib/collaboration';
import {saudiDate,type RecurrenceKind} from '../../lib/recurrence';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
type Period={kind:RecurrenceKind,started:number,ended:string|null,storageKind:string};
type Schedule={daily?:number,weekly?:number,epoch?:string};
const kindOf=(value:Schedule):RecurrenceKind|null=>value.daily?'daily':value.weekly?'weekly':null;
function parse(value:string|null):Schedule{try{return JSON.parse(value||'{}')}catch{return {}}}
export async function GET(request:Request){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);
 const id=new URL(request.url).searchParams.get('taskId');if(!validId(id))return reply({error:'invalid'},400);
 try{
  if(!await accessTask(id,user.userId))return reply({error:'not_found'},404);
  const task=await env.DB!.prepare('SELECT daily,weekly,daily_since,daily_anchor,weekly_anchor,created_at FROM tasks WHERE id=? AND deleted_at IS NULL').bind(id).first<{daily:number,weekly:number,daily_since:number|null,daily_anchor:number|null,weekly_anchor:number|null,created_at:number}>();
  if(!task)return reply({error:'not_found'},404);
  const events=await env.DB!.prepare("SELECT before_value AS beforeValue,after_value AS afterValue,created_at AS createdAt FROM activity WHERE task_id=? AND action='scheduled' ORDER BY created_at,id").bind(id).all<{beforeValue:string|null,afterValue:string|null,createdAt:number}>();
  const checks=await env.DB!.prepare('SELECT kind,occurrence_date AS date,done FROM recurrence_checks WHERE task_id=? AND done=1 ORDER BY occurrence_date').bind(id).all<{kind:string,date:string,done:number}>();
  const periods:Period[]=[];
  const first=events.results[0];
  let active:Period|null=null;
  const initial=first?kindOf(parse(first.beforeValue)):kindOf(task);
  if(initial){const anchor=initial==='daily'?task.daily_anchor:task.weekly_anchor;active={kind:initial,started:anchor??task.daily_since??task.created_at,ended:null,storageKind:initial};periods.push(active)}
  for(const event of events.results){
   const before=kindOf(parse(event.beforeValue)),afterValue=parse(event.afterValue),after=kindOf(afterValue);
   if(before===after)continue;
   if(active)active.ended=saudiDate(event.createdAt);
   active=after?{kind:after,started:event.createdAt,ended:null,storageKind:afterValue.epoch||after}:null;
   if(active)periods.push(active);
  }
  // Some older records lack schedule events. Keep their stored checks visible.
  if(!periods.length){const kind=kindOf(task);if(kind)periods.push({kind,started:task.daily_since??task.created_at,ended:null,storageKind:kind})}
  return reply({periods:periods.map(period=>({...period,checks:checks.results.filter(check=>check.kind===period.storageKind)}))});
 }catch(error){console.error('recurrence history failed',error);return reply({error:'failed'},500)}
}
