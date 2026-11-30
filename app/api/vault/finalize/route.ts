import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { reply, validPost } from '../../../lib/collaboration';

export const dynamic = 'force-dynamic';
const BATCH_FILES = 20;

async function ensureTables() {
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS server_encrypted_vaults (
    user_id TEXT PRIMARY KEY NOT NULL, ciphertext TEXT NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS daily_journals (
    user_id TEXT NOT NULL, journal_date TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
    PRIMARY KEY(user_id,journal_date)
  )`).run();
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  if (!request.headers.get('origin') || request.headers.get('origin') !== process.env.KHUTWA_ORIGIN || !validPost(request)) return reply({ error: 'invalid' }, 403);
  try {
    const body = await request.json() as { confirm?: unknown; revision?: unknown };
    if (body.confirm !== 'I_HAVE_VERIFIED_MY_ENCRYPTED_VAULT' || !Number.isSafeInteger(body.revision)) return reply({ error: 'confirmation_required' }, 400);
    await ensureTables();
    const vault = await env.DB!.prepare('SELECT revision FROM server_encrypted_vaults WHERE user_id=?').bind(user.userId).first<{ revision: number }>();
    if (!vault || vault.revision !== body.revision) return reply({ error: 'vault_not_saved' }, 409);

    const files = await env.DB!.prepare(`SELECT a.id,a.object_key FROM task_attachments a JOIN tasks t ON t.id=a.task_id
      WHERE t.user_id=? AND a.object_key IS NOT NULL ORDER BY a.id LIMIT ?`)
      .bind(user.userId, BATCH_FILES).all<{ id: string; object_key: string }>();
    for (const file of files.results) {
      await env.BUCKET!.delete(file.object_key);
      await env.DB!.prepare('DELETE FROM task_attachments WHERE id=? AND object_key=?').bind(file.id, file.object_key).run();
    }
    const remaining = await env.DB!.prepare(`SELECT 1 AS pending FROM task_attachments a JOIN tasks t ON t.id=a.task_id
      WHERE t.user_id=? AND a.object_key IS NOT NULL LIMIT 1`).bind(user.userId).first();
    if (remaining) return reply({ ok: false, more: true });

    await env.DB!.batch([
      env.DB!.prepare('DROP TRIGGER IF EXISTS activity_no_delete'),
      env.DB!.prepare('DELETE FROM activity WHERE owner_id=? OR actor_id=?').bind(user.userId, user.userId),
      env.DB!.prepare('DELETE FROM task_attachments WHERE task_id IN (SELECT id FROM tasks WHERE user_id=?)').bind(user.userId),
      env.DB!.prepare('DELETE FROM task_details WHERE task_id IN (SELECT id FROM tasks WHERE user_id=?)').bind(user.userId),
      env.DB!.prepare('DELETE FROM recurrence_checks WHERE task_id IN (SELECT id FROM tasks WHERE user_id=?)').bind(user.userId),
      env.DB!.prepare('DELETE FROM share_members WHERE user_id=? OR share_id IN (SELECT id FROM share_links WHERE owner_id=?)').bind(user.userId, user.userId),
      env.DB!.prepare('DELETE FROM share_links WHERE owner_id=?').bind(user.userId),
      env.DB!.prepare('DELETE FROM task_order WHERE user_id=?').bind(user.userId),
      env.DB!.prepare('DELETE FROM daily_journals WHERE user_id=?').bind(user.userId),
      env.DB!.prepare('DELETE FROM profiles WHERE user_id=?').bind(user.userId),
      env.DB!.prepare('DELETE FROM tasks WHERE user_id=?').bind(user.userId),
      env.DB!.prepare("CREATE TRIGGER activity_no_delete BEFORE DELETE ON activity BEGIN SELECT RAISE(ABORT, 'activity is append-only'); END"),
    ]);
    env.DB!.compact();
    return reply({ ok: true, more: false });
  } catch { return reply({ error: 'finalize_failed' }, 500); }
}
