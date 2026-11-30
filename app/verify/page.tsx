import Link from 'next/link';
import { readSessionCookie } from '@/app/lib/session-cookies';
import { cookies } from 'next/headers';
import { safeReturnPath } from '../chatgpt-auth';
export const dynamic = 'force-dynamic';
export default async function Verify({searchParams}:{searchParams:Promise<{email?:string; return_to?:string; error?:string}>}) {
 const q=await searchParams;
 const email=readSessionCookie(await cookies(), 'pending_email');
 return <main className="auth-page"><section className="auth-card" aria-labelledby="auth-title">
  <Link className="auth-brand" href="/" aria-label="حصى">حصى</Link>
  <h1 className="auth-title" id="auth-title">رمز التحقق</h1>
  <p className="auth-caption">أدخل الرمز المكوّن من ٦ أرقام{email?` المرسل إلى ${email}`:''}.</p>
  {q.error && <p className="auth-error" role="alert">الرمز غير صحيح أو انتهت صلاحيته.</p>}
  {!email?<a className="auth-button" href="/signin-with-chatgpt">إعادة المحاولة</a>:<form className="auth-form" method="post" action="/verify-code">
   <input type="hidden" name="return_to" value={safeReturnPath(q.return_to||'/')}/>
   <label className="auth-label" htmlFor="verification-code">رمز التحقق</label>
   <input className="auth-input auth-code" id="verification-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus aria-label="رمز التحقق من ٦ أرقام"/>
   <button className="auth-button" type="submit">دخول</button>
  </form>}
  <a className="auth-secondary" href={`/signin-with-chatgpt?return_to=${encodeURIComponent(safeReturnPath(q.return_to||'/'))}`}>تغيير البريد</a>
 </section></main>;
}
