<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Hasa

- Keep secrets, user data, keys, backups, and real configuration outside Git.
- This repository is public. Review every change and scan for secrets before publishing.
- Test with isolated data. Never delete production data or run production migrations without a verified backup and recovery plan.
- Building an image does not deploy it. Review and test changes before any deployment.
