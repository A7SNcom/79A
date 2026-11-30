# Hasa

Arabic task and journal app. Next.js, SQLite, and local attachments. MIT licensed.

## Self-host

Requires Node.js 22.13+, Corepack, pnpm, Python 3, Docker Compose, HTTPS, and outbound SMTP port 25. Configure SPF, DKIM and DMARC for your mail domain.

1. Create private data, config, and key directories **outside** this repository, owned by UID/GID 1000. Export their absolute paths as `HASA_DATA_DIR`, `HASA_CONFIG_DIR`, and `HASA_KEYS_DIR`.
2. Copy `.env.example` to `$HASA_CONFIG_DIR/runtime.env`. Set your HTTPS origin, mail domain and HELO; generate unique secrets and a 32-byte Base64 key (`openssl rand -base64 32`). Put your DKIM private key in `$HASA_CONFIG_DIR/dkim-private.pem`. Protect these files.
3. Create a **new** database and ensure UID 1000 can read and write it:

   ```sh
   python3 scripts/init-selfhost-db.py "$HASA_DATA_DIR/khutwa.sqlite"
   ```

4. Build and start, then place an HTTPS reverse proxy in front of `127.0.0.1:3000`. Apply per-client rate limits to login and verification at the trusted proxy:

   ```sh
   corepack pnpm install --frozen-lockfile
   KHUTWA_DATA_DIR=/data KHUTWA_ORIGIN=https://example.com corepack pnpm exec next build
   docker build -t hasa:local .
   docker compose up -d
   ```

Replace the example origin with your own. For local development, configure separate data and keys, then run `corepack pnpm exec next dev`. The `npm run dev` and `npm run build` commands target the alternative Sites/Vinext runtime.

## Tests and backups

Run `node --test scripts/*.test.mjs`. After building, run `node scripts/security.integration.mjs`. Back up data, attachments, the key database, the master key and configuration together; test recovery. `scripts/backup.py` is legacy and does **not** back up current keys. See [encryption](docs/end-to-end-encryption.md).

Never publish secrets, real configuration, backups or user data. A server operator can decrypt stored content. Review security and operations before a public deployment. Third-party dependencies and assets have their own licenses.
