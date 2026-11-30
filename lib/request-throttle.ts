import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { appConfig } from './runtime-config';

type Bucket = { expires: number; count: number };
const shared = globalThis as typeof globalThis & { app79aRateBuckets?: Map<string, Bucket> };
const buckets = shared.app79aRateBuckets ??= new Map<string, Bucket>();

// The configured header must be overwritten by the trusted reverse proxy.
export function requestLimit(request: Request, scope: string, limit: number, windowMs: number): boolean {
  const header = appConfig('CLIENT_IP_HEADER');
  if (!header) return true;
  if (!/^[a-z0-9-]{1,64}$/i.test(header)) return false;
  const ip = request.headers.get(header)?.trim() || '';
  if (!isIP(ip)) return false;
  const now = Date.now();
  const key = `${scope}:${createHash('sha256').update(ip).digest('hex')}`;
  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.expires) {
    if (buckets.size >= 10000) for (const [name, entry] of buckets) if (now >= entry.expires) buckets.delete(name);
    if (buckets.size >= 10000 && !buckets.has(key)) return false;
    bucket = { expires: now + windowMs, count: 0 };
    buckets.set(key, bucket);
  }
  if (bucket.count >= limit) return false;
  bucket.count++;
  return true;
}
