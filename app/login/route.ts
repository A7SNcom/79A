import { appConfig } from '@/lib/runtime-config';
import { requestLimit } from '@/lib/request-throttle';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { env } from '@/lib/selfhost-storage';
import { sendLoginCode } from '@/lib/selfhost-mail';
import { safeReturnPath } from '../chatgpt-auth';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
 const origin=appConfig('ORIGIN'), pepper=appConfig('OTP_SECRET');
 if (!origin || request.headers.get('origin')!==origin) return new Response('Forbidden',{status:403});
 if (!requestLimit(request,'login-minute',3,60000) || !requestLimit(request,'login-day',20,86400000)) return new Response('Too many requests',{status:429,headers:{'Cache-Control':'no-store'}});
 if (!pepper || pepper.length<32) return new Response('Email service unavailable',{status:503});
 const form=await request.formData(), email=String(form.get('email')||'').trim().toLowerCase().slice(0,254), returnTo=safeReturnPath(String(form.get('return_to')||'/'));
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return new Response('Invalid request',{status:400});
 const go=()=>{const response=NextResponse.redirect(new URL(`/verify?${new URLSearchParams({return_to:returnTo})}`,origin),303);response.cookies.set('app79a_pending_email',email,{httpOnly:true,secure:origin.startsWith('https://'),sameSite:'lax',path:'/',maxAge:600});return response};
 let user=await env.DB.prepare('SELECT user_id FROM auth_users WHERE email=? AND disabled=0').bind(email).first<{user_id:string}>();
 if (!user) {
  const now=Date.now();
  // Registration uses the same verified-email flow as sign-in. The existing
  // mail limits also bound creation of unverified accounts.
  await env.DB.prepare('INSERT OR IGNORE INTO auth_users(user_id,email,display_name) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<4 AND (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<95').bind(randomUUID(),email,email,now-60000,now-86400000).run();
  user=await env.DB.prepare('SELECT user_id FROM auth_users WHERE email=? AND disabled=0').bind(email).first<{user_id:string}>();
  if (!user) return go();
 }
 const now=Date.now(), last=await env.DB.prepare('SELECT created_at FROM auth_challenges WHERE email=?').bind(email).first<{created_at:number}>();
 if (last && now-last.created_at<60000) return go();
 const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_mail_log WHERE created_at>?').bind(now-86400000).first<{n:number}>();
 if ((count?.n||0)>=95) return go();
 const code=String(randomInt(0,1000000)).padStart(6,'0');
 const hash=createHmac('sha256',pepper).update(email+'\0'+code).digest('hex');
 const issued=await env.DB.batch([
  env.DB.prepare('INSERT INTO auth_challenges(email,code_hash,created_at,expires_at,attempts) SELECT ?,?,?,?,0 WHERE (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<95 AND (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<4 ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash,created_at=excluded.created_at,expires_at=excluded.expires_at,attempts=0 WHERE auth_challenges.created_at<=?').bind(email,hash,now,now+10*60*1000,now-86400000,now-60000,now-60000),
  env.DB.prepare('INSERT INTO auth_mail_log(created_at) SELECT ? WHERE changes()>0').bind(now),
  env.DB.prepare('DELETE FROM auth_mail_log WHERE created_at<?').bind(now-2*86400000),
 ]);
 if (!issued[0].meta.changes) return go();
 try {
  await sendLoginCode(email,code);
 } catch {
  await env.DB.prepare('DELETE FROM auth_challenges WHERE email=? AND code_hash=?').bind(email,hash).run();
  return NextResponse.redirect(new URL('/signin-with-chatgpt?error=1',origin),303);
 }
 return go();
}
