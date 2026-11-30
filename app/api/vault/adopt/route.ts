import { readSessionCookie } from '@/app/lib/session-cookies';
import { appConfig } from '@/lib/runtime-config';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { reply, validPost } from '../../../lib/collaboration';

export const dynamic = 'force-dynamic';

async function ensureTables() {
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS encrypted_vaults (
    user_id TEXT PRIMARY KEY NOT NULL, envelope TEXT NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS encrypted_vault_attachments (
    id TEXT NOT NULL, owner_id TEXT NOT NULL, object_key TEXT NOT NULL, size INTEGER NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY(owner_id,id)
  )`).run();
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  if (user.isGuest) return reply({ error: 'account_required' }, 401);
  const origin = request.headers.get('origin');
  if (!validPost(request) || !origin || origin !== appConfig('ORIGIN')) return reply({ error: 'invalid' }, 403);
  try {
    await ensureTables();
    const guestToken = readSessionCookie(await cookies(), 'guest');
    if (!guestToken || !/^[a-f0-9]{64}$/.test(guestToken)) return reply({ error: 'guest_vault_not_found' }, 404);
    const guestId = `guest_${createHash('sha256').update(guestToken).digest('hex')}`;
    const guest = await env.DB!.prepare('SELECT envelope FROM encrypted_vaults WHERE user_id=?').bind(guestId)
      .first<{ envelope: string }>();
    if (!guest) return reply({ error: 'guest_vault_not_found' }, 404);
    const account = await env.DB!.prepare('SELECT envelope FROM encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ envelope: string }>();
    const accountFiles = await env.DB!.prepare('SELECT 1 AS exists FROM encrypted_vault_attachments WHERE owner_id=? LIMIT 1').bind(user.userId).first();
    if (account && account.envelope !== guest.envelope || accountFiles && !account) return reply({ error: 'account_vault_exists' }, 409);

    if (!account) {
      const inserted = await env.DB!.prepare('INSERT INTO encrypted_vaults(user_id,envelope,revision,updated_at) SELECT ?,envelope,1,? FROM encrypted_vaults WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM encrypted_vaults WHERE user_id=?)')
        .bind(user.userId, Date.now(), guestId, user.userId).run();
      if (!inserted.meta.changes) {
        const raced = await env.DB!.prepare('SELECT envelope FROM encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ envelope: string }>();
        if (!raced || raced.envelope !== guest.envelope) return reply({ error: 'account_vault_exists' }, 409);
      }
    }
    await env.DB!.prepare('INSERT OR IGNORE INTO encrypted_vault_attachments(id,owner_id,object_key,size,created_at) SELECT id,?,object_key,size,created_at FROM encrypted_vault_attachments WHERE owner_id=?')
      .bind(user.userId, guestId).run();
    await env.DB!.prepare('DELETE FROM encrypted_vault_attachments WHERE owner_id=?').bind(guestId).run();
    await env.DB!.prepare('DELETE FROM encrypted_vaults WHERE user_id=?').bind(guestId).run();
    return reply({ ok: true, vaultId: user.userId });
  } catch { return reply({ error: 'failed' }, 500); }
}
