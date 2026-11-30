#!/usr/bin/env python3
"""Create a fresh self-hosted database. Existing databases are never changed."""
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit('Usage: python3 scripts/init-selfhost-db.py /private/data/khutwa.sqlite')
target = Path(sys.argv[1]).expanduser().resolve()
if target.exists():
    raise SystemExit('Database already exists; refusing to overwrite it')
if not target.parent.is_dir():
    raise SystemExit('Create the private data directory first')
source = Path(__file__).resolve().parent.parent
fd, temporary = tempfile.mkstemp(prefix='.hasa-init-', dir=target.parent)
os.close(fd)
try:
    with sqlite3.connect(temporary) as db:
        # Apply the shipped migrations only to a new, isolated database.
        for migration in sorted((source / 'drizzle').glob('[0-9][0-9][0-9][0-9]_*.sql')):
            db.executescript(migration.read_text(encoding='utf-8'))
        db.executescript('''
        CREATE TABLE auth_users (user_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
        CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
        CREATE TABLE auth_challenges (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE auth_mail_log (created_at INTEGER NOT NULL);
        CREATE INDEX auth_mail_log_time ON auth_mail_log(created_at);
        ''')
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('Database integrity check failed')
    os.chmod(temporary, 0o600)
    # A hard link provides atomic create-if-absent semantics on the same filesystem.
    os.link(temporary, target)
finally:
    os.unlink(temporary)
print('Created a new database:', target)
