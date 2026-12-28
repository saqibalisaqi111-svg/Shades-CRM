#!/usr/bin/env python3
"""Command line housekeeping for Shades CRM.

    python3 server/manage.py users                         list sign-ins
    python3 server/manage.py passwd USERNAME               reset a password (use if locked out)
    python3 server/manage.py import FILE.json [--replace]  load a backup; --replace removes current records first
    python3 server/manage.py export FILE.json              write all records in the app's backup format
    python3 server/manage.py backup FILE.sqlite            copy the whole database, users included
    python3 server/manage.py fullbackup FILE.zip           database AND uploaded drawings in one file
    python3 server/manage.py restore FILE.zip              put a full backup back (STOP THE SERVER FIRST)
"""
import getpass, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from store import Store, restore_backup

DB = os.environ.get('CRM_DB') or os.path.join(os.path.dirname(HERE), 'var', 'crm.sqlite')


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    command, args = argv[0], argv[1:]
    if command == 'restore' and len(args) == 1:  # before the database is opened
        print(f'Restored the database and {restore_backup(args[0], DB)} drawing files. Start the server now.')
        return 0
    store = Store(DB)
    if command == 'users':
        for u in store.users():
            print(f"{u['username']:<24}{u['name']:<28}{store.role_of(u) or 'no access':<12}{'' if u['active'] else 'DISABLED'}")
    elif command == 'passwd' and len(args) == 1:
        user = store.user(username=args[0])
        if not user:
            print('No such user')
            return 1
        store.set_password(user['id'], getpass.getpass('New password: '))
        print('Password changed')
    elif command == 'import' and args:
        with open(args[0], encoding='utf-8') as fh:
            data = json.load(fh)
        if '--replace' in args:
            target = store.filename + '.before-import'
            store.backup_file(target)
            print(f'Current database copied to {target}')
        print(f"Imported {store.import_backup(data, replace='--replace' in args)} records")
    elif command == 'export' and len(args) == 1:
        with open(args[0], 'w', encoding='utf-8') as fh:
            json.dump(store.export_backup(), fh, indent=1, ensure_ascii=False)
        print('Written', args[0])
    elif command == 'backup' and len(args) == 1:
        store.backup_file(args[0])
        print('Written', args[0])
    elif command == 'fullbackup' and len(args) == 1:
        print(f'Written {args[0]} with {store.full_backup(args[0])} drawing files')
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
