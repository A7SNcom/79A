import { appConfig } from '@/lib/runtime-config';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { env } from '@/lib/selfhost-storage';

export async function GET() {
  return NextResponse.redirect(new URL('/', appConfig('ORIGIN')!), 303);
}

export async function POST(request: Request) {
  const origin = appConfig('ORIGIN');
  if (!origin || request.headers.get('origin') !== origin) return new Response('Forbidden', { status: 403 });
  const jar = await cookies();
  for (const name of ['app79a_session', 'khutwa_session']) {
    const token = jar.get(name)?.value;
    if (token && /^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(createHash('sha256').update(token).digest('hex')).run();
  }
  const response = new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  for (const name of ['app79a_session', 'khutwa_session']) response.cookies.set(name,'',{httpOnly:true,secure:origin.startsWith('https://'),sameSite:'lax',path:'/',maxAge:0});
  return response;
}
