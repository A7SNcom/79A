import { readSessionCookie } from '@/app/lib/session-cookies';
import { appConfig } from '@/lib/runtime-config';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import {NextResponse} from 'next/server';
import {env} from '@/lib/selfhost-storage';
import {verifyMigrationTicket} from '@/lib/migration-ticket';
import {normalizeDigits} from '@/app/lib/digits';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const origin=appConfig('ORIGIN'),pepper=appConfig('OTP_SECRET');if(!origin||request.headers.get('origin')!==origin)return new Response('Forbidden',{status:403});
 const ticket=readSessionCookie(await cookies(), 'migration'),claim=ticket&&verifyMigrationTicket(ticket);if(!claim||!pepper)return new Response('انتهت صلاحية الانتقال.',{status:403});
 const form=await request.formData(),code=normalizeDigits(String(form.get('code')||'')).trim();const fail=()=>NextResponse.redirect(new URL('/migration/verify?error=1',origin),303);if(!/^[0-9]{6}$/.test(code))return fail();
 const hash=createHmac('sha256',pepper).update(claim.email+'\0'+code).digest('hex'),token=randomBytes(32).toString('hex'),tokenHash=createHash('sha256').update(token).digest('hex'),now=Date.now(),expiry=now+30*86400000;
 const result=await env.DB.batch([
  env.DB.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE email=? AND expires_at>? AND attempts<5').bind(claim.email,now),
  env.DB.prepare('INSERT OR IGNORE INTO auth_users(user_id,email,display_name) SELECT m.user_id,m.email,m.email FROM migration_claims m JOIN auth_challenges c ON c.email=m.email WHERE m.nonce=? AND m.user_id=? AND m.email=? AND m.consumed=0 AND m.expires_at>? AND c.code_hash=? AND c.expires_at>? AND c.attempts<=5').bind(claim.nonce,claim.uid,claim.email,now,hash,now),
  env.DB.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at) SELECT ?,u.user_id,? FROM auth_users u JOIN migration_claims m ON m.email=u.email JOIN auth_challenges c ON c.email=m.email WHERE m.nonce=? AND m.consumed=0 AND m.expires_at>? AND u.disabled=0 AND c.code_hash=? AND c.expires_at>? AND c.attempts<=5 AND (u.user_id=m.user_id OR NOT EXISTS(SELECT 1 FROM tasks WHERE user_id=m.user_id))').bind(tokenHash,expiry,claim.nonce,now,hash,now),
  env.DB.prepare('INSERT OR IGNORE INTO share_members(share_id,user_id,joined_at) SELECT s.share_id,u.user_id,s.joined_at FROM migration_claims m JOIN auth_users u ON u.email=m.email JOIN share_members s ON s.user_id=m.user_id WHERE m.nonce=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE token_hash=?)').bind(claim.nonce,tokenHash),
  env.DB.prepare('UPDATE migration_claims SET consumed=1 WHERE nonce=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE token_hash=?)').bind(claim.nonce,tokenHash),
  env.DB.prepare('DELETE FROM auth_challenges WHERE email=? AND (code_hash=? OR attempts>=5 OR expires_at<=?)').bind(claim.email,hash,now),
 ]);
 if(!result[2].meta.changes)return fail();const response=NextResponse.redirect(new URL('/',origin),303);response.cookies.set('app79a_session',token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',expires:new Date(expiry)});for(const name of ['app79a_migration','hasa_migration'])response.cookies.set(name,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/migration',maxAge:0});return response;
}
