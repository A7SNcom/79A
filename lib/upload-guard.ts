import { statfs } from 'node:fs/promises';
import { resolve } from 'node:path';
import { appConfig } from './runtime-config';

// Separate bounded slots prevent a slow attachment from blocking vault saves.
const state = globalThis as typeof globalThis & { app79aUploads?: Partial<Record<'attachment' | 'vault', number>> };
const reserve = BigInt(512 * 1024 * 1024);

export async function acquireUpload(bytes: number, kind: 'attachment' | 'vault' = 'attachment'): Promise<(() => void) | null> {
  const active = state.app79aUploads ??= {};
  if ((active[kind] ?? 0) >= 1) return null;
  active[kind] = (active[kind] ?? 0) + 1;
  let released = false;
  const release = () => { if (!released) { released = true; active[kind] = Math.max(0, (active[kind] ?? 1) - 1); } };
  try {
    const volume = await statfs(resolve(/* turbopackIgnore: true */ appConfig('DATA_DIR') || '/data'), { bigint: true });
    if (volume.bavail * volume.bsize < reserve + BigInt(2) * BigInt(bytes)) { release(); return null; }
    return release;
  } catch { release(); return null; }
}

export const MAX_USER_ATTACHMENT_BYTES = 1024 * 1024 * 1024;
