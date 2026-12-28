#!/usr/bin/env python3
"""Shades Oman CRM server. Python 3.9+ standard library only."""
import base64, binascii, gzip, hashlib, hmac, html, json, os, re, secrets, socket, sys, threading, time
from datetime import date
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from env import load_env
load_env(ROOT)
import rules
from store import ID_RE, SESSION_SECONDS, Store, check_password, hash_password, now_iso, split_path

APP_HTML = os.path.join(ROOT, 'app', 'index.html')
WEB = os.path.join(HERE, 'web')
SEED = os.path.join(ROOT, 'data', 'shades-oman-data.json')
MAX_BODY, MAX_UPLOAD_BYTES, MAX_UPLOAD_BODY = 5 * 1024 * 1024, 5 * 1024 * 1024, 8 * 1024 * 1024
SECURE = os.environ.get('CRM_SECURE') == '1'
TRUST_PROXY = os.environ.get('CRM_TRUST_PROXY') == '1'
STATIC = {'/hosted.js': 'hosted.js', '/vendor/xlsx.full.min.js': 'vendor/xlsx.full.min.js',
          '/vendor/jspdf.umd.min.js': 'vendor/jspdf.umd.min.js',
          '/vendor/jspdf.plugin.autotable.min.js': 'vendor/jspdf.plugin.autotable.min.js'}
CSP_BASE = ("default-src 'self'; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' "
            "https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; "
            "connect-src 'self'; frame-ancestors {frame}; base-uri 'none'; form-action 'self'")
CSP, CSP_FRAME_SELF = CSP_BASE.format(frame="'none'"), CSP_BASE.format(frame="'self'")
HIDDEN_FOR_SALES = {'costs', 'payments', 'requests', 'suppliers', 'cashbooks', 'cash', 'log', 'variances'}
SALES_HIDDEN_FIELDS = {'jobs': ('tallyCogs', 'costRevs'), 'materials': ('rate',), 'meta': ('openingCash',)}
ALLOWED_EXTS = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
                '.gif': 'image/gif', '.pdf': 'application/pdf', '.dwg': 'application/octet-stream', '.dxf': 'application/dxf'}
INLINE_EXTS = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf'}
FAILS = {}
DUMMY_HASH = hash_password('not-a-real-password')
store, setup_code = None, None
_init_lock = threading.Lock()
_file_cache = {}


def init_app():
    global store, setup_code
    with _init_lock:
        if store is not None:
            return store
        store = Store(os.environ.get('CRM_DB') or os.path.join(ROOT, 'var', 'crm.sqlite'))
        if store.user_count() == 0:
            setup_code = os.environ.get('CRM_SETUP_CODE') or secrets.token_hex(4).upper()
        threading.Thread(target=daily_backups, daemon=True).start()
        return store


def cached_file(path, transform=None):
    st = os.stat(path)
    sig = (st.st_mtime_ns, st.st_size)
    hit = _file_cache.get(path)
    if hit and hit[0] == sig:
        return hit[1]
    with open(path, 'rb') as fh:
        raw = fh.read()
    val = transform(raw) if transform else raw
    gz = gzip.compress(val, compresslevel=6) if len(val) > 1024 else None
    entry = (val, gz)
    _file_cache[path] = (sig, entry)
    return entry


class Refused(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code, self.status = code, status


def apply_write(user, role, op, target, data):
    """One checked write. The caller holds store.transaction()."""
    coll, doc_id = split_path(target)
    if op not in ('set', 'update', 'delete') or (op != 'delete' and not isinstance(data, dict)):
        raise ValueError('Bad write')
    old = store.peek(target)
    if data is not None and role != 'admin':
        if any(data.get(field) and data.get(field) != (old or {}).get(field) for field in rules.ACTOR_FIELDS):
            data = dict(data)
            for field in rules.ACTOR_FIELDS:
                if data.get(field) and data.get(field) != (old or {}).get(field):
                    data[field] = user['id']
    if op == 'delete':
        if old is None:
            return
        new = None
    elif op == 'update':
        if old is None:
            raise Refused('not_found', 'Record not found', 404)
        new = merge(old, data)
    else:
        new = data
    # Hard duplicate Sales / Job number block (case-insensitive for all roles; exact-ID set blocked for all roles — edits use update)
    if coll == 'jobs' and op == 'set' and new is not None and doc_id != 'GEN':
        if old is not None:
            raise Refused('conflict', f'Sales / Job number {doc_id} already exists. Duplicate sales numbers are not allowed.', 409)
        if store.job_exists_ci(doc_id) or (new.get('job') and store.job_exists_ci(str(new['job']))):
            raise Refused('conflict', f'Sales / Job number {doc_id} already exists. Duplicate sales numbers are not allowed.', 409)
    if coll in ('log', 'payments') and old is None and new is not None and role != 'admin':
        new = {**new, 'byId': user['id'], 'at': now_iso()}
    if coll == 'jobs' and op == 'delete' and not user.get('is_admin'):
        raise Refused('invalid_argument', 'Only Admin (owner) can delete a sale', 403)
    reason = rules.check(store, user['id'], role, coll, doc_id, old, new)
    if reason:
        raise Refused('invalid_argument', reason, 403)
    store.write(user['id'], op, target, new)


def check_expected(item):
    if 'expect' not in item:
        return
    want, old = item['expect'], store.peek(item['path'])
    ok = old is None if want is None else old is not None and all(old.get(k) == v for k, v in want.items())
    if not ok:
        raise Refused('conflict', 'Already saved, or someone else changed it. Nothing new was saved: check the figures.', 409)


def reject_constant(name):
    raise ValueError(f'{name} is not a valid value')


def sales_restricted(role):
    return role != 'admin' and not rules.has_opt(store, role, 'seeCost')


def safe_segment(value):
    return re.sub(r'[^A-Za-z0-9_.\-]', '_', str(value or '')).strip('.') or 'file'


def visible_doc(role, user_id, path, doc, restricted=False):
    if role is None:
        return (path in (f'roles/{user_id}', f'members/{user_id}', 'meta/settings')), doc
    coll, _ = path.split('/', 1)
    if restricted:
        if coll == 'suppliers':
            return True, ({'name': doc.get('name')} if isinstance(doc, dict) else doc)
        if coll in HIDDEN_FOR_SALES:
            return False, None
        hidden = SALES_HIDDEN_FIELDS.get(coll, ())
        if isinstance(doc, dict) and any(k in doc for k in hidden):
            return True, {k: v for k, v in doc.items() if k not in hidden}
    return True, doc


LOGO_SVG = '''<svg width="36" height="36" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="flex-shrink:0">
<rect width="40" height="40" rx="10" fill="url(#sg)"/>
<path d="M7 26C10.5 14 29.5 14 33 26" stroke="#f0b44c" stroke-width="2.6" stroke-linecap="round"/>
<path d="M10 26C13 18 27 18 30 26Z" fill="#ffffff" fill-opacity="0.92"/>
<path d="M20 9V13M11.5 12L14 14.5M28.5 12L26 14.5" stroke="#f0b44c" stroke-width="2" stroke-linecap="round"/>
<path d="M9 28H31" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round"/>
<defs><linearGradient id="sg" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse"><stop stop-color="#0b1f3a"/><stop offset="1" stop-color="#1d5bbf"/></linearGradient></defs></svg>'''

PAGE = '''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shades Oman CRM</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='10' fill='%230b1f3a'/%3E%3Cpath d='M8 26C11 14 29 14 32 26' stroke='%23f0b44c' stroke-width='3' fill='none'/%3E%3C/svg%3E"><style>
:root{{color-scheme:light dark;--bg:light-dark(#f3f6fb,#0b111b);--card:light-dark(#fff,#121c2b);--ink:light-dark(#102038,#e6edf7);--line:light-dark(#d8e2f0,#24354c);--accent:light-dark(#1d5bbf,#60a5fa);--gold:light-dark(#c07a16,#f0b44c)}}
body{{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 Inter,system-ui,sans-serif;padding:32px 14px}}
main{{max-width:{width}px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-top:4px solid var(--gold);border-radius:14px;padding:24px;box-shadow:0 8px 28px rgb(11 31 58/.09)}}
.hdr{{display:flex;align-items:center;gap:12px;margin-bottom:14px}}
h1{{font-size:19px;margin:0;line-height:1.2}}h1 b{{color:var(--gold)}}.hdr small{{display:block;font-size:11.5px;color:#64748b}}
label{{display:block;font-size:12px;margin:10px 0 3px;font-weight:500}}
input,select,button{{font:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);box-sizing:border-box}}
main>form input:not([type=checkbox]){{width:100%}}button{{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600;cursor:pointer;margin-top:12px}}
table{{width:100%;border-collapse:collapse;font-size:12.5px}}td,th{{border-bottom:1px solid var(--line);padding:7px 5px;text-align:left;vertical-align:top}}
td form{{display:flex;gap:5px;flex-wrap:wrap;margin:0}}td button{{margin:0;padding:3px 9px;font-size:12px}}.msg{{border:1px solid var(--accent);border-radius:8px;padding:8px 11px;background:color-mix(in srgb,var(--accent),transparent 92%)}}a{{color:var(--accent)}}
</style></head><body><main><div class="hdr">{logo}<div><h1>Shades <b>Oman</b> CRM</h1><small>Shading &amp; Architectural Structures</small></div></div>{body}</main></body></html>'''
esc = lambda v: html.escape(str(v), quote=True)


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = 'ShadesOmanCRM', '', 30

    def log_message(self, fmt, *args):
        if not self.path.startswith('/api/sync'):
            sys.stderr.write('%s %s\n' % (self.address_string(), fmt % args))

    def send(self, status, body, ctype='text/html; charset=utf-8', headers=(), frame_self=False, cache_control=None, pre_gz=None):
        data = body if isinstance(body, bytes) else body.encode()
        extra = list(headers)
        if len(data) > 1024 and 'gzip' in self.headers.get('Accept-Encoding', '').lower():
            data = pre_gz if pre_gz is not None else gzip.compress(data, compresslevel=5)
            extra.extend((('Content-Encoding', 'gzip'), ('Vary', 'Accept-Encoding')))
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'SAMEORIGIN' if frame_self else 'DENY')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', CSP_FRAME_SELF if frame_self else CSP)
        if self.is_https():
            self.send_header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
        if cache_control:
            self.send_header('Cache-Control', cache_control)
        elif not ctype.startswith('application/javascript'):
            self.send_header('Cache-Control', 'no-store')
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def json(self, obj, status=200, headers=()):
        self.send(status, json.dumps(obj, ensure_ascii=False, separators=(',', ':')),
                  'application/json; charset=utf-8', headers=headers)

    def err(self, code, message, status=400):
        self.json({'code': code, 'message': message}, status)

    def redirect(self, where, headers=()):
        self.send(303, '', headers=(('Location', where),) + tuple(headers))

    def page(self, body, status=200, width=400):
        self.send(status, PAGE.format(body=body, width=width, logo=LOGO_SVG))

    def token(self):
        jar = cookies.SimpleCookie()
        try:
            jar.load(self.headers.get('Cookie', ''))
        except cookies.CookieError:
            return None
        return jar['crm'].value if 'crm' in jar else None

    def user(self):
        return store.session_user(self.token())

    def is_https(self):
        return SECURE or (TRUST_PROXY and self.headers.get('X-Forwarded-Proto', '').lower() == 'https')

    def cookie(self, value, age):
        return ('Set-Cookie', f'crm={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}' + ('; Secure' if self.is_https() else ''))

    def csrf(self):
        return hashlib.sha256(('csrf:' + (self.token() or '')).encode()).hexdigest()

    def body(self, limit=MAX_BODY):
        length = int(self.headers.get('Content-Length') or 0)
        if length < 0 or length > limit:
            raise ValueError('Request too large')
        return self.rfile.read(length).decode('utf-8')

    def same_origin(self):
        origin = self.headers.get('Origin')
        return not origin or urlsplit(origin).netloc == self.headers.get('Host')

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        store.refresh()
        url = urlsplit(self.path)
        path, query = url.path, parse_qs(url.query)
        if path == '/health':
            return self.send(200, 'ok', 'text/plain')
        if path in STATIC:
            cc = 'public, max-age=86400' if path.startswith('/vendor/') else None
            raw, gz = cached_file(os.path.join(WEB, STATIC[path]))
            return self.send(200, raw, 'application/javascript; charset=utf-8', cache_control=cc, pre_gz=gz)
        if store.user_count() == 0:
            return self.setup_page() if path == '/setup' else self.redirect('/setup')
        if path == '/login':
            return self.login_page()
        user = self.user()
        if path.startswith('/api/'):
            return self.api_get(user, path, query) if user else self.err('signed_out', 'Sign in again', 401)
        if not user:
            return self.redirect('/login')
        if path == '/':
            app, gz = cached_file(APP_HTML, lambda b: b.replace(b'<head>', b'<head>\n<script src="/hosted.js"></script>', 1))
            tok = self.token()
            hdrs = (self.cookie(tok, SESSION_SECONDS),) if store.should_refresh_cookie(tok) else ()
            return self.send(200, app, headers=hdrs, pre_gz=gz)
        if path == '/account':
            return self.account_page()
        if path == '/users' and store.role_of(user) == 'admin':
            return self.users_page()
        return self.page('<p>Page not found. <a href="/">Open the CRM</a></p>', 404)

    def api_get(self, user, path, query):
        role = store.role_of(user)
        if path == '/api/me':
            return self.json({'id': user['id'], 'name': user['name'], 'isOwner': bool(user['is_admin']), 'role': role})
        if path == '/api/file':
            return self.serve_file(role, query)
        if path == '/api/sync':
            try:
                since = max(int((query.get('since') or ['0'])[0]), 0)
            except ValueError:
                since = 0
            with store.lock:
                rev = store.rev()
                if since > 0 and since >= rev:
                    docs = []
                else:
                    raw_docs = store.changes(since)
                    restricted = sales_restricted(role)
                    docs = []
                    for d in raw_docs:
                        ok, proj = visible_doc(role, user['id'], d['p'], d['d'], restricted)
                        if ok:
                            docs.append({'p': d['p'], 'd': proj} if proj is not d['d'] else d)
            tok = self.token()
            hdrs = (self.cookie(tok, SESSION_SECONDS),) if store.should_refresh_cookie(tok) else ()
            return self.json({'rev': rev, 'role': role, 'docs': docs}, headers=hdrs)
        if path == '/api/doc':
            target = (query.get('path') or [''])[0]
            try:
                split_path(target)
            except ValueError as err:
                return self.err('invalid_argument', str(err), 400)
            with store.lock:
                raw = store.peek(target)
                ok, doc = visible_doc(role, user['id'], target, raw, sales_restricted(role))
            return self.json({'exists': ok and doc is not None, 'data': doc if ok else None})
        if path == '/api/profiles':
            out = {}
            for uid in (query.get('ids') or [''])[0].split(',')[:200]:
                found = store.user(user_id=uid) if uid else None
                if found:
                    out[uid] = {'id': uid, 'name': found['name']}
            return self.json(out)
        return self.err('not_found', 'Unknown request', 404)

    def serve_file(self, role, query):
        if role is None:
            return self.err('invalid_argument', 'You have no role yet', 403)
        job, fid = (query.get('job') or [''])[0], (query.get('id') or [''])[0]
        if not ID_RE.match(job) or job in ('.', '..') or not ID_RE.match(fid) or fid in ('.', '..'):
            return self.err('invalid_argument', 'Invalid file address', 400)
        doc = store.peek(f'jobs/{job}')
        entry = next((d for d in ((doc or {}).get('drawings') or ()) if isinstance(d, dict) and d.get('id') == fid), None)
        if not doc or not entry:
            return self.err('not_found', 'Drawing not found', 404)
        root_dir = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(store.filename)), 'uploads'))
        job_dir = os.path.abspath(os.path.join(root_dir, safe_segment(job)))
        if not job_dir.startswith(root_dir + os.sep) or not os.path.isdir(job_dir):
            return self.err('not_found', 'File not found', 404)
        prefix = f'{fid}_'
        match = next((f for f in sorted(os.listdir(job_dir)) if f.startswith(prefix)), None)
        disk_path = os.path.abspath(os.path.join(job_dir, match)) if match else ''
        if not match or not disk_path.startswith(job_dir + os.sep) or not os.path.isfile(disk_path):
            return self.err('not_found', 'File not found', 404)
        ext = os.path.splitext(match)[1].lower()
        disp = 'inline' if ext in INLINE_EXTS else 'attachment'
        disp_name = safe_segment(entry.get('name') or match[len(prefix):])
        with open(disk_path, 'rb') as fh:
            data = fh.read()
        return self.send(200, data, ALLOWED_EXTS.get(ext, 'application/octet-stream'),
                         headers=(('Content-Disposition', f'{disp}; filename="{disp_name}"'),), frame_self=True)

    def do_POST(self):
        store.refresh()
        path = urlsplit(self.path).path
        try:
            raw = self.body(MAX_UPLOAD_BODY if path == '/api/upload' else MAX_BODY)
        except (ValueError, UnicodeDecodeError):
            return self.send(413, 'Request too large', 'text/plain')
        if not self.same_origin():
            return self.send(403, 'Refused', 'text/plain')
        if path.startswith('/api/'):
            user = self.user()
            if not user:
                return self.err('signed_out', 'Sign in again', 401)
            if self.headers.get('X-CRM') != '1':
                return self.err('invalid_argument', 'Refused', 403)
            try:
                return self.api_post(user, path, json.loads(raw, parse_constant=reject_constant))
            except (ValueError, KeyError, TypeError, AttributeError) as err:
                return self.err('invalid_argument', str(err)[:200] or 'Bad request', 400)
        form = {k: v[0] for k, v in parse_qs(raw, keep_blank_values=True).items()}
        if path == '/setup' and store.user_count() == 0:
            return self.do_setup(form)
        if path == '/login':
            return self.do_login(form)
        user = self.user()
        if not user or not hmac.compare_digest(form.get('csrf', ''), self.csrf()):
            return self.redirect('/login')
        if path == '/logout':
            store.end_session(self.token())
            return self.redirect('/login', (self.cookie('', 0),))
        if path == '/account':
            return self.do_account(user, form)
        if path == '/users' and store.role_of(user) == 'admin':
            return self.do_users(user, form)
        return self.send(404, 'Not found', 'text/plain')

    def api_post(self, user, path, body):
        role = store.role_of(user)
        if path == '/api/upload':
            return self.handle_upload(user, role, body)
        if path == '/api/acquire':
            coll = split_path(body['path'])[0]
            can_lock = role == 'admin' or (
                coll == 'jobs' and rules.has_opt(store, role, 'sale')
            ) or (
                coll == 'requests' and (rules.has_opt(store, role, 'request') or rules.has_opt(store, role, 'pay'))
            ) or (
                coll == 'stages' and rules.has_opt(store, role, 'receipt')
            )
            if not can_lock:
                return self.err('invalid_argument', 'Not allowed', 403)
            return self.json({'acquired': store.acquire(body['path'], str(body.get('holder')), int(body.get('ttlMs') or 5000))})
        if path == '/api/write':
            writes = [{'op': body['op'], 'path': body['path'], 'data': body.get('data')}]
        elif path == '/api/batch':
            writes = body['writes']
            if not isinstance(writes, list) or not 0 < len(writes) <= 25:
                raise ValueError('Bad batch')
        else:
            return self.err('not_found', 'Unknown request', 404)
        try:
            with store.transaction():
                for item in writes:
                    split_path(item['path'])
                    check_expected(item)
                    apply_write(user, role, item['op'], item['path'], item.get('data'))
        except Refused as no:
            return self.err(no.code, str(no), no.status)
        return self.json({'ok': True})

    def handle_upload(self, user, role, body):
        if role != 'admin' and not (rules.has_opt(store, role, 'sale') or rules.has_opt(store, role, 'cost') or rules.has_opt(store, role, 'stage')):
            return self.err('invalid_argument', 'Not allowed', 403)
        job, kind = str(body.get('job') or '').strip(), body.get('kind')
        filename, data_b64 = str(body.get('filename') or '').strip(), body.get('dataBase64')
        if not ID_RE.match(job) or job in ('.', '..'):
            raise ValueError('Invalid job id')
        if store.peek(f'jobs/{job}') is None:
            return self.err('not_found', 'Unknown job', 404)
        if kind not in ('technical', 'site'):
            raise ValueError('Invalid drawing kind')
        base = os.path.basename(filename.replace('\\', '/'))
        ext = os.path.splitext(base)[1].lower()
        if not base or ext not in ALLOWED_EXTS:
            raise ValueError('Unsupported drawing file type')
        if not isinstance(data_b64, str) or not data_b64:
            raise ValueError('Missing file data')
        if data_b64.startswith('data:') and ';base64,' in data_b64:
            data_b64 = data_b64.split(';base64,', 1)[1]
        try:
            raw_bytes = base64.b64decode(data_b64, validate=True)
        except (binascii.Error, ValueError):
            raise ValueError('Invalid base64 file data')
        if not raw_bytes or len(raw_bytes) > MAX_UPLOAD_BYTES:
            raise ValueError('File size must be between 1 byte and 5 MB')
        file_id = 'D-' + secrets.token_hex(8)
        root_dir = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(store.filename)), 'uploads'))
        job_dir = os.path.abspath(os.path.join(root_dir, safe_segment(job)))
        disk_path = os.path.abspath(os.path.join(job_dir, f'{file_id}_{safe_segment(base)}'))
        if not job_dir.startswith(root_dir + os.sep) or not disk_path.startswith(job_dir + os.sep):
            raise ValueError('Invalid upload path')
        os.makedirs(job_dir, exist_ok=True)
        with open(disk_path, 'wb') as fh:
            fh.write(raw_bytes)
        return self.json({'ok': True, 'file': {
            'id': file_id, 'kind': kind, 'name': base, 'mime': ALLOWED_EXTS[ext],
            'size': len(raw_bytes), 'at': now_iso(), 'byId': user['id'],
        }})

    def setup_page(self, message=''):
        seed = ('<label><input type="checkbox" name="seed" value="1" checked> Load the Shades Oman starter data</label>'
                if os.path.exists(SEED) else '')
        note = f'<p class="msg">{esc(message)}</p>' if message else ''
        self.page(f'''{note}<p>First run: create the administrator account.</p><form method="post" action="/setup">
<label>Setup code (shown in the server window)</label><input name="code" required autocomplete="off">
<label>Your name</label><input name="name" required>
<label>User name</label><input name="username" required autocomplete="username">
<label>Password (8 characters or more)</label><input name="password" type="password" required minlength="8" autocomplete="new-password">
{seed}<button>Create and sign in</button></form>''')

    def do_setup(self, form):
        if not hmac.compare_digest(form.get('code', '').strip().upper().encode(), (setup_code or '').encode()):
            time.sleep(1)
            return self.setup_page('The setup code is not correct.')
        data, owner = None, None
        if form.get('seed') and os.path.exists(SEED):
            with open(SEED, encoding='utf-8') as fh:
                data = json.load(fh)
            owner = original_owner(data)
        with store.lock:
            if store.user_count():
                return self.redirect('/login')
            try:
                uid = store.add_user(form.get('username', ''), form.get('name', ''), form.get('password', ''), True, owner)
            except ValueError as err:
                return self.setup_page(str(err))
            if data:
                store.import_backup(data, uid)
        self.redirect('/', (self.cookie(store.new_session(uid), SESSION_SECONDS),))

    def login_page(self, message=''):
        note = f'<p class="msg">{esc(message)}</p>' if message else ''
        self.page(f'''{note}<form method="post" action="/login"><label>User name</label><input name="username" required autocomplete="username" autofocus>
<label>Password</label><input name="password" type="password" required autocomplete="current-password"><button>Sign in</button></form>''')

    def do_login(self, form):
        name = form.get('username', '').strip().lower()
        forwarded = self.headers.get('X-Forwarded-For', '') if TRUST_PROXY else ''
        key = (name, forwarded.split(',')[-1].strip() or self.client_address[0])
        count, until = FAILS.get(key, (0, 0))
        if count >= 5 and time.time() < until:
            return self.login_page('Too many attempts. Wait 5 minutes.')
        user = store.user(username=name)
        ok = check_password(form.get('password', ''), user['pw'] if user else DUMMY_HASH)
        if not (ok and user and user['active']):
            if len(FAILS) > 10000:
                FAILS.clear()
            FAILS[key] = (count + 1 if time.time() < until else 1, time.time() + 300)
            return self.login_page('User name or password is not correct.')
        FAILS.pop(key, None)
        self.redirect('/', (self.cookie(store.new_session(user['id']), SESSION_SECONDS),))

    def account_page(self, message=''):
        note = f'<p class="msg">{esc(message)}</p>' if message else ''
        self.page(f'''{note}<p>Change your password. You will sign in again.</p><form method="post" action="/account">
<input type="hidden" name="csrf" value="{self.csrf()}"><label>Current password</label><input name="current" type="password" required>
<label>New password</label><input name="password" type="password" required minlength="8" autocomplete="new-password"><button>Change password</button></form>
<p><a href="/">Back to the CRM</a></p>''')

    def do_account(self, user, form):
        if not check_password(form.get('current', ''), user['pw']):
            return self.account_page('Current password is not correct.')
        try:
            store.set_password(user['id'], form.get('password', ''))
        except ValueError as err:
            return self.account_page(str(err))
        self.redirect('/login', (self.cookie('', 0),))

    def users_page(self, message=''):
        names = {'': 'No access', 'sales': 'Sales', 'impl': 'Implementation', 'accounts': 'Accounts', 'admin': 'Admin'}
        token = self.csrf()
        rows = ''
        for u in store.users():
            role = store.role_of(u) or ''
            hidden = f'<input type="hidden" name="csrf" value="{token}"><input type="hidden" name="id" value="{esc(u["id"])}">'
            if u['is_admin']:
                role_cell = 'Owner (Admin)'
            else:
                opts = ''.join(f'<option value="{k}"{" selected" if k == role else ""}>{v}</option>' for k, v in names.items())
                role_cell = f'<form method="post">{hidden}<select name="role">{opts}</select><button name="do" value="role">Save</button></form>'
            actions = f'<form method="post">{hidden}<input name="password" type="password" placeholder="New password" minlength="8"><button name="do" value="reset">Reset</button>'
            if not u['is_admin']:
                actions += f'<button name="do" value="{"disable" if u["active"] else "enable"}">{"Disable" if u["active"] else "Enable"}</button>'
            rows += f'<tr><td><b>{esc(u["name"])}</b><br>{esc(u["username"])}{"" if u["active"] else " (disabled)"}</td><td>{role_cell}</td><td>{actions}</form></td></tr>'
        note = f'<p class="msg">{esc(message)}</p>' if message else ''
        role_opts = ''.join(f'<option value="{k}">{v}</option>' for k, v in names.items() if k)
        self.page(f'''{note}<p><a href="/">Back to the CRM</a></p><table><tr><th>User</th><th>Role</th><th>Password and access</th></tr>{rows}</table>
<h1 style="margin-top:22px">Add a user</h1><form method="post" action="/users"><input type="hidden" name="csrf" value="{token}">
<label>Name</label><input name="name" required><label>User name</label><input name="username" required autocomplete="off">
<label>Temporary password</label><input name="password" type="password" required minlength="8" autocomplete="new-password">
<label>Role</label><select name="role">{role_opts}</select>
<button name="do" value="add">Add user</button></form>''', width=760)

    def do_users(self, admin, form):
        action, uid, role = form.get('do'), form.get('id'), form.get('role', '')
        try:
            if action == 'add':
                uid = store.add_user(form.get('username', ''), form.get('name', ''), form.get('password', ''))
            target = store.user(user_id=uid)
            if not target:
                raise ValueError('Unknown user')
            if target['is_admin'] and not admin['is_admin']:
                raise ValueError('Only the owner can change the owner account')
            if action in ('add', 'role') and not target['is_admin']:
                if role not in ('', 'sales', 'impl', 'accounts', 'admin'):
                    raise ValueError('Unknown role')
                with store.lock:
                    store.write(admin['id'], 'set' if role else 'delete', 'roles/' + uid,
                                {'role': role, 'byId': admin['id'], 'at': now_iso()} if role else None)
            elif action == 'reset':
                store.set_password(uid, form.get('password', ''))
                if uid == admin['id']:
                    return self.redirect('/login', (self.cookie('', 0),))
            elif action in ('disable', 'enable') and not target['is_admin']:
                store.set_active(uid, action == 'enable')
        except ValueError as err:
            return self.users_page(str(err))
        self.users_page('Saved.')


def merge(old, patch):
    return {**old, **{k: merge(old[k], v) if isinstance(v, dict) and isinstance(old.get(k), dict) else v for k, v in patch.items()}}


def original_owner(data):
    seen = {}
    for docs in data.get('collections', {}).values():
        for doc in docs.values():
            if isinstance(doc, dict) and doc.get('byId'):
                seen[doc['byId']] = seen.get(doc['byId'], 0) + 1
    return max(seen, key=seen.get) if seen else None


def daily_backups():
    folder = os.path.join(os.path.dirname(os.path.abspath(store.filename)), 'backups')
    while True:
        try:
            if store.user_count():
                store.backup_file(os.path.join(folder, f'crm-{date.today().isoformat()}.sqlite'))
                store.mirror_uploads(os.path.join(folder, 'uploads'))
                for old in sorted(f for f in os.listdir(folder) if f.startswith('crm-') and f.endswith('.sqlite'))[:-30]:
                    os.remove(os.path.join(folder, old))
        except Exception as err:
            sys.stderr.write(f'Backup failed: {err}\n')
        time.sleep(6 * 3600)


class DualStackHTTPServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


def main():
    init_app()
    host = os.environ.get('CRM_HOST', '127.0.0.1')
    port = int(os.environ.get('CRM_PORT') or os.environ.get('PORT') or '8000')
    server = DualStackHTTPServer(('::', port), Handler) if host in ('0.0.0.0', '::') and socket.has_dualstack_ipv6() else ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    print(f'Shades Oman CRM running on http://{"localhost" if host in ("127.0.0.1", "0.0.0.0") else host}:{port}', flush=True)
    if setup_code:
        print(f'FIRST RUN. Open that address and enter this setup code: {setup_code}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()
