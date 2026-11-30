import {env} from '@/lib/selfhost-storage';
import {getChatGPTUser} from '../../chatgpt-auth';
import {reply} from '../../lib/collaboration';
import {VIEW_IDS} from '../../lib/view-order';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
export async function GET(){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);
 try{const rows=await env.DB!.prepare('SELECT task_id,position FROM task_order WHERE user_id=? AND task_id IN (?,?)').bind(user.userId,VIEW_IDS.today,VIEW_IDS.week).all<{task_id:string,position:number}>();const position=(id:string)=>rows.results.find(row=>row.task_id===id)?.position??null;return reply({today:position(VIEW_IDS.today),week:position(VIEW_IDS.week)})}catch{return reply({error:'failed'},500)}
}
