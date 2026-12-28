#!/usr/bin/env sh
# Linux / macOS: run then open http://localhost:8000
set -e
cd "$(dirname "$0")"
exec python3 server/server.py
