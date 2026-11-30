import { readSessionCookie } from '@/app/lib/session-cookies';
import { appConfig } from '@/lib/runtime-config';
import { createHash,createHmac,randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { env } from '@/lib/selfhost-storage';
import { safeReturnPath } from '../chatgpt-auth';
import { normalizeDigits } from '../lib/digits';
export const dynamic='force-dynamic';
export async function POST(request:Request) {
 const origin=appConfig('ORIGIN'), pepper=appConfig('OTP_SECRET');
 if (!origin || request.headers.get('origin')!==origin) return new Response('Forbidden',{status:403});
 if (!pepper || pepper.length<32) return new Response('Unavailable',{status:503});
 const form=await request.formData(), email=(readSessionCookie(await cookies(), 'pending_email')||'').trim().toLowerCase().slice(0,254), code=normalizeDigits(String(form.get('code')||'')).trim(), returnTo=safeReturnPath(String(form.get('return_to')||'/'));
 const fail=()=>NextResponse.redirect(new URL(email?`/verify?${new URLSearchParams({return_to:returnTo,error:'1'})}`:'/signin-with-chatgpt?error=1',origin),303);
 if (!email || !/^[0-9]{6}$/.test(code)) return fail();
 const hash=createHmac('sha256',pepper).update(email+'\0'+code).digest('hex');
 const token=randomBytes(32).toString('hex'), tokenHash=createHash('sha256').update(token).digest('hex'), now=Date.now(), expiry=now+30*86400000;
 const guestToken=readSessionCookie(await cookies(), 'guest');
 const guestId=guestToken&&/^[a-f0-9]{64}$/.test(guestToken)?`guest_${createHash('sha256').update(guestToken).digest('hex')}`:null;
 let accountAlreadyEncrypted=false;
 let accountId:string|null=null;
 let guestHasManagedVault=false;
 if(guestId){
  accountId=(await env.DB.prepare('SELECT user_id FROM auth_users WHERE email=? AND disabled=0').bind(email).first<{user_id:string}>())?.user_id??null;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS encrypted_vaults(user_id TEXT PRIMARY KEY NOT NULL,envelope TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS encrypted_vault_attachments(id TEXT NOT NULL,owner_id TEXT NOT NULL,object_key TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner_id,id))').run();
  if(accountId){accountAlreadyEncrypted=!!(await env.DB.prepare('SELECT 1 FROM encrypted_vaults WHERE user_id=?').bind(accountId).first());await env.DB.prepare('CREATE TABLE IF NOT EXISTS server_encrypted_vaults(user_id TEXT PRIMARY KEY NOT NULL,ciphertext TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL)').run();guestHasManagedVault=!!(await env.DB.prepare('SELECT 1 FROM server_encrypted_vaults WHERE user_id=?').bind(guestId).first());}
 }
 const statements=[
  env.DB.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE email=? AND expires_at>? AND attempts<5').bind(email,now),
  env.DB.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at) SELECT ?,u.user_id,? FROM auth_users u JOIN auth_challenges c ON c.email=u.email WHERE u.email=? AND u.disabled=0 AND c.code_hash=? AND c.expires_at>? AND c.attempts<=5 AND changes()>0').bind(tokenHash,expiry,email,hash,now),
 ];
 if(guestId&&!accountAlreadyEncrypted){
  const account='(SELECT user_id FROM auth_sessions WHERE token_hash=?)',authorized='EXISTS(SELECT 1 FROM auth_sessions WHERE token_hash=?)';
  statements.push(
   env.DB.prepare(`UPDATE tasks SET user_id=${account} WHERE user_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`INSERT OR IGNORE INTO profiles(user_id,name) SELECT ${account},name FROM profiles WHERE user_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`DELETE FROM profiles WHERE user_id=? AND ${authorized}`).bind(guestId,tokenHash),
   env.DB.prepare(`INSERT OR IGNORE INTO share_members(share_id,user_id,joined_at) SELECT share_id,${account},joined_at FROM share_members WHERE user_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`DELETE FROM share_members WHERE user_id=? AND ${authorized}`).bind(guestId,tokenHash),
   env.DB.prepare(`UPDATE share_links SET owner_id=${account} WHERE owner_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`INSERT INTO task_order(user_id,task_id,position) SELECT ${account},task_id,position FROM task_order WHERE user_id=? AND ${authorized} ON CONFLICT(user_id,task_id) DO UPDATE SET position=excluded.position`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`DELETE FROM task_order WHERE user_id=? AND ${authorized}`).bind(guestId,tokenHash),
   env.DB.prepare(`INSERT INTO daily_journals(user_id,journal_date,content,updated_at) SELECT ${account},journal_date,content,updated_at FROM daily_journals WHERE user_id=? AND ${authorized} ON CONFLICT(user_id,journal_date) DO UPDATE SET content=CASE WHEN excluded.updated_at>daily_journals.updated_at THEN excluded.content ELSE daily_journals.content END,updated_at=max(daily_journals.updated_at,excluded.updated_at)`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`DELETE FROM daily_journals WHERE user_id=? AND ${authorized}`).bind(guestId,tokenHash),
   env.DB.prepare(`UPDATE activity SET owner_id=${account} WHERE owner_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
   env.DB.prepare(`UPDATE activity SET actor_id=${account} WHERE actor_id=? AND ${authorized}`).bind(tokenHash,guestId,tokenHash),
  );
  statements.push(
   env.DB.prepare('UPDATE encrypted_vaults SET user_id=?,revision=revision+1,updated_at=? WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?) AND EXISTS(SELECT 1 FROM auth_sessions WHERE token_hash=?)').bind(accountId,now,guestId,accountId,tokenHash),
   env.DB.prepare('INSERT OR IGNORE INTO encrypted_vault_attachments(id,owner_id,object_key,size,created_at) SELECT id,?,object_key,size,created_at FROM encrypted_vault_attachments WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?) AND EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?)').bind(accountId,guestId,guestId,accountId),
   env.DB.prepare('DELETE FROM encrypted_vault_attachments WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?) AND EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?)').bind(guestId,guestId,accountId),
  );
 }
 statements.push(
  env.DB.prepare('DELETE FROM auth_challenges WHERE email=? AND (code_hash=? OR attempts>=5 OR expires_at<=?)').bind(email,hash,now),
  env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at<?').bind(now),
 );
 const result=await env.DB.batch(statements);
 if (!result[1].meta.changes) return fail();
 const response=NextResponse.redirect(new URL(returnTo,origin),303);
 response.cookies.set('app79a_session',token,{httpOnly:true,secure:origin.startsWith('https://'),sameSite:'lax',path:'/',expires:new Date(expiry)});
 for(const name of ['app79a_pending_email','khutwa_pending_email'])response.cookies.set(name,'',{httpOnly:true,secure:origin.startsWith('https://'),sameSite:'lax',path:'/',maxAge:0});
 if(guestId&&!accountAlreadyEncrypted&&!guestHasManagedVault)for(const name of ['app79a_guest','khutwa_guest'])response.cookies.set(name,'',{httpOnly:true,secure:origin.startsWith('https://'),sameSite:'lax',path:'/',maxAge:0});
 return response;
}
