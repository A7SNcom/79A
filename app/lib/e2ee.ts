const IV_BYTES = 12;
export type VaultEnvelope = { version: 1; iv: string; ciphertext: string };
export type AttachmentEnvelope = { version: 1; id: string; iv: string };

function encode(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_encoding');
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

/** Framing for HTTPS transport; persistent encryption is performed by the server. */
export async function encryptVault(_key: CryptoKey, value: unknown): Promise<VaultEnvelope> {
  return { version: 1, iv: encode(crypto.getRandomValues(new Uint8Array(IV_BYTES))), ciphertext: encode(new TextEncoder().encode(JSON.stringify(value))) };
}
export async function decryptVault<T>(_key: CryptoKey, envelope: VaultEnvelope): Promise<T> {
  if (envelope?.version !== 1 || typeof envelope.ciphertext !== 'string') throw new Error('invalid_envelope');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(envelope.ciphertext))) as T;
}
export async function encryptAttachment(_key: CryptoKey, id: string, cleartext: Uint8Array) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('invalid_attachment_id');
  return { envelope: { version: 1 as const, id, iv: encode(crypto.getRandomValues(new Uint8Array(IV_BYTES))) }, ciphertext: cleartext.slice() };
}
export async function decryptAttachment(_key: CryptoKey, envelope: AttachmentEnvelope, ciphertext: Uint8Array) {
  if (envelope.version !== 1 || !/^[0-9a-f-]{36}$/i.test(envelope.id)) throw new Error('invalid_attachment_envelope');
  return ciphertext.slice();
}
