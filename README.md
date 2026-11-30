# 79A (حصى)

Arabic task and journal app. Next.js, SQLite, and local attachments. MIT licensed.

Try it: https://79A.a7sn.com

## Self-host

Requires Node.js 22.13+, Corepack, pnpm, Python 3, Docker Compose, HTTPS, and outbound SMTP port 25. Configure SPF, DKIM and DMARC for your mail domain.

1. Create private data, config, and key directories **outside** this repository, owned by UID/GID 1000. Export their absolute paths as `APP79A_DATA_DIR`, `APP79A_CONFIG_DIR`, and `APP79A_KEYS_DIR`.
2. Copy `.env.example` to `$APP79A_CONFIG_DIR/runtime.env`. Set your HTTPS origin, mail domain and HELO; generate unique secrets and a 32-byte Base64 key (`openssl rand -base64 32`). Put your DKIM private key in `$APP79A_CONFIG_DIR/dkim-private.pem`. Protect these files.
3. Create a **new** database and ensure UID 1000 can read and write it:

   ```sh
   python3 scripts/init-selfhost-db.py "$APP79A_DATA_DIR/79a.sqlite"
   ```

4. Build and start, then place an HTTPS reverse proxy in front of `127.0.0.1:3000`. Apply per-client rate limits at the trusted proxy. Optionally set `APP79A_CLIENT_IP_HEADER` to a header the proxy overwrites with the client IP. Uploads are limited to 1 GiB per account and retain 512 MiB of free disk:

   ```sh
   corepack pnpm install --frozen-lockfile
   APP79A_DATA_DIR=/data APP79A_ORIGIN=https://example.com corepack pnpm exec next build
   docker build -t 79a:local .
   docker compose up -d
   ```

Replace the example origin with your own. For local development, configure separate data and keys, then run `corepack pnpm exec next dev`. The `npm run dev` and `npm run build` commands target the alternative Sites/Vinext runtime.

## Tests and backups

Run `corepack pnpm lint` and `node --test scripts/*.test.mjs`. After building, run `node scripts/security.integration.mjs`. Lint reports React Compiler migration warnings. Back up data, attachments, the key database, the master key and configuration together; test recovery. See [encryption](docs/end-to-end-encryption.md).

For navigation checks, install Chromium and run `node scripts/motion.browser.integration.mjs` after building.

Never publish secrets, real configuration, backups or user data. A server operator can decrypt stored content. Review security and operations before a public deployment. Third-party dependencies and assets have their own licenses.
