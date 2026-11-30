import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { env } from '@/lib/selfhost-storage';

export async function GET() {
  const token = (await cookies()).get('khutwa_session')?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(createHash('sha256').update(token).digest('hex')).run();
  const response = NextResponse.redirect(new URL('/', process.env.KHUTWA_ORIGIN!),303);
  response.cookies.set('khutwa_session','',{httpOnly:true,secure:process.env.KHUTWA_ORIGIN?.startsWith('https://'),sameSite:'lax',path:'/',maxAge:0});
  return response;
}
