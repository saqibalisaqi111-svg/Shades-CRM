#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${DOMAIN:-}"
if [ -z "$DOMAIN" ]; then
  echo "Usage: DOMAIN=crm.yourcompany.com ./deploy-hostinger.sh"
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR/deploy"
export DOMAIN

echo "Building Shades-CRM..."
docker compose build shades-crm

# Does the server already have a database? If it does, it is never overwritten.
HAVE="$(docker compose run --rm --no-deps -T shades-crm sh -c 'if [ -f /var/lib/crm/crm.sqlite ]; then echo yes; else echo no; fi' | tr -d '\r' | tail -n 1)"

case "$HAVE" in
  yes)
    BACKUP="/var/lib/crm/backups/pre-deploy-$(date +%Y%m%d-%H%M%S).sqlite"
    echo "Live database found: it will be kept. Saving a copy to $BACKUP first."
    docker compose run --rm --no-deps -T shades-crm python3 server/manage.py backup "$BACKUP"
    ;;
  no)
    if [ -f "$ROOT_DIR/var/crm.sqlite" ]; then
      if [ -s "$ROOT_DIR/var/crm.sqlite-wal" ]; then
        echo "Stop the local CRM first: var/crm.sqlite has unsaved changes in crm.sqlite-wal." >&2
        exit 1
      fi
      echo "The server has no database yet: copying var/crm.sqlite to it (first install only)."
      docker compose create shades-crm
      docker compose cp "$ROOT_DIR/var/crm.sqlite" shades-crm:/var/lib/crm/crm.sqlite
      docker compose run --rm --no-deps -T --user root shades-crm chown crm /var/lib/crm/crm.sqlite
    fi
    ;;
  *)
    echo "Could not check for an existing database. Stopping: nothing was changed." >&2
    exit 1
    ;;
esac

echo "Starting Shades-CRM with Caddy HTTPS for $DOMAIN..."
docker compose up -d

if [ "$HAVE" = no ] && [ ! -f "$ROOT_DIR/var/crm.sqlite" ]; then
  echo "First-run setup code:"
  sleep 2
  docker compose logs shades-crm | tail -n 20 || true
fi

echo "Done! Check status with: cd $ROOT_DIR/deploy && docker compose ps"
echo "Open: https://$DOMAIN"
