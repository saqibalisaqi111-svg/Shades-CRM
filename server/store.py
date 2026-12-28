"""SQLite storage with write-through in-memory cache, indexes, sessions, leases, and audit trail."""
from collections import OrderedDict
import contextlib, copy, hashlib, hmac, json, os, re, secrets, shutil, sqlite3, sys, threading, time
from datetime import datetime, timezone

COLLECTIONS = ('jobs', 'stages', 'costs', 'payments', 'suppliers', 'materials', 'requests',
               'log', 'roles', 'members', 'meta', 'cash', 'cashbooks', 'receipts', 'extras', 'variances')
ID_RE = re.compile(r'^[A-Za-z0-9_.~:@+\-]{1,200}$')
SESSION_SECONDS = 90 * 24 * 3600
ITERATIONS = 600_000


def now_iso():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'


def _num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def hash_password(password, salt=None, iterations=ITERATIONS):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), iterations)
    return f'pbkdf2${iterations}${salt}${digest.hex()}'


def check_password(password, stored):
    try:
        _, iterations, salt, _ = stored.split('$')
        return hmac.compare_digest(hash_password(password, salt, int(iterations)), stored)
    except (ValueError, AttributeError):
        return False


def _key(v):
    """A job or cost id usable in an index; anything else in that field is ignored."""
    return v if isinstance(v, (str, int)) and v != '' else None


def _parse(path, raw):
    try:
        doc = json.loads(raw)
    except (TypeError, ValueError):
        doc = None
    if not isinstance(doc, dict):
        sys.stderr.write(f'Skipped unreadable record {path}\n')
        return None
    return doc


def split_path(path):
    parts = str(path).split('/')
    if len(parts) != 2 or parts[0] not in COLLECTIONS or not ID_RE.match(parts[1]):
        raise ValueError('Unknown record address')
    return parts[0], parts[1]


class Store:
    def __init__(self, filename):
        os.makedirs(os.path.dirname(os.path.abspath(filename)), exist_ok=True)
        self.filename = filename
        self.lock = threading.RLock()
        self.db = sqlite3.connect(filename, check_same_thread=False, isolation_level=None)
        self.db.executescript('''
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            PRAGMA temp_store=MEMORY;
            PRAGMA cache_size=-16000;
            PRAGMA busy_timeout=5000;
            CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, coll TEXT, id TEXT, data TEXT, deleted INT, rev INT);
            CREATE INDEX IF NOT EXISTS docs_rev ON docs(rev);
            CREATE INDEX IF NOT EXISTS docs_coll ON docs(coll);
            CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, name TEXT,
                pw TEXT, is_admin INT, active INT, created TEXT);
            CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, expires REAL);
            CREATE TABLE IF NOT EXISTS audit(n INTEGER PRIMARY KEY, at TEXT, user_id TEXT, op TEXT, path TEXT,
                before TEXT, after TEXT);
        ''')
        self.leases = {}
        self._load_cache()

    def _data_version_now(self):
        return self.db.execute('PRAGMA data_version').fetchone()[0]

    def refresh(self):
        with self.lock:
            version = self._data_version_now()
            if version == self._data_version:
                return
            self._data_version = version
            newest = self.db.execute('SELECT MAX(rev) FROM docs').fetchone()[0] or 0
            if newest < self._rev:
                return self._load_cache()
            for path, coll, doc_id, raw, gone, rev in self.db.execute(
                    'SELECT path,coll,id,data,deleted,rev FROM docs WHERE rev>? ORDER BY rev ASC', (self._rev,)).fetchall():
                self._remember(path, coll, doc_id, None if gone else _parse(path, raw), rev)
            self._load_accounts()

    def _remember(self, path, coll, doc_id, doc, rev):
        old = self._docs.get(path)
        self._rev = max(self._rev, rev)
        self._rev_order.pop(path, None)
        self._rev_order[path] = (rev, doc)
        if doc is None:
            self._docs.pop(path, None)
            self._by_coll.get(coll, {}).pop(doc_id, None)
        else:
            self._docs[path] = doc
            if coll in self._by_coll:
                self._by_coll[coll][doc_id] = doc
        self._index_remove(coll, doc_id, old)
        self._index_add(coll, doc_id, doc)

    def _load_accounts(self):
        self._users_by_id, self._users_by_name = {}, {}
        for row in self.db.execute('SELECT id,username,name,pw,is_admin,active FROM users').fetchall():
            u = dict(zip(('id', 'username', 'name', 'pw', 'is_admin', 'active'), row))
            self._users_by_id[u['id']] = u
            self._users_by_name[u['username'].lower()] = u
        now = time.time()
        self._sessions = {tok: (uid, exp) for tok, uid, exp in
                          self.db.execute('SELECT token,user_id,expires FROM sessions WHERE expires>=?', (now,)).fetchall()}
        seen = getattr(self, '_cookie_at', {})
        self._cookie_at = {tok: seen.get(tok, max(0.0, exp - SESSION_SECONDS)) for tok, (_, exp) in self._sessions.items()}

    def _load_cache(self):
        with self.lock:
            self._data_version = self._data_version_now()
            self._docs = {}
            self._by_coll = {c: {} for c in COLLECTIONS}
            self._rev_order = OrderedDict()
            self._rev = 0
            self._by_job = {'costs': {}, 'stages': {}}
            self._paid_by_cost = {}
            self._paid_by_req_cost = {}
            self._reqs_by_cost = {}
            self._jobs_ci = {}
            self._pending_by_job = {}
            self._pending_by_stage = {}
            for path, coll, doc_id, raw, gone, rev in self.db.execute(
                    'SELECT path,coll,id,data,deleted,rev FROM docs ORDER BY rev ASC').fetchall():
                doc = None if gone else _parse(path, raw)
                self._rev_order[path] = (rev, doc)
                if rev > self._rev:
                    self._rev = rev
                if doc is not None:
                    self._docs[path] = doc
                    if coll in self._by_coll:
                        self._by_coll[coll][doc_id] = doc
                    self._index_add(coll, doc_id, doc)
            self._load_accounts()

    def _index_remove(self, coll, doc_id, old):
        if old is None:
            return
        if coll == 'jobs':
            for raw in (doc_id, old.get('job')):
                k = str(raw or '').strip().lower()
                if k and k in self._jobs_ci:
                    s = self._jobs_ci[k]
                    s.discard(doc_id)
                    if not s:
                        del self._jobs_ci[k]
        elif coll in ('costs', 'stages'):
            jid = _key(old.get('job'))
            if jid in self._by_job[coll]:
                self._by_job[coll][jid].pop(doc_id, None)
        elif coll == 'payments':
            amt = _num(old.get('amount'))
            cid = _key(old.get('costId'))
            if cid:
                val = round(self._paid_by_cost.get(cid, 0.0) - amt, 6)
                if abs(val) <= 1e-9:
                    self._paid_by_cost.pop(cid, None)
                else:
                    self._paid_by_cost[cid] = val
                rid = _key(old.get('requestId'))
                if rid:
                    rk = (str(rid), str(cid))
                    rval = round(self._paid_by_req_cost.get(rk, 0.0) - amt, 6)
                    if abs(rval) <= 1e-9:
                        self._paid_by_req_cost.pop(rk, None)
                    else:
                        self._paid_by_req_cost[rk] = rval
        elif coll == 'requests':
            lines = old.get('lines')
            if isinstance(lines, list):
                for line in lines:
                    if isinstance(line, dict) and not line.get('cancelled'):
                        cid = _key(line.get('costId'))
                        if cid and str(cid) in self._reqs_by_cost:
                            m = self._reqs_by_cost[str(cid)]
                            m.pop(doc_id, None)
                            if not m:
                                del self._reqs_by_cost[str(cid)]
        elif coll == 'receipts' and old.get('status') == 'pending':
            jid = _key(old.get('job'))
            if jid and jid in self._pending_by_job:
                m = self._pending_by_job[jid]
                m.pop(doc_id, None)
                if not m:
                    del self._pending_by_job[jid]
            sid = _key(old.get('stageId'))
            if sid and sid in self._pending_by_stage:
                m = self._pending_by_stage[sid]
                m.pop(doc_id, None)
                if not m:
                    del self._pending_by_stage[sid]

    def _index_add(self, coll, doc_id, doc):
        if doc is None:
            return
        if coll == 'jobs':
            for raw in (doc_id, doc.get('job')):
                k = str(raw or '').strip().lower()
                if k:
                    self._jobs_ci.setdefault(k, set()).add(doc_id)
        elif coll in ('costs', 'stages'):
            jid = _key(doc.get('job'))
            if jid:
                self._by_job[coll].setdefault(jid, {})[doc_id] = doc
        elif coll == 'payments':
            amt = _num(doc.get('amount'))
            cid = _key(doc.get('costId'))
            if cid:
                self._paid_by_cost[cid] = round(self._paid_by_cost.get(cid, 0.0) + amt, 6)
                rid = _key(doc.get('requestId'))
                if rid:
                    rk = (str(rid), str(cid))
                    self._paid_by_req_cost[rk] = round(self._paid_by_req_cost.get(rk, 0.0) + amt, 6)
        elif coll == 'requests':
            lines = doc.get('lines')
            if isinstance(lines, list):
                for line in lines:
                    if isinstance(line, dict) and not line.get('cancelled'):
                        cid = _key(line.get('costId'))
                        if cid:
                            self._reqs_by_cost.setdefault(str(cid), {})[doc_id] = doc
        elif coll == 'receipts' and doc.get('status') == 'pending':
            jid = _key(doc.get('job'))
            if jid:
                self._pending_by_job.setdefault(jid, {})[doc_id] = doc
            sid = _key(doc.get('stageId'))
            if sid:
                self._pending_by_stage.setdefault(sid, {})[doc_id] = _num(doc.get('amount'))

    # ---------- documents & indexes ----------
    def peek(self, path):
        """Zero-copy read-only lookup. Callers must NOT mutate the returned dict."""
        with self.lock:
            return self._docs.get(path)

    def get(self, path):
        with self.lock:
            doc = self._docs.get(path)
            return copy.deepcopy(doc) if doc is not None else None

    def collection(self, coll):
        with self.lock:
            return dict(self._by_coll.get(coll, {}))

    def by_job(self, coll, job_id):
        with self.lock:
            return dict(self._by_job.get(coll, {}).get(job_id, {}))

    def paid_on(self, cost_id):
        with self.lock:
            return self._paid_by_cost.get(cost_id, 0.0)

    def paid_on_req_line(self, request_id, cost_id):
        with self.lock:
            return self._paid_by_req_cost.get((str(request_id), str(cost_id)), 0.0)

    def open_requested_on(self, cost_id, exclude_req=None):
        """O(requests referencing cost_id) open requested amount capped by unpaid cost balance."""
        cid = str(cost_id)
        with self.lock:
            cost = self._docs.get(f'costs/{cid}')
            if not cost:
                return 0.0
            unpaid = max(0.0, _num(cost.get('total')) - self._paid_by_cost.get(cid, 0.0) - _num(cost.get('varianceBooked')))
            reqs = self._reqs_by_cost.get(cid)
            if not reqs:
                return 0.0
            total = 0.0
            for req_id, req in reqs.items():
                if exclude_req is not None and req_id == exclude_req:
                    continue
                for line in req.get('lines') or ():
                    if isinstance(line, dict) and not line.get('cancelled') and str(line.get('costId')) == cid:
                        own = max(0.0, _num(line.get('amount')) - self._paid_by_req_cost.get((str(req_id), cid), 0.0))
                        total += min(own, unpaid)
            return round(total, 6)

    def pending_receipts_for_job(self, job_id):
        with self.lock:
            return list(self._pending_by_job.get(job_id, {}).values())

    def pending_sum_for_stage(self, stage_id, exclude_id=None):
        with self.lock:
            m = self._pending_by_stage.get(stage_id)
            if not m:
                return 0.0
            return round(sum(amt for rid, amt in m.items() if rid != exclude_id), 6)

    def job_exists_ci(self, job_id, exclude_id=None):
        """O(1) case-insensitive duplicate Sales / Job number check."""
        target = str(job_id or '').strip().lower()
        if not target:
            return False
        excl = str(exclude_id or '').strip().lower()
        with self.lock:
            hits = self._jobs_ci.get(target)
            if not hits:
                return False
            if not excl:
                return True
            return any(str(doc_id).strip().lower() != excl for doc_id in hits)

    def rev(self):
        with self.lock:
            return self._rev

    def changes(self, since):
        with self.lock:
            if not since:
                return [{'p': p, 'd': d} for p, d in self._docs.items()]
            out = []
            for p, (r, d) in reversed(self._rev_order.items()):
                if r <= since:
                    break
                out.append({'p': p, 'd': d})
            out.reverse()
            return out

    @contextlib.contextmanager
    def transaction(self):
        with self.lock:
            if self.db.in_transaction:
                yield
                return
            self.db.execute('BEGIN IMMEDIATE')
            self.refresh()
            before = self._rev
            try:
                yield
                self.db.execute('COMMIT')
            except BaseException:
                self.db.execute('ROLLBACK')
                if self._rev != before:
                    self._load_cache()
                raise

    def write(self, user_id, op, path, data):
        with self.transaction():
            self._write(user_id, op, path, data)

    def _write(self, user_id, op, path, data):
        coll, doc_id = split_path(path)
        old = self._docs.get(path)
        before = json.dumps(old, ensure_ascii=False, separators=(',', ':')) if old is not None else None
        rev = self._rev + 1
        text = None if data is None else json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        cached = None if data is None else copy.deepcopy(data)
        self.db.execute('INSERT OR REPLACE INTO docs VALUES(?,?,?,?,?,?)',
                        (path, coll, doc_id, text or '{}', 1 if data is None else 0, rev))
        self.db.execute('INSERT INTO audit(at,user_id,op,path,before,after) VALUES(?,?,?,?,?,?)',
                        (now_iso(), user_id, op, path, before, text))
        self._rev = rev
        self._rev_order.pop(path, None)
        self._rev_order[path] = (rev, cached)
        if cached is None:
            self._docs.pop(path, None)
            self._by_coll[coll].pop(doc_id, None)
        else:
            self._docs[path] = cached
            self._by_coll[coll][doc_id] = cached
        self._index_remove(coll, doc_id, old)
        if cached is not None:
            self._index_add(coll, doc_id, cached)

    def acquire(self, path, holder, ttl_ms):
        with self.lock:
            held = self.leases.get(path)
            if held and held[1] > time.time() and held[0] != holder:
                return False
            self.leases[path] = (holder, time.time() + min(max(ttl_ms, 0), 60_000) / 1000)
            return True

    # ---------- users ----------
    def user_count(self):
        with self.lock:
            return len(self._users_by_id)

    def user(self, user_id=None, username=None):
        with self.lock:
            u = self._users_by_id.get(user_id) if user_id else self._users_by_name.get((username or '').lower())
            return dict(u) if u else None

    def users(self):
        with self.lock:
            return [dict(u) for u in sorted(self._users_by_id.values(), key=lambda x: x['username'].lower())]

    def add_user(self, username, name, password, is_admin=False, user_id=None):
        username, name = username.strip(), name.strip()
        if not re.match(r'^[A-Za-z0-9_.@\-]{3,60}$', username):
            raise ValueError('User name: 3 to 60 letters, digits, dot, dash, underscore or @')
        if len(password) < 8:
            raise ValueError('Password needs at least 8 characters')
        user_id = user_id or 'u_' + secrets.token_urlsafe(12).replace('-', 'x')
        pw_hash = hash_password(password)
        disp_name = name or username
        with self.lock:
            if username.lower() in self._users_by_name:
                raise ValueError('That user name is already used')
            self.db.execute('INSERT INTO users VALUES(?,?,?,?,?,1,?)',
                            (user_id, username, disp_name, pw_hash, int(is_admin), now_iso()))
            u = {'id': user_id, 'username': username, 'name': disp_name, 'pw': pw_hash, 'is_admin': int(is_admin), 'active': 1}
            self._users_by_id[user_id] = u
            self._users_by_name[username.lower()] = u
            if self.get('members/' + user_id) is None:
                self.write(user_id, 'set', 'members/' + user_id, {'firstAt': now_iso()})
        return user_id

    def _drop_user_sessions(self, user_id):
        self.db.execute('DELETE FROM sessions WHERE user_id=?', (user_id,))
        for k in [tok for tok, (uid, _) in self._sessions.items() if uid == user_id]:
            del self._sessions[k]
            self._cookie_at.pop(k, None)

    def set_password(self, user_id, password):
        if len(password) < 8:
            raise ValueError('Password needs at least 8 characters')
        pw_hash = hash_password(password)
        with self.lock:
            self.db.execute('UPDATE users SET pw=? WHERE id=?', (pw_hash, user_id))
            if user_id in self._users_by_id:
                self._users_by_id[user_id]['pw'] = pw_hash
            self._drop_user_sessions(user_id)

    def set_active(self, user_id, active):
        with self.lock:
            self.db.execute('UPDATE users SET active=? WHERE id=?', (int(active), user_id))
            if user_id in self._users_by_id:
                self._users_by_id[user_id]['active'] = int(active)
            if not active:
                self._drop_user_sessions(user_id)

    def role_of(self, user):
        if user['is_admin']:
            return 'admin'
        with self.lock:
            role = (self._docs.get('roles/' + user['id']) or {}).get('role')
        return role if role in ('sales', 'impl', 'accounts', 'admin') else None

    # ---------- sessions ----------
    def new_session(self, user_id):
        token = secrets.token_urlsafe(32)
        key = hashlib.sha256(token.encode()).hexdigest()
        now = time.time()
        exp = now + SESSION_SECONDS
        with self.lock:
            self.db.execute('DELETE FROM sessions WHERE expires<?', (now,))
            self.db.execute('INSERT INTO sessions VALUES(?,?,?)', (key, user_id, exp))
            for k in [t for t, (_, e) in self._sessions.items() if e < now]:
                del self._sessions[k]
                self._cookie_at.pop(k, None)
            self._sessions[key] = (user_id, exp)
            self._cookie_at[key] = now
        return token

    def session_user(self, token):
        if not token:
            return None
        key = hashlib.sha256(token.encode()).hexdigest()
        now = time.time()
        with self.lock:
            row = self._sessions.get(key)
            if not row or row[1] < now:
                self._sessions.pop(key, None)
                self._cookie_at.pop(key, None)
                return None
            uid, exp = row
            if exp - now < SESSION_SECONDS - 600:
                new_exp = now + SESSION_SECONDS
                self.db.execute('UPDATE sessions SET expires=? WHERE token=?', (new_exp, key))
                self._sessions[key] = (uid, new_exp)
            u = self._users_by_id.get(uid)
            return dict(u) if u and u['active'] else None

    def should_refresh_cookie(self, token, interval=7 * 24 * 3600):
        if not token:
            return False
        key = hashlib.sha256(token.encode()).hexdigest()
        now = time.time()
        with self.lock:
            if key not in self._sessions:
                return False
            if now - self._cookie_at.get(key, 0.0) >= interval:
                self._cookie_at[key] = now
                return True
            return False

    def end_session(self, token):
        key = hashlib.sha256(token.encode()).hexdigest()
        with self.lock:
            self.db.execute('DELETE FROM sessions WHERE token=?', (key,))
            self._sessions.pop(key, None)
            self._cookie_at.pop(key, None)

    # ---------- backup in the app's own format ----------
    def export_backup(self):
        with self.lock:
            out = {c: copy.deepcopy(self._by_coll[c]) for c in COLLECTIONS if c not in ('roles', 'members')}
        return {'app': 'shades-oman-crm', 'version': 2, 'exportedAt': now_iso(), 'collections': out}

    def import_backup(self, data, user_id='import', replace=False):
        groups = data.get('collections') if isinstance(data, dict) else None
        if not isinstance(groups, dict):
            raise ValueError('Not a Shades Oman CRM backup file')
        app_tag = data.get('app')
        if app_tag and app_tag not in ('shades-oman-crm', 'shades-crm'):
            raise ValueError('Not a Shades Oman CRM backup file')
        count = 0
        with self.transaction():
            if replace:
                for coll in COLLECTIONS:
                    if coll not in ('roles', 'members'):
                        for doc_id in list(self._by_coll[coll]):
                            self.write(user_id, 'delete', f'{coll}/{doc_id}', None)
            for coll, docs in groups.items():
                if coll not in COLLECTIONS or coll in ('roles', 'members') or not isinstance(docs, dict):
                    continue
                for doc_id, doc in docs.items():
                    if ID_RE.match(doc_id) and isinstance(doc, dict):
                        self.write(user_id, 'set', f'{coll}/{doc_id}', doc)
                        count += 1
        return count

    def mirror_uploads(self, target):
        source, copied = os.path.join(os.path.dirname(os.path.abspath(self.filename)), 'uploads'), 0
        for folder, _, files in os.walk(source):
            for name in files:
                src = os.path.join(folder, name)
                dst = os.path.join(target, os.path.relpath(src, source))
                if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(src):
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    shutil.copy2(src, dst + '.part')
                    os.replace(dst + '.part', dst)
                    copied += 1
        return copied

    def backup_file(self, target):
        os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
        with self.lock, contextlib.closing(sqlite3.connect(target)) as copy_db:
            self.db.backup(copy_db)
