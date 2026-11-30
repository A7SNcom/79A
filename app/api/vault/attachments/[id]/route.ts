import { appConfig } from '@/lib/runtime-config';
import { env } from '@/lib/selfhost-storage';
import { acquireUpload, MAX_USER_ATTACHMENT_BYTES } from '@/lib/upload-guard';
import { decryptUserAttachment, encryptUserAttachment } from '@/lib/server-encryption';
import { getChatGPTUser } from '../../../../chatgpt-auth';
import { reply, validId } from '../../../../lib/collaboration';

export const dynamic = 'force-dynamic';
const MAX_BYTES = 80 * 1024 * 1024;
async function ensureTable() {
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS server_encrypted_attachments (
    id TEXT NOT NULL, owner_id TEXT NOT NULL, object_key TEXT NOT NULL, size INTEGER NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY(owner_id,id)
  )`).run();
}
function sameOrigin(request: Request) { const origin = request.headers.get('origin'); return !!origin && origin === appConfig('ORIGIN'); }

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  if (!sameOrigin(request) || request.headers.get('content-type') !== 'application/octet-stream') return reply({ error: 'invalid' }, 403);
  const { id } = await context.params;
  if (!validId(id) || !/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'invalid' }, 400);
  const size = Number(request.headers.get('content-length'));
  if (!request.body || !Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) return reply({ error: 'size_limit' }, 413);
  const release = await acquireUpload(size);
  if (!release) return reply({ error: 'storage_busy_or_full' }, 503);
  let objectKey = '';
  try {
    await ensureTable();
    const usage = await env.DB!.prepare(`SELECT COALESCE(SUM(size),0) AS used FROM server_encrypted_attachments WHERE owner_id=? AND id<>?`)
      .bind(user.userId, id).first<{used:number}>();
    if ((usage?.used ?? 0) + size > MAX_USER_ATTACHMENT_BYTES) return reply({ error: 'storage_limit' }, 413);
    const clear = new Uint8Array(await request.arrayBuffer());
    if (clear.length !== size || clear.length > MAX_BYTES) return reply({ error: 'size_limit' }, 413);
    const encrypted = encryptUserAttachment(user.userId, id, clear);
    clear.fill(0);
    objectKey = `attachments/${crypto.randomUUID()}`;
    const object = await env.BUCKET!.put(objectKey, new Blob([encrypted]).stream() as ReadableStream, { httpMetadata: { contentType: 'application/octet-stream' } });
    if (!object || object.size !== encrypted.length) { await env.BUCKET!.delete(objectKey).catch(() => {}); return reply({ error: 'upload_failed' }, 500); }
    await ensureTable();
    const previous = await env.DB!.prepare('SELECT object_key FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(user.userId, id).first<{ object_key: string }>();
    await env.DB!.prepare(`INSERT INTO server_encrypted_attachments(id,owner_id,object_key,size,created_at) VALUES(?,?,?,?,?)
      ON CONFLICT(owner_id,id) DO UPDATE SET object_key=excluded.object_key,size=excluded.size,created_at=excluded.created_at`)
      .bind(id, user.userId, objectKey, size, Date.now()).run();
    if (previous) await env.BUCKET!.delete(previous.object_key).catch(() => {});
    return reply({ id });
  } catch { if (objectKey) await env.BUCKET!.delete(objectKey).catch(() => {}); return reply({ error: 'upload_failed' }, 500); }
  finally { release(); }
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  const { id } = await context.params;
  if (!validId(id) || !/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'invalid' }, 400);
  try {
    await ensureTable();
    const row = await env.DB!.prepare('SELECT object_key,size FROM server_encrypted_attachments WHERE owner_id=? AND id=?')
      .bind(user.userId, id).first<{ object_key: string; size: number }>();
    if (!row) return reply({ error: 'not_found' }, 404);
    const object = await env.BUCKET!.get(row.object_key);
    if (!object) return reply({ error: 'not_found' }, 404);
    const ciphertext = new Uint8Array(await object.arrayBuffer());
    const clear = decryptUserAttachment(user.userId, id, ciphertext);
    if (clear.length !== row.size) return reply({ error: 'invalid_attachment' }, 500);
    return new Response(clear as unknown as BodyInit, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(row.size), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return reply({ error: 'failed' }, 500); }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  if (!sameOrigin(request)) return reply({ error: 'invalid' }, 403);
  const { id } = await context.params;
  if (!validId(id) || !/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'invalid' }, 400);
  try {
    await ensureTable();
    const row = await env.DB!.prepare('SELECT object_key FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(user.userId, id).first<{ object_key: string }>();
    if (!row) return reply({ error: 'not_found' }, 404);
    await env.DB!.prepare('DELETE FROM server_encrypted_attachments WHERE owner_id=? AND id=?').bind(user.userId, id).run();
    await env.BUCKET!.delete(row.object_key).catch(() => {});
    return reply({ ok: true });
  } catch { return reply({ error: 'failed' }, 500); }
}
