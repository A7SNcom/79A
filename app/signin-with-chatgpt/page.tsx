import Link from 'next/link';
import { safeReturnPath } from '../chatgpt-auth';
export const dynamic = 'force-dynamic';
export default async function SignIn({ searchParams }: { searchParams: Promise<{ return_to?: string; error?: string }> }) {
  const query = await searchParams;
  return <main className="auth-page"><section className="auth-card" aria-labelledby="auth-title">
    <Link className="auth-brand" href="/" aria-label="حصى">حصى</Link>
    <h1 className="auth-title" id="auth-title">تسجيل الدخول</h1>
    <p className="auth-caption">أدخل بريدك الإلكتروني.</p>
    {query.error && <p className="auth-error" role="alert">تعذر إرسال الرمز. حاول مجددًا.</p>}
    <form className="auth-form" method="post" action="/login">
      <input type="hidden" name="return_to" value={safeReturnPath(query.return_to || '/')} />
      <label className="auth-label" htmlFor="login-email">البريد الإلكتروني</label>
      <input className="auth-input" id="login-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} autoFocus />
      <button className="auth-button" type="submit">متابعة</button>
    </form>
  </section></main>;
}
