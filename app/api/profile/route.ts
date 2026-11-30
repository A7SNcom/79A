import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../chatgpt-auth';
import { normalizeDigits } from '../../lib/digits';
import {actorName,reply,validPost} from '../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';
export async function GET(){const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);return reply({name:(await actorName(user))||(user.isGuest?'زائر':null)})}
export async function POST(request:Request){const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);if(!validPost(request))return reply({error:'invalid'},403);try{const body=await request.json() as {name?:unknown};const name=typeof body.name==='string'?normalizeDigits(body.name).trim():'';if(!name||name.length>60)return reply({error:'invalid'},400);await env.DB!.prepare('INSERT INTO profiles(user_id,name) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name').bind(user.userId,name).run();return reply({name})}catch{return reply({error:'failed'},500)}}
