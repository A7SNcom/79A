import Link from 'next/link';
import { readSessionCookie } from '@/app/lib/session-cookies';
import {cookies} from 'next/headers';
import {verifyMigrationTicket} from '@/lib/migration-ticket';
export const dynamic='force-dynamic';
export default async function Verify({searchParams}:{searchParams:Promise<{error?:string}>}){
 const t=readSessionCookie(await cookies(), 'migration'),claim=t&&verifyMigrationTicket(t),q=await searchParams;
 if(!claim)return <main dir="rtl"><h1>انتهت صلاحية الانتقال</h1><p>ارجع إلى التطبيق القديم وابدأ مرة أخرى.</p></main>;
 return <main className="auth-page"><section className="auth-card" aria-labelledby="auth-title"><Link className="auth-brand" href="/" aria-label="حصى">حصى</Link><h1 className="auth-title" id="auth-title">رمز التحقق</h1><p className="auth-caption">أدخل الرمز المكوّن من ٦ أرقام.</p>{q.error&&<p className="auth-error" role="alert">الرمز غير صحيح أو انتهت صلاحيته.</p>}<form className="auth-form" method="post" action="/migration/confirm"><label className="auth-label" htmlFor="migration-code">رمز التحقق</label><input className="auth-input auth-code" id="migration-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus/><button className="auth-button" type="submit">دخول</button></form></section></main>;
}
