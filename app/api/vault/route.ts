import { readSessionCookie } from '@/app/lib/session-cookies';
import { appConfig } from '@/lib/runtime-config';
import { createHash, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { env } from '@/lib/selfhost-storage';
import { acquireUpload } from '@/lib/upload-guard';
import { mergeGuestVault } from '@/lib/merge-guest-vault';
import type { EncryptedAppData } from '@/app/lib/encrypted-vault-model';
import { decryptUserAttachment, decryptUserVault, encryptUserAttachment, encryptUserVault, isManagedVaultData } from '@/lib/server-encryption';
import { getChatGPTUser } from '../../chatgpt-auth';
import { reply, validPost } from '../../lib/collaboration';

export const dynamic = 'force-dynamic';
const MAX_VAULT_BYTES = 40 * 1024 * 1024;
const TABLE = 'server_encrypted_vaults';
const ATTACHMENTS = 'server_encrypted_attachments';

async function ensureTable() {
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    user_id TEXT PRIMARY KEY NOT NULL,
    ciphertext TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`).run();
}

async function adoptGuestVault(accountId: string): Promise<{pending: boolean; clearCookie?: string}> {
  const jar = await cookies();
  const cookieName = jar.get('app79a_guest')?.value ? 'app79a_guest' : 'khutwa_guest';
  const guestToken = readSessionCookie(jar, 'guest');
  if (!guestToken || !/^[a-f0-9]{64}$/.test(guestToken)) return {pending:false};
  const guestId = `guest_${createHash('sha256').update(guestToken).digest('hex')}`;
  await env.DB!.prepare('CREATE TABLE IF NOT EXISTS server_guest_adoptions (account_id TEXT NOT NULL, guest_id TEXT NOT NULL, PRIMARY KEY(account_id,guest_id))').run();
  const completed = await env.DB!.prepare('SELECT 1 FROM server_guest_adoptions WHERE account_id=? AND guest_id=?').bind(accountId,guestId).first();
  if (completed) return {pending:false,clearCookie:cookieName};
  const account = await env.DB!.prepare(`SELECT ciphertext,revision FROM ${TABLE} WHERE user_id=?`).bind(accountId).first<{ciphertext:string;revision:number}>();
  const guest = await env.DB!.prepare(`SELECT ciphertext,revision FROM ${TABLE} WHERE user_id=?`).bind(guestId).first<{ciphertext:string;revision:number}>();
  if (!guest) return {pending:false};
  const guestData = decryptUserVault<unknown>(guestId, JSON.parse(guest.ciphertext));
  if (!isManagedVaultData(guestData)) throw new Error('invalid_guest_vault');
  let data = guestData as EncryptedAppData;
  if (account) {
    const existing = decryptUserVault<unknown>(accountId, JSON.parse(account.ciphertext));
    if (!isManagedVaultData(existing)) throw new Error('invalid_account_vault');
    const merged = mergeGuestVault(existing as EncryptedAppData, data);
    // Conflicts leave both vaults untouched and keep the existing account usable.
    if (!merged) return {pending:true};
    data = merged;
  }
  if (Buffer.byteLength(JSON.stringify(data)) > Math.floor(MAX_VAULT_BYTES * 3 / 4) - 1024) return {pending:true};
  // Copy and verify all files before making the account vault visible. Keep the
  // guest source intact so an interrupted migration can be retried safely.
  await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS ${ATTACHMENTS} (id TEXT NOT NULL,owner_id TEXT NOT NULL,object_key TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner_id,id))`).run();
  const rows = await env.DB!.prepare(`SELECT id,object_key,size FROM ${ATTACHMENTS} WHERE owner_id=?`).bind(guestId).all<{id:string;object_key:string;size:number}>();
  for (const row of rows.results) {
    const object = await env.BUCKET!.get(row.object_key);
    if (!object) throw new Error('guest_attachment_missing');
    const clear = decryptUserAttachment(guestId, row.id, new Uint8Array(await object.arrayBuffer()));
    if (clear.length !== row.size) throw new Error('invalid_guest_attachment');
    let existing = await env.DB!.prepare(`SELECT object_key,size FROM ${ATTACHMENTS} WHERE owner_id=? AND id=?`)
      .bind(accountId, row.id).first<{object_key:string;size:number}>();
    if (!existing) {
      const cipher = encryptUserAttachment(accountId, row.id, clear);
      const newObjectKey = `attachments/${randomUUID()}`;
      await env.BUCKET!.put(newObjectKey, new Blob([cipher]).stream() as ReadableStream, {httpMetadata:{contentType:'application/octet-stream'}});
      try {
        const inserted = await env.DB!.prepare(`INSERT OR IGNORE INTO ${ATTACHMENTS}(id,owner_id,object_key,size,created_at) VALUES(?,?,?,?,?)`)
          .bind(row.id, accountId, newObjectKey, row.size, Date.now()).run();
        if (!inserted.meta.changes) await env.BUCKET!.delete(newObjectKey);
      } catch (error) {
        await env.BUCKET!.delete(newObjectKey).catch(() => {});
        throw error;
      }
      existing = await env.DB!.prepare(`SELECT object_key,size FROM ${ATTACHMENTS} WHERE owner_id=? AND id=?`)
        .bind(accountId, row.id).first<{object_key:string;size:number}>();
    }
    if (!existing || existing.size !== row.size) throw new Error('guest_attachment_conflict');
    const copy = await env.BUCKET!.get(existing.object_key);
    if (!copy) throw new Error('guest_attachment_copy_missing');
    const copied = decryptUserAttachment(accountId, row.id, new Uint8Array(await copy.arrayBuffer()));
    const matches = Buffer.from(clear).equals(Buffer.from(copied));
    clear.fill(0);
    copied.fill(0);
    if (!matches) throw new Error('guest_attachment_conflict');
  }
  const accountCiphertext = JSON.stringify(encryptUserVault(accountId, data));
  const now = Date.now();
  const write = account
    ? env.DB!.prepare(`UPDATE ${TABLE} SET ciphertext=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM ${TABLE} WHERE user_id=? AND revision=?)`).bind(accountCiphertext,now,accountId,account.revision,guestId,guest.revision)
    : env.DB!.prepare(`INSERT OR IGNORE INTO ${TABLE}(user_id,ciphertext,revision,updated_at) SELECT ?,?,1,? WHERE EXISTS(SELECT 1 FROM ${TABLE} WHERE user_id=? AND revision=?)`).bind(accountId,accountCiphertext,now,guestId,guest.revision);
  const result = await env.DB!.batch([write,env.DB!.prepare('INSERT OR IGNORE INTO server_guest_adoptions(account_id,guest_id) SELECT ?,? WHERE changes()>0').bind(accountId,guestId)]);
  if (!result[0].meta.changes || !result[1].meta.changes) throw new Error('guest_vault_adoption_conflict');
  return {pending:false,clearCookie:cookieName};
}

function decodeTransport(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('invalid_payload');
  const envelope = value as Record<string, unknown>;
  if (envelope.version !== 1 || typeof envelope.ciphertext !== 'string' || !/^[A-Za-z0-9_-]+$/.test(envelope.ciphertext) || envelope.ciphertext.length > MAX_VAULT_BYTES * 1.4) throw new Error('invalid_payload');
  const bytes = Buffer.from(envelope.ciphertext, 'base64url');
  if (bytes.length > MAX_VAULT_BYTES || bytes.toString('base64url') !== envelope.ciphertext) throw new Error('invalid_payload');
  const data = JSON.parse(bytes.toString('utf8')) as unknown;
  if (!isManagedVaultData(data)) throw new Error('invalid_payload');
  return data;
}
function encodeTransport(data: unknown) {
  return { version: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: Buffer.from(JSON.stringify(data)).toString('base64url') };
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  try {
    await ensureTable();
    let guestDataPending = false;
    let clearGuestCookie: string | undefined;
    if (!user.isGuest) {
      try { const adoption = await adoptGuestVault(user.userId); guestDataPending = adoption.pending; clearGuestCookie = adoption.clearCookie; }
      catch (error) {
        // Preserve access to an existing account if a guest copy needs retry.
        const existing = await env.DB!.prepare(`SELECT 1 FROM ${TABLE} WHERE user_id=?`).bind(user.userId).first();
        if (!existing) throw error;
        guestDataPending = true;
      }
    }
    const row = await env.DB!.prepare(`SELECT ciphertext,revision,updated_at AS updatedAt FROM ${TABLE} WHERE user_id=?`)
      .bind(user.userId).first<{ ciphertext: string; revision: number; updatedAt: number }>();
    const data = row ? decryptUserVault<unknown>(user.userId, JSON.parse(row.ciphertext)) : null;
    if (data && !isManagedVaultData(data)) return reply({ error: 'invalid_stored_vault' }, 500);
    const response = NextResponse.json({ vaultId: user.userId, isGuest: !!user.isGuest, guestDataPending, envelope: data ? encodeTransport(data) : null, revision: row?.revision ?? 0, updatedAt: row?.updatedAt ?? null }, {headers:{'Cache-Control':'no-store'}});
    if (clearGuestCookie && data) response.cookies.set(clearGuestCookie,'',{httpOnly:true,secure:appConfig('ORIGIN')?.startsWith('https://') ?? false,sameSite:'lax',path:'/',maxAge:0});
    return response;
  } catch { return reply({ error: 'failed' }, 500); }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  const origin = request.headers.get('origin');
  if (!validPost(request) || !origin || origin !== appConfig('ORIGIN')) return reply({ error: 'invalid' }, 403);
  const length = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_VAULT_BYTES) return reply({ error: 'size_limit' }, 413);
  const release = await acquireUpload(length, 'vault');
  if (!release) return reply({ error: 'storage_busy_or_full' }, 503);
  try {
    const body = await request.json() as { envelope?: unknown; revision?: unknown } | null;
    if (!body || Object.keys(body).sort().join(',') !== 'envelope,revision' || !Number.isSafeInteger(body.revision) || Number(body.revision) < 0) return reply({ error: 'invalid' }, 400);
    const data = decodeTransport(body.envelope);
    await ensureTable();
    const now = Date.now();
    const encrypted = JSON.stringify(encryptUserVault(user.userId, data));
    const result = await env.DB!.prepare(`INSERT INTO ${TABLE}(user_id,ciphertext,revision,updated_at)
      VALUES(?,?,1,?) ON CONFLICT(user_id) DO UPDATE SET ciphertext=excluded.ciphertext,
      revision=${TABLE}.revision+1,updated_at=excluded.updated_at WHERE ${TABLE}.revision=?`)
      .bind(user.userId, encrypted, now, Number(body.revision)).run();
    if (!result.meta.changes) return reply({ error: 'conflict' }, 409);
    const row = await env.DB!.prepare(`SELECT revision FROM ${TABLE} WHERE user_id=?`).bind(user.userId).first<{ revision: number }>();
    return reply({ revision: row?.revision ?? 1, updatedAt: now });
  } catch { return reply({ error: 'failed' }, 500); }
  finally { release(); }
}
