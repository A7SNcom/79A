import { appConfig } from '@/lib/runtime-config';
import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_KEY_DB = '/keys/79a-keys.sqlite';
const LEGACY_KEY_DB = '/keys/khutwa-keys.sqlite';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const AAD_PREFIX = '79a.a7sn.com/hasi/server-encryption/v1';
type Box = { version: 1; iv: string; ciphertext: string };

let keyDb: DatabaseSync | null = null;
const keyCache = new Map<string, Buffer>();
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64url');
const unb64 = (value: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_ciphertext');
  return Buffer.from(value, 'base64url');
};

function masterKey() {
  const encoded = appConfig('KEY_ENCRYPTION_KEY') || '';
  let key: Buffer;
  try { key = Buffer.from(encoded, 'base64'); } catch { throw new Error('server_key_unavailable'); }
  if (key.length !== 32 || key.toString('base64').replace(/=+$/g, '') !== encoded.replace(/=+$/g, '')) throw new Error('server_key_unavailable');
  return key;
}

function database() {
  if (keyDb) return keyDb;
  const configuredPath = appConfig('KEY_DB_PATH');
  if (!configuredPath && existsSync(DEFAULT_KEY_DB) && existsSync(LEGACY_KEY_DB)) throw new Error('ambiguous_key_database_path');
  const path = resolve(/* turbopackIgnore: true */ configuredPath || (existsSync(LEGACY_KEY_DB) ? LEGACY_KEY_DB : DEFAULT_KEY_DB));
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  keyDb = new DatabaseSync(path);
  keyDb.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  keyDb.exec(`CREATE TABLE IF NOT EXISTS user_data_keys (
    user_id TEXT PRIMARY KEY NOT NULL,
    wrapped_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    rotated_at INTEGER NOT NULL
  )`);
  chmodSync(path, 0o600);
  return keyDb;
}

function validUserId(userId: string) {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(userId)) throw new Error('invalid_user_id');
}

function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array) {
  const iv = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([iv, encrypted]);
}

function open(key: Uint8Array, boxed: Uint8Array, aad: Uint8Array) {
  const value = Buffer.from(boxed);
  if (value.length < NONCE_BYTES + TAG_BYTES + 1) throw new Error('invalid_ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, NONCE_BYTES));
  decipher.setAAD(aad);
  decipher.setAuthTag(value.subarray(value.length - TAG_BYTES));
  return Buffer.concat([decipher.update(value.subarray(NONCE_BYTES, value.length - TAG_BYTES)), decipher.final()]);
}

export function getUserDataKey(userId: string) {
  validUserId(userId);
  const cached = keyCache.get(userId);
  if (cached) return Buffer.from(cached);
  const db = database();
  const row = db.prepare('SELECT wrapped_key FROM user_data_keys WHERE user_id=?').get(userId) as { wrapped_key: string } | undefined;
  if (row) {
    const key = open(masterKey(), unb64(row.wrapped_key), Buffer.from(`${AAD_PREFIX}/key/${userId}`));
    if (key.length !== 32) throw new Error('invalid_user_key');
    keyCache.set(userId, key);
    return Buffer.from(key);
  }
  const key = randomBytes(32);
  const wrapped = b64(seal(masterKey(), key, Buffer.from(`${AAD_PREFIX}/key/${userId}`)));
  db.prepare('INSERT OR IGNORE INTO user_data_keys(user_id,wrapped_key,created_at,rotated_at) VALUES(?,?,?,?)').run(userId, wrapped, Date.now(), Date.now());
  const stored = db.prepare('SELECT wrapped_key FROM user_data_keys WHERE user_id=?').get(userId) as { wrapped_key: string } | undefined;
  if (!stored) throw new Error('user_key_create_failed');
  const actual = open(masterKey(), unb64(stored.wrapped_key), Buffer.from(`${AAD_PREFIX}/key/${userId}`));
  keyCache.set(userId, actual);
  return Buffer.from(actual);
}

export function deleteUserDataKey(userId: string) {
  validUserId(userId);
  database().prepare('DELETE FROM user_data_keys WHERE user_id=?').run(userId);
  keyCache.get(userId)?.fill(0);
  keyCache.delete(userId);
}

export function encryptUserVault(userId: string, value: unknown): Box {
  const key = getUserDataKey(userId);
  try {
    const iv = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`${AAD_PREFIX}/vault/${userId}`));
    const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value))), cipher.final(), cipher.getAuthTag()]);
    return { version: 1, iv: b64(iv), ciphertext: b64(encrypted) };
  } finally { key.fill(0); }
}

export function decryptUserVault<T>(userId: string, box: Box): T {
  if (!box || box.version !== 1 || typeof box.iv !== 'string' || typeof box.ciphertext !== 'string') throw new Error('invalid_vault');
  const key = getUserDataKey(userId);
  try {
    const iv = unb64(box.iv), encrypted = unb64(box.ciphertext);
    if (iv.length !== NONCE_BYTES || encrypted.length < TAG_BYTES + 1) throw new Error('invalid_vault');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`${AAD_PREFIX}/vault/${userId}`));
    decipher.setAuthTag(encrypted.subarray(encrypted.length - TAG_BYTES));
    const clear = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - TAG_BYTES)), decipher.final()]);
    try { return JSON.parse(clear.toString('utf8')) as T; }
    finally { clear.fill(0); }
  } finally { key.fill(0); }
}

export function encryptUserAttachment(userId: string, attachmentId: string, plaintext: Uint8Array) {
  validUserId(userId);
  if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) throw new Error('invalid_attachment_id');
  const key = getUserDataKey(userId);
  try {
    const boxed = seal(key, plaintext, Buffer.from(`${AAD_PREFIX}/attachment/${userId}/${attachmentId}`));
    return Buffer.concat([Buffer.from([1]), boxed]);
  } finally { key.fill(0); }
}

export function decryptUserAttachment(userId: string, attachmentId: string, ciphertext: Uint8Array) {
  validUserId(userId);
  if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) throw new Error('invalid_attachment_id');
  const value = Buffer.from(ciphertext);
  if (value.length < 1 + NONCE_BYTES + TAG_BYTES + 1 || value[0] !== 1) throw new Error('invalid_attachment');
  const key = getUserDataKey(userId);
  try { return open(key, value.subarray(1), Buffer.from(`${AAD_PREFIX}/attachment/${userId}/${attachmentId}`)); }
  finally { key.fill(0); }
}

export function isManagedVaultData(value: unknown): value is { version: 1; tasks: unknown[]; activity: unknown[]; details: Record<string, unknown>; journals: Record<string, unknown>; recurrenceChecks: unknown[]; profile: object; viewPositions: object } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return data.version === 1 && Array.isArray(data.tasks) && Array.isArray(data.activity)
    && Array.isArray(data.recurrenceChecks) && !!data.details && typeof data.details === 'object' && !Array.isArray(data.details)
    && !!data.journals && typeof data.journals === 'object' && !Array.isArray(data.journals)
    && !!data.profile && typeof data.profile === 'object' && !!data.viewPositions && typeof data.viewPositions === 'object';
}
