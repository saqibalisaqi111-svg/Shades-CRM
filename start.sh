#!/bin/sh
# Mac / Linux: run Shades CRM on this computer, then open http://localhost:8000
cd "$(dirname "$0")" && exec python3 server/server.py
