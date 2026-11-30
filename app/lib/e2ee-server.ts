import { env } from '@/lib/selfhost-storage';
import { reply } from './collaboration';

/** Legacy relational data APIs stay closed after the server-encrypted vault is initialized. */
export async function rejectLegacyDataAccess(userId: string) {
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS server_encrypted_vaults (
    user_id TEXT PRIMARY KEY NOT NULL, ciphertext TEXT NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  const vault = await env.DB!.prepare('SELECT 1 AS enabled FROM server_encrypted_vaults WHERE user_id=?').bind(userId).first();
  return vault ? null : reply({ error: 'server_encrypted_vault_required' }, 423);
}
