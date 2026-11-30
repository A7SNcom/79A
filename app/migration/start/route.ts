import { appConfig } from '@/lib/runtime-config';
import {createHmac,randomInt} from 'node:crypto';
import {NextResponse} from 'next/server';
import {env} from '@/lib/selfhost-storage';
import {sendLoginCode} from '@/lib/selfhost-mail';
import {verifyMigrationTicket} from '@/lib/migration-ticket';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const origin=appConfig('ORIGIN'),pepper=appConfig('OTP_SECRET');if(!origin||!pepper)return new Response('Unavailable',{status:503});
 const form=await request.formData(),ticket=String(form.get('ticket')||''),claim=verifyMigrationTicket(ticket);if(!claim)return new Response('رابط الانتقال غير صالح أو منتهي. ارجع إلى التطبيق القديم.',{status:403});
 const eligible=await env.DB.prepare('SELECT 1 AS n WHERE EXISTS(SELECT 1 FROM tasks WHERE user_id=?) OR EXISTS(SELECT 1 FROM share_members WHERE user_id=?)').bind(claim.uid,claim.uid).first<{n:number}>();if(!eligible)return new Response('الحساب غير موجود في البيانات المنقولة.',{status:403});
 const existing=await env.DB.prepare('SELECT user_id FROM auth_users WHERE email=?').bind(claim.email).first<{user_id:string}>();
 const old=await env.DB.prepare('SELECT email FROM auth_users WHERE user_id=?').bind(claim.uid).first<{email:string}>();
 if(old&&old.email!==claim.email)return new Response('هذا الحساب مربوط ببريد آخر. تواصل مع مالك التطبيق لمساعدتك.',{status:409});
 if(existing&&existing.user_id!==claim.uid){
  const owns=await env.DB.prepare('SELECT 1 AS n FROM tasks WHERE user_id=? LIMIT 1').bind(claim.uid).first<{n:number}>();
  if(owns)return new Response('هذا البريد مرتبط بحساب آخر. تواصل مع مالك التطبيق لمساعدتك.',{status:409});
 }
 const now=Date.now(),code=String(randomInt(0,1000000)).padStart(6,'0'),hash=createHmac('sha256',pepper).update(claim.email+'\0'+code).digest('hex');
 const issue=await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO migration_claims(nonce,user_id,email,expires_at,consumed) SELECT ?,?,?,?,0 WHERE (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<4 AND (SELECT COUNT(*) FROM auth_mail_log WHERE created_at>?)<95').bind(claim.nonce,claim.uid,claim.email,claim.exp,now-60000,now-86400000),
  env.DB.prepare('INSERT INTO auth_mail_log(created_at) SELECT ? WHERE changes()>0').bind(now),
 ]);if(!issue[0].meta.changes)return new Response('تعذر إصدار الرمز. حاول مرة أخرى لاحقًا.',{status:429});
 await env.DB.prepare('INSERT INTO auth_challenges(email,code_hash,created_at,expires_at,attempts) VALUES(?,?,?,?,0) ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash,created_at=excluded.created_at,expires_at=excluded.expires_at,attempts=0').bind(claim.email,hash,now,Math.min(claim.exp,now+600000)).run();
 try{await sendLoginCode(claim.email,code)}catch{await env.DB.prepare('DELETE FROM auth_challenges WHERE email=? AND code_hash=?').bind(claim.email,hash).run();return new Response('تعذر إرسال الرمز. حاول مرة أخرى.',{status:503})}
 const response=NextResponse.redirect(new URL('/migration/verify',origin),303);response.cookies.set('app79a_migration',ticket,{httpOnly:true,secure:true,sameSite:'lax',path:'/migration',maxAge:600});return response;
}
