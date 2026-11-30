type CookieReader = { get(name: string): { value: string } | undefined };

export function readSessionCookie(cookies: CookieReader, name: 'session' | 'guest' | 'pending_email' | 'migration'): string | undefined {
  const current = cookies.get(`app79a_${name}`)?.value;
  if (current) return current;
  const legacy = name === 'migration' ? 'hasa_migration' : `khutwa_${name}`;
  return cookies.get(legacy)?.value || undefined;
}
