"""WSGI adapter for Shades CRM (Gunicorn, Waitress, cPanel/Phusion Passenger).

Runs the exact same Handler, auth, sessions, CSRF, SQLite store, and rules as server/server.py.
Use a single worker process with threads (e.g. `gunicorn -w 1 --threads 8 server.wsgi:application`)
because SQLite, edit leases, and login lockout state live in one process.
"""
import http.client
import io
import os
import sys
from http import HTTPStatus

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import server as crm_server

crm_server.init_app()
if crm_server.setup_code:
    sys.stderr.write(f'Shades CRM FIRST RUN setup code: {crm_server.setup_code}\n')
    sys.stderr.flush()


class _WSGIHandler(crm_server.Handler):
    def __init__(self, environ):
        self.command = environ.get('REQUEST_METHOD', 'GET').upper()
        path = environ.get('PATH_INFO', '/') or '/'
        qs = environ.get('QUERY_STRING', '')
        self.path = f'{path}?{qs}' if qs else path
        self.request_version = environ.get('SERVER_PROTOCOL', 'HTTP/1.1')
        remote = (environ.get('REMOTE_ADDR') or '127.0.0.1').strip()
        self.client_address = (remote, 0)

        headers = http.client.HTTPMessage()
        if environ.get('CONTENT_TYPE'):
            headers['Content-Type'] = environ['CONTENT_TYPE']
        if environ.get('CONTENT_LENGTH'):
            headers['Content-Length'] = environ['CONTENT_LENGTH']
        for key, value in environ.items():
            if key.startswith('HTTP_') and value is not None:
                name = key[5:].replace('_', '-').title()
                headers[name] = value
        self.headers = headers

        try:
            length = int(environ.get('CONTENT_LENGTH') or 0)
        except ValueError:
            length = 0
        raw_input = environ.get('wsgi.input')
        body = raw_input.read(min(max(length, 0), crm_server.MAX_BODY + 1)) if raw_input and length > 0 else b''
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self._status_code = 200
        self._resp_headers = []

    def send_response(self, code, message=None):
        self._status_code = int(code)

    def send_header(self, keyword, value):
        self._resp_headers.append((str(keyword), str(value)))

    def end_headers(self):
        pass


def application(environ, start_response):
    handler = _WSGIHandler(environ)
    method = handler.command
    if method == 'GET':
        handler.do_GET()
    elif method == 'HEAD':
        handler.do_HEAD()
    elif method == 'POST':
        handler.do_POST()
    else:
        handler.send(405, 'Method not allowed', 'text/plain')

    try:
        phrase = HTTPStatus(handler._status_code).phrase
    except ValueError:
        phrase = ''
    status = f'{handler._status_code} {phrase}'.strip()
    start_response(status, handler._resp_headers)
    return [handler.wfile.getvalue()]
