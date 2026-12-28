"""Phusion Passenger / cPanel Python App entrypoint for Shades Oman CRM."""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SERVER_DIR = os.path.join(ROOT, 'server')
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from env import load_env  # noqa: E402
load_env(ROOT)

os.environ.setdefault('CRM_SECURE', '1')
os.environ.setdefault('CRM_TRUST_PROXY', '1')

from wsgi import application  # noqa: E402,F401
