#!/usr/bin/env python3
"""One-step SQLite database initializer for Shades Oman CRM.

Usage examples:
    python3 database/init_db.py
    python3 database/init_db.py --db /opt/shades-oman-crm/var/crm.sqlite
    python3 database/init_db.py --import backup.json
    python3 database/init_db.py --admin-user admin --admin-name "Owner" --admin-password "StrongPassword123"
"""
import argparse
import getpass
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SERVER_DIR = os.path.join(ROOT, 'server')
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from env import load_env  # noqa: E402
from store import Store  # noqa: E402


def resolve_db_path(cli_path):
    raw = cli_path or os.environ.get('CRM_DB') or os.path.join(ROOT, 'var', 'crm.sqlite')
    return os.path.abspath(raw)


def main(argv=None):
    load_env(ROOT)
    parser = argparse.ArgumentParser(description='Initialize the Shades Oman CRM SQLite database.')
    parser.add_argument('--db', help='Path to SQLite database file (defaults to CRM_DB or var/crm.sqlite).')
    parser.add_argument('--import', dest='import_file', help='Optional exported JSON backup to load.')
    parser.add_argument('--replace', action='store_true', help='Replace existing records when importing a backup.')
    parser.add_argument('--admin-user', help='Optional username for initial Admin (owner) account (only if 0 users exist).')
    parser.add_argument('--admin-name', default='Administrator', help='Display name for the initial Admin account.')
    parser.add_argument('--admin-password', help='Password for initial Admin account (prompted securely if omitted).')
    args = parser.parse_args(argv)

    db_path = resolve_db_path(args.db)
    data_dir = os.path.dirname(db_path)
    uploads_dir = os.path.join(data_dir, 'uploads')
    backups_dir = os.path.join(data_dir, 'backups')
    for folder in (data_dir, uploads_dir, backups_dir):
        os.makedirs(folder, exist_ok=True)

    schema_path = os.path.join(HERE, 'schema.sql')
    with open(schema_path, encoding='utf-8') as fh:
        schema_sql = fh.read()

    conn = sqlite3.connect(db_path)
    try:
        conn.executescript(schema_sql)
        journal_mode = conn.execute('PRAGMA journal_mode').fetchone()[0]
        tables = sorted(r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())
        indexes = sorted(
            r[0] for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
        )
    finally:
        conn.close()

    store = Store(db_path)
    try:
        if args.import_file:
            with open(args.import_file, encoding='utf-8') as fh:
                payload = json.load(fh)
            if args.replace:
                backup_target = db_path + '.before-import'
                store.backup_file(backup_target)
                print(f'Backed up existing database to: {backup_target}')
            count = store.import_backup(payload, replace=args.replace)
            print(f'Imported {count} records from: {args.import_file}')

        if args.admin_user:
            if store.user_count() > 0:
                print('Skipped --admin-user: database already has existing users.')
            else:
                password = args.admin_password
                if not password:
                    password = getpass.getpass(f'Enter password for Admin user "{args.admin_user}" (min 8 chars): ')
                uid = store.add_user(args.admin_user, args.admin_name, password, is_admin=True)
                print(f'Created Admin (owner) account "{args.admin_user}" (id: {uid}).')

        user_total = store.user_count()
        print(f'Database ready: {db_path}')
        print(f'  Journal mode: {journal_mode}')
        print(f'  Tables ({len(tables)}): {", ".join(tables)}')
        print(f'  Indexes ({len(indexes)}): {", ".join(indexes)}')
        print(f'  Uploads dir:  {uploads_dir}')
        print(f'  Backups dir:  {backups_dir}')
        print(f'  Users:        {user_total}')
        if user_total == 0:
            print('')
            print('Next step: Start the server and visit your URL in a browser.')
            print('Enter the one-time Setup Code printed in the server logs (or CRM_SETUP_CODE in .env)')
            print('to create your Admin (owner) account.')
    finally:
        store.db.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
