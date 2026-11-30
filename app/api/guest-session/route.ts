import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const origin = process.env.KHUTWA_ORIGIN;
  if (!origin || request.headers.get('origin') !== origin) return new Response('Forbidden', { status: 403 });

  const user = await getChatGPTUser();
  if (user) return NextResponse.json({ ready: true }, { headers: { 'Cache-Control': 'no-store' } });

  const existing = (await cookies()).get('khutwa_guest')?.value;
  if (existing && /^[a-f0-9]{64}$/.test(existing)) return NextResponse.json({ ready: true }, { headers: { 'Cache-Control': 'no-store' } });

  const response = NextResponse.json({ ready: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set('khutwa_guest', randomBytes(32).toString('hex'), {
    httpOnly: true,
    secure: origin.startsWith('https://'),
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}
