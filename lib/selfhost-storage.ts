import { appConfig } from '@/lib/runtime-config';
import 'server-only';
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// The D1 compatibility surface used by this application. Batch operations are
// synchronous transactions, so another request cannot interleave statements.
const dataDir = resolve(/* turbopackIgnore: true */ appConfig('DATA_DIR') || '/data');
const currentDbPath = join(dataDir, '79a.sqlite');
const legacyDbPath = join(dataDir, 'khutwa.sqlite');
if (existsSync(currentDbPath) && existsSync(legacyDbPath)) throw new Error('ambiguous_database_path');
const dbPath = existsSync(legacyDbPath) ? legacyDbPath : currentDbPath;
type Params = (string | number | null | Uint8Array)[];
class Statement {
  constructor(private db: DatabaseSync, private sql: string, private params: Params = []) {}
  bind(...params: Params) { return new Statement(this.db, this.sql, params); }
  async all<T = Record<string, unknown>>() { return { results: this.db.prepare(this.sql).all(...this.params) as T[] }; }
  async first<T = unknown>() { return (this.db.prepare(this.sql).get(...this.params) ?? null) as T | null; }
  execute() { const r = this.db.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) }, success: true }; }
  async run() { return this.execute(); }
}
class Database {
  private connection?: DatabaseSync;
  private get db() {
    if (!this.connection) {
      this.connection = new DatabaseSync(dbPath);
      this.connection.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    }
    return this.connection;
  }
  prepare(sql: string) { return new Statement(this.db, sql); }
  async batch(statements: Statement[]) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const results = statements.map(s => s.execute()); this.db.exec('COMMIT'); return results; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  compact() {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);');
  }
}
function objectPath(key: string) {
  if (!/^attachments\/[0-9a-f-]{36}$/i.test(key)) throw new Error('Invalid object key');
  return join(/* turbopackIgnore: true */ dataDir, key);
}
class Bucket {
  async get(key: string, options?: { range?: { offset: number; length: number } }) {
    const file = objectPath(key);
    let size: number;
    try { size = (await stat(/* turbopackIgnore: true */ file)).size; } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const range = options?.range;
    const read = () => createReadStream(/* turbopackIgnore: true */ file, range ? { start: range.offset, end: range.offset + range.length - 1 } : undefined);
    return {
      body: Readable.toWeb(read()) as ReadableStream,
      size,
      async arrayBuffer() {
        const chunks: Buffer[] = [];
        for await (const chunk of read()) chunks.push(Buffer.from(chunk));
        const data = Buffer.concat(chunks);
        return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      },
    };
  }
  async put(key: string, body: ReadableStream, _options?: { httpMetadata?: { contentType?: string } }) {
    const file = objectPath(key);
    await mkdir(join(dataDir, 'attachments'), { recursive: true, mode: 0o700 });
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
      const size = (await stat(temp)).size;
      await rename(temp, file);
      return { size };
    } catch (error) { await rm(temp, { force: true }); throw error; }
  }
  async delete(key: string) { await rm(objectPath(key), { force: true }); }
}
const globalStorage = globalThis as typeof globalThis & { app79aStorage?: { DB: Database; BUCKET: Bucket } };
export const env = globalStorage.app79aStorage ??= { DB: new Database(), BUCKET: new Bucket() };
