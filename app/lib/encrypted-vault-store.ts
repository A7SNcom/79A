import { decryptVault, encryptVault, type VaultEnvelope } from './e2ee';

export type EncryptedVaultSnapshot<T> = {
  vaultId: string;
  isGuest: boolean;
  data: T;
  revision: number;
  updatedAt: number | null;
};

type ServerSnapshot = {
  vaultId: string;
  isGuest: boolean;
  envelope: VaultEnvelope | null;
  revision: number;
  updatedAt: number | null;
};

async function readServerSnapshot(): Promise<ServerSnapshot> {
  const response = await fetch('/api/vault', { cache: 'no-store' });
  if (!response.ok) throw new Error('vault_read_failed');
  const value = await response.json() as Partial<ServerSnapshot>;
  if (typeof value.vaultId !== 'string' || typeof value.isGuest !== 'boolean' || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || (value.envelope !== null && !value.envelope)) {
    throw new Error('invalid_vault_response');
  }
  return {
    vaultId: value.vaultId,
    isGuest: value.isGuest,
    envelope: value.envelope ?? null,
    revision: Number(value.revision),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : null,
  };
}

export async function readEncryptedVault<T>(key: CryptoKey): Promise<EncryptedVaultSnapshot<T> | null> {
  const snapshot = await readServerSnapshot();
  if (!snapshot.envelope) return null;
  return {
    vaultId: snapshot.vaultId,
    isGuest: snapshot.isGuest,
    data: await decryptVault<T>(key, snapshot.envelope),
    revision: snapshot.revision,
    updatedAt: snapshot.updatedAt,
  };
}

export async function writeEncryptedVault<T>(key: CryptoKey, data: T, expectedRevision: number) {
  const envelope = await encryptVault(key, data);
  const body = JSON.stringify({ envelope, revision: expectedRevision });
  const response = await fetch('/api/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    cache: 'no-store',
  });
  if (response.status === 409) throw new Error('vault_conflict');
  if (!response.ok) throw new Error('vault_write_failed');
  const result = await response.json() as { revision?: unknown; updatedAt?: unknown };
  if (!Number.isSafeInteger(result.revision) || Number(result.revision) !== expectedRevision + 1) {
    throw new Error('invalid_vault_response');
  }
  return { revision: Number(result.revision), updatedAt: typeof result.updatedAt === 'number' ? result.updatedAt : Date.now() };
}
