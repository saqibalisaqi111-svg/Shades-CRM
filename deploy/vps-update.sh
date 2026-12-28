#!/usr/bin/env bash
# Update Shades CRM on a Linux server that runs it as the systemd service "shades-crm".
# Run as root from the unpacked update folder:   bash update.sh
# It backs up the code and data first, and puts the old code back if the new one does not start.
#
#   bash update.sh --erase-data    update, then PERMANENTLY DELETE all records, logins and drawings.
#                                  No data backup is made. Asks you to type ERASE first.
set -euo pipefail

SERVICE=shades-crm
APP="${APP:-/opt/Shades-CRM}"
SRC="$(cd "$(dirname "$0")" && pwd)"
KEEP="${KEEP_ROOT:-/root}/shades-crm-backup-$(date +%Y%m%d-%H%M%S)"

stop() { echo "STOPPED: $1 Nothing was changed." >&2; exit 1; }

ERASE=0
case "${1:-}" in
  '') ;;
  --erase-data) ERASE=1 ;;
  *) stop "unknown option $1." ;;
esac

[ -f "$APP/server/server.py" ] || stop "no CRM found in $APP."
[ -f "$SRC/server/server.py" ] && [ -f "$SRC/app/index.html" ] || stop "the update files are missing next to this script."

PID="$(systemctl show -p MainPID --value "$SERVICE")"
setting() { { tr '\0' '\n' < "/proc/$PID/environ" 2>/dev/null || true; } | sed -n "s/^$1=//p"; }
DB="${DB:-$(setting CRM_DB)}"
DB="${DB:-$APP/var/crm.sqlite}"
PORT="${PORT:-$(setting CRM_PORT)}"
PORT="${PORT:-8000}"
[ -f "$DB" ] || stop "database not found at $DB (is the service running?)."

python3 - "$SRC/server" <<'CHECK' || stop "the new code does not load with this server's Python."
import pathlib, sys
for f in pathlib.Path(sys.argv[1]).glob('*.py'):
    compile(f.read_bytes(), str(f), 'exec')
CHECK

OWNER="$(stat -c '%U:%G' "$APP/server/server.py")"
echo "App: $APP   Database: $DB   Port: $PORT"

if [ "$ERASE" = 1 ]; then
  echo
  echo "WARNING: every job, payment, user login and drawing on this server will be deleted."
  echo "No copy is made. This cannot be undone."
  read -r -p "Type ERASE to continue: " ANSWER || ANSWER=''
  [ "$ANSWER" = ERASE ] || stop "not confirmed."
fi

echo "1/4 Stopping the CRM..."
systemctl stop "$SERVICE"
trap 'echo "Something failed: starting the CRM again." >&2; systemctl start "$SERVICE" || true' ERR

echo "2/4 Saving a copy of the old version to $KEEP ..."
mkdir -p "$KEEP/code"
chmod 700 "$KEEP"
cp -a "$APP/." "$KEEP/code/"
if [ "$ERASE" = 1 ]; then
  rm -rf "$KEEP/code/var"  # no data copy was asked for
else
  mkdir -p "$KEEP/data"
  cp -a "$(dirname "$DB")/." "$KEEP/data/"
fi

install_from() {
  cp -r "$1/app/." "$APP/app/"
  cp -r "$1/server/." "$APP/server/"
  chown -R "$OWNER" "$APP/app" "$APP/server"
}

healthy() {
  for _ in $(seq 1 30); do
    curl -fs -m 2 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

echo "3/4 Installing the new version..."
install_from "$SRC"

echo "4/4 Starting the CRM..."
systemctl start "$SERVICE"
if healthy; then
  if [ "$ERASE" = 1 ]; then  # only now that the new version is known to run
    echo "Erasing the data..."
    systemctl stop "$SERVICE"
    rm -f "$DB" "$DB-wal" "$DB-shm"
    rm -rf "$(dirname "$DB")/uploads"
    systemctl start "$SERVICE"
    healthy || { echo "The CRM did not start. Send me the output of: journalctl -u $SERVICE -n 40" >&2; exit 1; }
    echo
    echo "DONE. The CRM is running the new version with no data."
    echo "Open your site now and create the Admin account. You need the setup code on the next line:"
    journalctl -u "$SERVICE" -n 30 --no-pager | grep -i 'setup code' | tail -n 1 || echo "(not found: run  journalctl -u $SERVICE -n 30)"
  else
    echo
    echo "DONE. The CRM is running the new version."
    echo "Backup of the old version and data: $KEEP"
  fi
else
  echo "The new version did not answer. Putting the old version back..." >&2
  systemctl stop "$SERVICE"
  install_from "$KEEP/code"
  systemctl start "$SERVICE"
  healthy && echo "The OLD version is running again. Send me the output of: journalctl -u $SERVICE -n 40" >&2
  exit 1
fi
