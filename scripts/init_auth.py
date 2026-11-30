#!/usr/bin/env python3
"""Initialize standalone email authentication and map an existing user."""
import sqlite3
import sys
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit('Usage: python3 scripts/init_auth.py PATH_TO_EXISTING_DATABASE')
path = Path(sys.argv[1]).resolve()
if not path.is_file():
    raise SystemExit('Database does not exist; import it first')
db = sqlite3.connect(path)
db.executescript('''
CREATE TABLE IF NOT EXISTS auth_users (
 user_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
 disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS auth_challenges (
 email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS auth_mail_log (created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS auth_mail_log_time ON auth_mail_log(created_at);
''')
user_id = input('Existing user ID to map: ').strip()
email = input('Authorized email: ').strip().lower()
name = input('Display name: ').strip()
if not user_id or not email or '@' not in email or not name:
    raise SystemExit('Invalid input')
with db:
    db.execute('INSERT INTO auth_users(user_id,email,display_name) VALUES (?,?,?)',(user_id,email,name))
print('Account authorized.')
