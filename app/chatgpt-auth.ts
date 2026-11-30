import { readSessionCookie } from '@/app/lib/session-cookies';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createHash } from 'node:crypto';
import { env } from '@/lib/selfhost-storage';

export type ChatGPTUser = { userId: string; displayName: string; email: string; fullName: string | null; isGuest?: boolean };

export async function getChatGPTUser(): Promise<ChatGPTUser | null> {
  const token = readSessionCookie(await cookies(), 'session');
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const hash = createHash('sha256').update(token).digest('hex');
    const user = await env.DB.prepare(`SELECT u.user_id AS userId, u.display_name AS displayName,
      u.email, u.display_name AS fullName FROM auth_sessions s JOIN auth_users u ON u.user_id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0`).bind(hash, Date.now()).first<ChatGPTUser>();
    if (user) return user;
  }

  const guestToken = readSessionCookie(await cookies(), 'guest');
  if (!guestToken || !/^[a-f0-9]{64}$/.test(guestToken)) return null;
  const guestId = createHash('sha256').update(guestToken).digest('hex');
  return { userId: `guest_${guestId}`, displayName: 'زائر', email: 'guest@local.invalid', fullName: 'زائر', isGuest: true };
}
export async function requireChatGPTUser(returnTo: string): Promise<ChatGPTUser> {
  const user = await getChatGPTUser();
  if (!user) redirect(chatGPTSignInPath(returnTo));
  return user;
}
export function safeReturnPath(value: string) {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  try {
    const url = new URL(value, 'https://app.local');
    if (url.origin !== 'https://app.local' || /^\/(signin-with-chatgpt|signout-with-chatgpt|login|verify|verify-code)(\/|$)/.test(url.pathname)) return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return '/'; }
}
export function chatGPTSignInPath(returnTo: string) { return `/signin-with-chatgpt?return_to=${encodeURIComponent(safeReturnPath(returnTo))}`; }
export function chatGPTSignOutPath(returnTo = '/') { return `/signout-with-chatgpt?return_to=${encodeURIComponent(safeReturnPath(returnTo))}`; }
