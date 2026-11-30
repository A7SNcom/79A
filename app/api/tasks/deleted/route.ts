import {env} from '@/lib/selfhost-storage';
import {getChatGPTUser} from '../../../chatgpt-auth';
import {reply} from '../../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../../lib/e2ee-server';

export const dynamic='force-dynamic';

export async function GET(request:Request){
 const user=await getChatGPTUser();
 if(!user)return reply({error:'unauthorized'},401);
 if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);
 const params=new URL(request.url).searchParams;
 const offset=Number(params.get('offset')??0);
 if(!Number.isSafeInteger(offset)||offset<0)return reply({error:'invalid'},400);
 try{
  const {results}=await env.DB!.prepare(`SELECT id,title,deleted_at AS deletedAt FROM tasks
   WHERE user_id=? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC,id LIMIT 31 OFFSET ?`)
   .bind(user.userId,offset).all();
  return reply({items:results.slice(0,30),more:results.length>30});
 }catch{return reply({error:'failed'},500)}
}
