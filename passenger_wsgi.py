"""Phusion Passenger / cPanel Python App entrypoint for Shades CRM."""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SERVER_DIR = os.path.join(ROOT, 'server')
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

# Default to HTTPS-secure cookies and reverse-proxy headers on hosted cPanel environments
# unless explicitly overridden by environment variables.
os.environ.setdefault('CRM_SECURE', '1')
os.environ.setdefault('CRM_TRUST_PROXY', '1')

from wsgi import application  # noqa: E402,F401
