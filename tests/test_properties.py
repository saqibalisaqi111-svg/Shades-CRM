#!/usr/bin/env python3
"""Property & regression tests for every bug fixed in Shades CRM.
Standard library + local Chrome/Node when available:
    python tests/test_properties.py
"""
import base64
import json
import os
import random
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DIR = os.path.join(ROOT, 'server')
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from store import Store
import rules

CHROME = next((p for p in (os.environ.get('CHROME'), r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                           shutil.which('google-chrome'), shutil.which('chromium'), '/opt/pw-browsers/chromium')
               if p and os.path.isfile(p)), '')
CORE_JS = os.path.join(ROOT, 'app', 'src', 'core.js')
HEAD_HTML = os.path.join(ROOT, 'app', 'src', 'head.html')
HOSTED_JS = os.path.join(ROOT, 'server', 'web', 'hosted.js')
DOCKERFILE = os.path.join(ROOT, 'deploy', 'Dockerfile')


def run_node(js_body):
    proc = subprocess.run(
        ['node'],
        input=js_body,
        capture_output=True,
        text=True,
        encoding='utf-8',
        timeout=20,
        check=True,
    )
    return proc.stdout.strip()


class _CDP:
    """Minimal pure-stdlib Chrome DevTools Protocol WebSocket client."""

    def __init__(self, ws_url):
        rest = ws_url.split('://', 1)[1]
        hostport, path = rest.split('/', 1)
        host, port = hostport.split(':')
        self.sock = socket.create_connection((host, int(port)), timeout=20)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((
            f'GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n'
            f'Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'
        ).encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.sock.recv(4096)
        self.extra = buf.split(b'\r\n\r\n', 1)[1]
        self.seq = 0
        self.console_errors = []
        self.page_errors = []
        self.http_errors = []

    def _recv_exact(self, n):
        while len(self.extra) < n:
            c = self.sock.recv(65536)
            if not c:
                raise RuntimeError('WS closed')
            self.extra += c
        out, self.extra = self.extra[:n], self.extra[n:]
        return out

    def _recv_frame(self):
        while True:
            hdr = self._recv_exact(2)
            fin = (hdr[0] & 0x80) != 0
            op = hdr[0] & 0x0F
            masked = (hdr[1] & 0x80) != 0
            n = hdr[1] & 0x7F
            if n == 126:
                n = struct.unpack('!H', self._recv_exact(2))[0]
            elif n == 127:
                n = struct.unpack('!Q', self._recv_exact(8))[0]
            mask = self._recv_exact(4) if masked else b''
            payload = self._recv_exact(n)
            if masked:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if op == 0x8:
                raise RuntimeError('WS closed by remote')
            if op == 0x9:
                self._send_frame(payload, 0xA)
                continue
            if op == 0xA:
                continue
            data = payload
            while not fin:
                h2 = self._recv_exact(2)
                fin = (h2[0] & 0x80) != 0
                n2 = h2[1] & 0x7F
                if n2 == 126:
                    n2 = struct.unpack('!H', self._recv_exact(2))[0]
                elif n2 == 127:
                    n2 = struct.unpack('!Q', self._recv_exact(8))[0]
                data += self._recv_exact(n2)
            return data.decode('utf-8')

    def _send_frame(self, payload, op=0x1):
        if isinstance(payload, str):
            payload = payload.encode('utf-8')
        mask = os.urandom(4)
        hdr = bytearray([0x80 | op])
        n = len(payload)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack('!H', n))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack('!Q', n))
        hdr.extend(mask)
        self.sock.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def _on_event(self, msg):
        m, p = msg.get('method'), msg.get('params', {})
        if m == 'Runtime.exceptionThrown':
            d = p.get('exceptionDetails', {})
            self.page_errors.append(d.get('exception', {}).get('description') or d.get('text', 'JS exception'))
        elif m == 'Runtime.consoleAPICalled' and p.get('type') == 'error':
            txt = ' '.join(str(a.get('value') or a.get('description') or '') for a in p.get('args', []))
            if 'fonts.googleapis' not in txt and 'fonts.gstatic' not in txt:
                self.console_errors.append(txt or 'console.error')
        elif m == 'Network.responseReceived':
            r = p.get('response', {})
            url = r.get('url', '')
            if r.get('status', 0) >= 400 and 'fonts.g' not in url:
                self.http_errors.append(f"{r.get('status')} {url}")

    def call(self, method, params=None):
        self.seq += 1
        cid = self.seq
        self._send_frame(json.dumps({'id': cid, 'method': method, 'params': params or {}}))
        while True:
            msg = json.loads(self._recv_frame())
            if msg.get('id') == cid:
                if 'error' in msg:
                    raise RuntimeError(f'CDP {method}: {msg["error"]}')
                return msg.get('result', {})
            if 'method' in msg:
                self._on_event(msg)

    def eval(self, expr):
        res = self.call('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True})
        if 'exceptionDetails' in res:
            raise RuntimeError(f'JS exception: {res["exceptionDetails"]}')
        return res.get('result', {}).get('value')

    def wait_for(self, cond, timeout=12.0):
        end = time.time() + timeout
        while time.time() < end:
            if self.eval(cond):
                return
            time.sleep(0.12)
        raise TimeoutError(f'Timeout waiting for: {cond}')

    def click(self, sel):
        r = self.eval(f"""(() => {{
            const el = document.querySelector({json.dumps(sel)});
            if (!el) return 'MISSING';
            el.scrollIntoView({{block:'center'}});
            el.click();
            return 'OK';
        }})()""")
        if r != 'OK':
            raise AssertionError(f'Click failed ({r}): {sel}')

    def set_val(self, sel, val):
        r = self.eval(f"""(() => {{
            const el = document.querySelector({json.dumps(sel)});
            if (!el) return 'MISSING';
            el.focus();
            el.value = {json.dumps(val)};
            el.dispatchEvent(new Event('input', {{bubbles:true}}));
            el.dispatchEvent(new Event('change', {{bubbles:true}}));
            return 'OK';
        }})()""")
        if r != 'OK':
            raise AssertionError(f'set_val failed ({r}): {sel}')

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


class PropertyTests(unittest.TestCase):
    # (a) Concurrent Store read/write thread-safety stress test
    def test_a_concurrent_store_read_write_thread_safety(self):
        tmp = tempfile.mkdtemp()
        try:
            db_path = os.path.join(tmp, 'conc.sqlite')
            st = Store(db_path)
            errors = []
            stop = threading.Event()

            def writer(tid):
                try:
                    for i in range(60):
                        jid = f'J-{tid}-{i % 8}'
                        with st.lock:
                            st.write('u1', 'set', f'jobs/{jid}', {'job': jid, 'cust': f'C{i}', 'sale': 100 + i})
                            st.write('u1', 'set', f'costs/C-{tid}-{i % 8}', {'job': jid, 'total': 50 + i, 'cat': 'Iron / MS'})
                            if i % 5 == 0:
                                st.write('u1', 'delete', f'costs/C-{tid}-{i % 8}', None)
                except Exception as exc:
                    errors.append(f'writer-{tid}: {exc!r}')

            def reader(tid):
                try:
                    while not stop.is_set():
                        _ = st.collection('jobs')
                        _ = st.collection('costs')
                        _ = st.by_job('costs', f'J-0-{tid % 8}')
                        _ = st.paid_on(f'C-0-{tid % 8}')
                        r = st.rev()
                        _ = st.changes(max(0, r - 5))
                except Exception as exc:
                    errors.append(f'reader-{tid}: {exc!r}')

            readers = [threading.Thread(target=reader, args=(i,)) for i in range(4)]
            writers = [threading.Thread(target=writer, args=(i,)) for i in range(3)]
            for t in readers:
                t.start()
            for t in writers:
                t.start()
            for t in writers:
                t.join()
            stop.set()
            for t in readers:
                t.join()

            self.assertEqual(errors, [])
            fresh = Store(db_path)
            self.assertEqual(st.collection('jobs'), fresh.collection('jobs'))
            self.assertEqual(st.collection('costs'), fresh.collection('costs'))
            self.assertEqual(st.rev(), fresh.rev())
            st.db.close()
            fresh.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # (b) No 31-Dec / 2026-12-31 cutoff and no Shades / visible Tally UI references
    def test_b_no_year_end_cutoff_or_removed_modules(self):
        with open(CORE_JS, encoding='utf-8') as fh:
            core_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'views.js'), encoding='utf-8') as fh:
            views_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'refresh.js'), encoding='utf-8') as fh:
            refresh_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'actions.js'), encoding='utf-8') as fh:
            actions_src = refresh_src + '\n' + fh.read()
        with open(os.path.join(ROOT, 'app', 'index.html'), encoding='utf-8') as fh:
            bundle = fh.read()

        for forbidden in ('31-Dec', '2026-12-31', 'yearEndDate', 'legacy.js', 'BNT', 'arpentry', 'phols', 'orkshop', 'ndroid'):
            self.assertNotIn(forbidden, bundle, f'Found forbidden removed or cutoff string in app/index.html: {forbidden}')
        self.assertNotIn('endDate', core_src)
        self.assertIn('Net cash position', views_src)
        self.assertIn('Tally COGS', views_src)
        self.assertIn('Tally COGS', actions_src)
        self.assertNotIn('Financial year-end date', views_src)

    # (c) Dockerfile has no VOLUME; server.py honors $PORT fallback & dual-stack
    def test_c_dockerfile_and_port_fallback(self):
        df = open(DOCKERFILE, encoding='utf-8').read()
        self.assertNotRegex(df, r'(?mi)^\s*VOLUME\b')
        srv_src = open(os.path.join(SERVER_DIR, 'server.py'), encoding='utf-8').read()
        self.assertIn("os.environ.get('PORT')", srv_src)
        self.assertIn('DualStackHTTPServer', srv_src)
        # Boot real server using PORT env var (no CRM_PORT)
        tmp = tempfile.mkdtemp()
        port = 8771
        env = {k: v for k, v in os.environ.items() if k != 'CRM_PORT'}
        env.update({'CRM_DB': os.path.join(tmp, 'p.sqlite'), 'PORT': str(port), 'CRM_SETUP_CODE': 'PORTTEST'})
        proc = subprocess.Popen([sys.executable, os.path.join(SERVER_DIR, 'server.py')], env=env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            ok = False
            for _ in range(60):
                try:
                    if op.open(f'http://127.0.0.1:{port}/health', timeout=1).read() == b'ok':
                        ok = True
                        break
                except OSError:
                    time.sleep(0.1)
            self.assertTrue(ok, 'Server did not bind to $PORT fallback')
        finally:
            proc.terminate()
            proc.wait()
            shutil.rmtree(tmp, ignore_errors=True)

    # (d) Randomized Sales API read-isolation & hosted.js resync check
    def test_d_randomized_sales_read_isolation(self):
        import server as crm_server
        import importlib
        tmp = tempfile.mkdtemp()
        try:
            os.environ['CRM_DB'] = os.path.join(tmp, 'iso.sqlite')
            os.environ['CRM_SETUP_CODE'] = 'ISOCODE'
            os.environ['CRM_SECURE'] = '0'
            crm_server.store = None
            crm_server.setup_code = None
            import wsgi
            importlib.reload(wsgi)
            st = crm_server.store
            uid_admin = st.add_user('admin', 'Admin', 'password-123', True)
            uid_sales = st.add_user('sales1', 'Sales', 'password-123', False)
            st.write(uid_admin, 'set', f'roles/{uid_sales}', {'role': 'sales'})

            rng = random.Random(42)
            for i in range(15):
                jid = f'J{i}'
                st.write(uid_admin, 'set', f'jobs/{jid}', {
                    'job': jid, 'cust': f'Cust {i}', 'sale': rng.randint(100, 5000),
                    'tallyCogs': rng.randint(50, 2000), 'bookedAt': '2026-01-01T00:00:00Z',
                })
                st.write(uid_admin, 'set', f'costs/C{i}', {'job': jid, 'total': rng.randint(10, 500)})
                st.write(uid_admin, 'set', f'payments/P{i}', {'job': jid, 'costId': f'C{i}', 'amount': 10})
                st.write(uid_admin, 'set', f'requests/PR-{i:04d}', {'no': f'PR-{i:04d}', 'lines': [{'costId': f'C{i}', 'job': jid, 'amount': 10}]})
                st.write(uid_admin, 'set', f'suppliers/S{i}', {'name': f'Sup {i}', 'phone': f'9{i:07d}', 'terms': 'net 30'})

            tok = st.new_session(uid_sales)
            from test_wsgi import WSGIClient
            c = WSGIClient(wsgi.application)
            c.cookies['crm'] = tok

            for sees in (False, True, False):
                st.write(uid_admin, 'set', 'meta/settings', {'salesSeesCost': sees})
                _, txt, _ = c.call('GET', '/api/sync?since=0')
                docs = {d['p']: d['d'] for d in json.loads(txt)['docs']}
                if not sees:
                    for hidden in ('costs/', 'payments/', 'requests/'):
                        self.assertFalse([p for p in docs if p.startswith(hidden)])
                    # Suppliers are visible by name only, for the dropdown on sale lines.
                    self.assertEqual({p: d for p, d in docs.items() if p.startswith('suppliers/')},
                                     {f'suppliers/S{i}': {'name': f'Sup {i}'} for i in range(15)})
                    for p, d in docs.items():
                        if p.startswith('jobs/'):
                            self.assertNotIn('tallyCogs', d)
                    self.assertFalse(json.loads(c.call('GET', '/api/doc?path=costs/C0')[1])['exists'])
                else:
                    self.assertIn('costs/C0', docs)
                    self.assertIn('payments/P0', docs)
                    self.assertIn('requests/PR-0000', docs)
                    self.assertIn('suppliers/S0', docs)
                    self.assertIn('tallyCogs', docs['jobs/J0'])
                    self.assertTrue(json.loads(c.call('GET', '/api/doc?path=costs/C0')[1])['exists'])

            with open(HOSTED_JS, encoding='utf-8') as fh:
                hosted_src = fh.read()
            self.assertIn('nextSee !== salesSeesCost', hosted_src)
            self.assertIn('cache.clear()', hosted_src)
            crm_server.store.db.close()
            crm_server.store = None
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # (i) Randomized Needs Material Order red-flag property
    def test_i_randomized_needs_material_order_property(self):
        core_src = open(CORE_JS, encoding='utf-8').read()
        rng = random.Random(1337)
        trials = []
        for idx in range(200):
            is_gen = (idx % 20 == 0)
            jid = 'GEN' if is_gen else f'J{idx}'
            closed = rng.choice([False, False, True])
            booked = rng.choice([True, False])
            costing_done = rng.choice([True, False])
            recost = rng.choice([False, False, True])
            pending = rng.choice([False, True])
            has_cost = rng.choice([True, False])
            has_req = rng.choice([True, False])
            req_cancelled = rng.choice([True, False])
            has_pay = rng.choice([True, False])
            job = {'job': jid, 'cust': 'C', 'closed': closed}
            if booked:
                job['bookedAt'] = '2026-01-01T00:00:00Z'
            if costing_done:
                job['costingDoneAt'] = '2026-01-02T00:00:00Z'
            if recost:
                job['recostAt'] = '2026-01-03T00:00:00Z'
            if pending:
                job['costingPending'] = True
            costs = {'C1': {'_id': 'C1', 'job': jid, 'total': 100}} if has_cost else {}
            reqs = {'PR-1': {'_id': 'PR-1', 'no': 'PR-1', 'at': '2026-01-02T12:00:00Z',
                             'lines': [{'costId': 'C1', 'job': jid, 'amount': 50, 'cancelled': req_cancelled}]}} if has_req else {}
            pays = {'P1': {'_id': 'P1', 'job': jid, 'costId': 'C1', 'amount': 50}} if has_pay else {}

            expected_done = (not recost) and (costing_done or (not booked and has_cost and not pending))
            expected_active_req = has_req and (not req_cancelled)
            expected_flag = (not closed) and (not is_gen) and expected_done and (not expected_active_req) and (not has_pay)
            trials.append({'job': job, 'costs': costs, 'reqs': reqs, 'pays': pays, 'expected': expected_flag})

        js = core_src + f"""
        const trials = {json.dumps(trials)};
        const mismatches = [];
        for (let i = 0; i < trials.length; i++) {{
          const t = trials[i];
          S.jobs = {{ [t.job.job]: t.job }};
          S.costs = t.costs; S.requests = t.reqs; S.payments = t.pays;
          S.stages = {{}}; S.suppliers = {{}}; S.materials = {{}}; S.log = {{}};
          IX = null;
          const got = needsMaterialOrder(t.job);
          if (got !== t.expected) mismatches.push({{i, got, expected: t.expected}});
        }}
        console.log(JSON.stringify(mismatches));
        """
        self.assertEqual(json.loads(run_node(js)), [])

    # Job time limits: 48 h to cost, 48 h to order, 12 h to request
    def test_i2_job_time_limits(self):
        js = open(CORE_JS, encoding='utf-8').read() + """
        const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
        const run = (job) => {
          S.jobs = { J: { job: 'J', cust: 'C', ...job } };
          S.costs = {}; S.requests = {}; S.payments = {}; S.stages = {}; S.suppliers = {}; S.materials = {}; S.log = {};
          IX = null;
          const j = S.jobs.J;
          return { late: lateSteps(j).map(s => s.k), clock: !!jobClock(j), label: scheduleState(j).label };
        };
        const costed = h => ({ bookedAt: ago(h + 1), costingDoneAt: ago(h), firstCostedAt: ago(h) });
        console.log(JSON.stringify([
          run({ bookedAt: ago(47) }),
          run({ bookedAt: ago(49) }),
          run(costed(47)),
          run(costed(49)),
          run({ ...costed(80), materialOrderedAt: ago(13) }),
          run({ ...costed(80), materialOrderedAt: ago(25), materialRequestedAt: ago(24) }),
          run({ bookedAt: ago(500), deliveredAt: ago(1) }),
          run({ ...costed(40), items: [{ category: 'thirdparty' }], materialOrderedAt: ago(39), materialRequestedAt: ago(38) }),
        ]));
        """
        got = json.loads(run_node(js))
        self.assertEqual([g['late'] for g in got], [
            [], ['cost'], [], ['order'], ['request'], [], [], []])
        self.assertEqual([g['label'] == 'Delayed' for g in got], [
            False, True, False, True, True, False, False, False])
        self.assertFalse(got[6]['clock'], 'a delivered job has no running clock')

    # (k) Fuzz test on /api/upload and /api/file
    def test_k_upload_and_file_fuzz(self):
        import server as crm_server
        import importlib
        tmp = tempfile.mkdtemp()
        try:
            os.environ['CRM_DB'] = os.path.join(tmp, 'fuzz.sqlite')
            os.environ['CRM_SETUP_CODE'] = 'FUZZCODE'
            os.environ['CRM_SECURE'] = '0'
            crm_server.store = None
            crm_server.setup_code = None
            import wsgi
            importlib.reload(wsgi)
            st = crm_server.store
            uid_admin = st.add_user('admin', 'Admin', 'password-123', True)
            st.write(uid_admin, 'set', 'jobs/J1', {'job': 'J1', 'cust': 'Fuzz'})
            from test_wsgi import WSGIClient
            c = WSGIClient(wsgi.application)
            c.cookies['crm'] = st.new_session(uid_admin)

            bad_uploads = [
                {'job': '../evil', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': 'aGVsbG8='},
                {'job': '..\\evil', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': 'aGVsbG8='},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'xss.svg', 'dataBase64': 'PHN2Zz4='},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'xss.html', 'dataBase64': 'PGgxPkE8L2gxPg=='},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'run.exe', 'dataBase64': 'TVo='},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'app.js', 'dataBase64': 'YWxlcnQoMSk='},
                {'job': 'J1', 'kind': 'invalid', 'filename': 'a.png', 'dataBase64': 'aGVsbG8='},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': '!!!not-base64!!!'},
                {'job': 'J1', 'kind': 'fabrication', 'filename': 'big.png', 'dataBase64': base64.b64encode(b'X' * (5 * 1024 * 1024 + 1)).decode()},
            ]
            for payload in bad_uploads:
                st_code, _, _ = c.call('POST', '/api/upload', json.dumps(payload).encode(),
                                       {'Content-Type': 'application/json', 'X-CRM': '1'})
                self.assertIn(st_code, (400, 413), f'Fuzz upload unexpectedly allowed: {payload}')

            for bad_q in ('job=../etc&id=1', 'job=J1&id=../1', 'job=J1&id=%2e%2e', 'job=J1&id=nope', 'job=MISSING&id=1'):
                st_code, _, _ = c.call('GET', '/api/file?' + bad_q)
                self.assertIn(st_code, (400, 404), f'Fuzz file fetch unexpected: {bad_q} -> {st_code}')

            uploads_dir = os.path.join(tmp, 'uploads')
            self.assertFalse(os.path.exists(uploads_dir), 'Rejected fuzz uploads created files on disk')
            crm_server.store.db.close()
            crm_server.store = None
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # (l) OMR currency, GP = Sale - Cost (no VAT), overhead O.total, Excel exports, and numeric sort
    def test_l_omr_currency_and_gp_before_vat_property(self):
        with open(CORE_JS, encoding='utf-8') as fh:
            core_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'views.js'), encoding='utf-8') as fh:
            views_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'refresh.js'), encoding='utf-8') as fh:
            refresh_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'actions.js'), encoding='utf-8') as fh:
            actions_src = refresh_src + '\n' + fh.read()

        script = """
        const vm = require('vm');
        const stubEl = () => ({ innerHTML:'', textContent:'', hidden:false, dataset:{}, style:{}, value:'', classList:{toggle(){},add(){},remove(){},contains(){return false}}, querySelector:()=>null, querySelectorAll:()=>[], appendChild(){}, remove(){} });
        const exported = {};
        const ctx = vm.createContext({
          console, Date, Math, Object, Array, Map, Set, String, Number, Boolean, JSON, Intl, Promise, Error, RegExp,
          document: { querySelector:()=>stubEl(), querySelectorAll:()=>[], getElementById:()=>stubEl(), activeElement:null, body:stubEl(), documentElement:stubEl(), head:stubEl(), addEventListener(){}, createElement:()=>stubEl() },
          window: { addEventListener(){}, location:{hash:'#home'}, XLSX: { utils: { book_new:()=>({}), aoa_to_sheet:(r)=>({rows:r}), book_append_sheet:(wb,ws,n)=>{exported[n]=ws.rows} }, write:()=>new Uint8Array([1,2,3]) } },
          location: { hash:'#home' },
          localStorage: { getItem:()=>null, setItem(){} },
          matchMedia: ()=>({ matches:false }),
          requestAnimationFrame: ()=>{}, cancelAnimationFrame: ()=>{}, setInterval: ()=>{}, setTimeout: ()=>{}, clearTimeout: ()=>{}, clearInterval: ()=>{},
          scrollTo: ()=>{}, encodeURIComponent, decodeURIComponent, isFinite, isNaN,
          claude: { use: async (n) => n === 'downloads' ? { save: async () => {} } : null },
        });
        ctx.XLSX = ctx.window.XLSX;
        vm.runInContext(""" + json.dumps(core_src + '\n' + views_src + '\n' + actions_src) + """, ctx);
        ctx.__exported = exported;
        vm.runInContext(`
          (async () => {
          S.settings = {}; S.roles = {u1:{role:'admin'}}; myId='u1'; isOwner=true;
          S.jobs = {
            'J1': {_id:'J1', job:'J1', cust:'Alpha', sale:1050, bookedAt:'2026-01-01T00:00:00Z', costingDoneAt:'2026-01-02T00:00:00Z', saleChannel:'commercial_admin', jobCategory:'Commercial Projects'},
            'J2': {_id:'J2', job:'J2', cust:'Beta', sale:2100, bookedAt:'2026-01-01T00:00:00Z', costingDoneAt:'2026-01-02T00:00:00Z', installedAt:'2026-01-05T00:00:00Z', deliveredAt:'2026-01-04T00:00:00Z', closed:true, closedAt:'2026-01-06T00:00:00Z', tallyCogs:900, jobCategory:'Events'},
            'GEN': {_id:'GEN', job:'GEN', cust:'General Overhead', sale:0}
          };
          S.costs = {
            'C1': {_id:'C1', job:'J1', cat:'Iron / MS', element:'fab', desc:'Ply', ex:500, vat:25, total:525},
            'C2': {_id:'C2', job:'J2', cat:'Powder coating / painting', element:'paint', desc:'Polish', ex:1000, vat:50, total:1050},
            'CG': {_id:'CG', job:'GEN', cat:'Other', element:'other', desc:'Shop rent', ex:100, vat:5, total:105}
          };
          S.stages = {
            'S1': {_id:'S1', job:'J1', stage:'Adv', amount:1050, receivedAmt:0, gate:'advance'},
            'S2': {_id:'S2', job:'J2', stage:'Full', amount:2100, receivedAmt:2100, gate:'completion'}
          };
          S.payments = {}; S.requests = {'PR-1':{_id:'PR-1', no:'PR-1', at:'2026-01-02T10:00:00Z', lines:[{costId:'C1', job:'J1', desc:'Ply', amount:525}]}};
          IX = null;
          F.sum='all';
          const j1 = jobCalc(S.jobs.J1), j2 = jobCalc(S.jobs.J2), st = summaryTotals(summaryRows());
          const htmls = {
            home: (F.dash='jobs', vHome()),
            summary: vSummary(),
            comm: vCommercial(),
            job1: vJob('J1'),
            closed: (F.jobs='closed', closedTable()),
          };
          await xlsSum();
          await xlsClosed();
          await xlsDash();
          const sortVals = ['1,000', '475', '-50.5', '12-Jan-26', '—'].map(s => cellVal({innerText:s, querySelector:()=>null}));
          console.log(JSON.stringify({
            cur: CUR(),
            j1, j2,
            sumT: st.T, sumO: st.O,
            netAfterOh: r3(st.T.gp - st.O.cogs),
            htmls,
            exportedKeys: Object.keys(__exported),
            sumSheet: __exported['Job summary'],
            closedSheet: __exported['Closed jobs'],
            dashSheet: __exported['Jobs'],
            sortVals,
          }));
          })();
        `, ctx);
        """
        out = json.loads(run_node(script))
        self.assertEqual(out['cur'], 'OMR')
        # J1: Sale 1050 incl VAT = 1000 net, cost 500 + 25 VAT -> GP = 1000 - 500 = 500, 50%
        self.assertAlmostEqual(out['j1']['net'], 1000.0)
        self.assertAlmostEqual(out['j1']['total'], 525.0)
        self.assertAlmostEqual(out['j1']['gp'], 500.0)
        self.assertAlmostEqual(out['j1']['gpPct'], 0.5)
        # J2: Sale 2100 = 2000 net, cost before VAT 1000 -> GP = 1000
        self.assertAlmostEqual(out['j2']['gp'], 1000.0)
        # Summary totals & general overhead deduction before VAT (100)
        self.assertAlmostEqual(out['sumT']['gp'], 1500.0)
        self.assertAlmostEqual(out['sumO']['cogs'], 100.0)
        self.assertAlmostEqual(out['netAfterOh'], 1400.0)
        for k, h in out['htmls'].items():
            self.assertIn('OMR', h, f'{k} missing OMR')
            self.assertNotIn('AED', h, f'{k} still mentions AED')
        self.assertIn('1,400 OMR', out['htmls']['summary'])
        self.assertIn('Net cash position (OMR)', out['htmls']['summary'])
        self.assertIn('Tally COGS (OMR)', out['htmls']['closed'])
        self.assertIn('525', out['htmls']['job1'])
        self.assertIn('50.0%', out['htmls']['job1'])
        for k in ('home', 'summary', 'job1'):
            self.assertIn('VAT', out['htmls'][k], f'{k} does not say what includes VAT')
        # Excel exports
        self.assertIn('COGS (OMR)', out['sumSheet'][0])
        self.assertIn('GP (OMR)', out['sumSheet'][0])
        self.assertIn('CRM cost ex VAT (OMR)', out['closedSheet'][0])
        self.assertIn('Proj. GP (OMR)', out['closedSheet'][0])
        self.assertIn('Tally COGS (OMR)', out['closedSheet'][0])
        self.assertIn('COGS ex VAT (OMR)', out['dashSheet'][0])
        self.assertIn('GP (OMR)', out['dashSheet'][0])
        def cell(sheet, job, column):
            return next(r for r in out[sheet] if r and r[0] == job)[out[sheet][0].index(column)]
        self.assertEqual(cell('dashSheet', 'J1', 'COGS ex VAT (OMR)'), 500)
        self.assertEqual(cell('dashSheet', 'J1', 'GP (OMR)'), 500)
        self.assertEqual(cell('sumSheet', 'J1', 'Net sales (OMR)'), 1000)
        self.assertEqual(cell('sumSheet', 'J1', 'COGS (OMR)'), 500)
        self.assertEqual(cell('sumSheet', 'J1', 'GP (OMR)'), 500)
        self.assertEqual(cell('closedSheet', 'J2', 'CRM cost ex VAT (OMR)'), 1000)
        self.assertEqual(cell('closedSheet', 'J2', 'Proj. GP (OMR)'), 1000)
        # Verify cellVal numeric sorting still returns numbers
        self.assertEqual(out['sortVals'][:3], [1000, 475, -50.5])
        self.assertIsNone(out['sortVals'][4])

    # (e), (f), (g), (h) Browser UI regression properties in real headless Chrome
    def test_efgh_browser_ui_properties(self):
        if not os.path.exists(CHROME):
            self.skipTest('Chrome not installed')
        # Also reuse CDP helper from scratch/verify_new_features.py style via inline minimal script
        sys.path.insert(0, os.path.join(ROOT, 'tests'))
        run_dir = tempfile.mkdtemp(prefix='shades_prop_ui_')
        prof = tempfile.mkdtemp(prefix='shades_prop_prof_')
        port = 8014
        cdp_port = 9239
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen(
            [sys.executable, os.path.join(SERVER_DIR, 'server.py')],
            env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'PROPTEST'},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        chrome = subprocess.Popen(
            [CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
             f'--user-data-dir={prof}', '--window-size=1280,860', '--no-first-run', '--no-default-browser-check', 'about:blank'],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for _ in range(60):
                try:
                    if op.open(f'http://127.0.0.1:{port}/health', timeout=1).read() == b'ok':
                        break
                except OSError:
                    time.sleep(0.1)
            ws_url = None
            for _ in range(50):
                try:
                    ts = json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                    pg = next((t for t in ts if t.get('type') == 'page'), None)
                    if pg and pg.get('webSocketDebuggerUrl'):
                        ws_url = pg['webSocketDebuggerUrl']
                        break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)

            cdp = _CDP(ws_url)
            try:
                cdp.call('Page.enable')
                cdp.call('Runtime.enable')
                cdp.call('Network.enable')
                cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})

                # (h) Check favicon link on /setup, /, /account, /users, /login (zero /favicon.ico 404)
                base = f'http://127.0.0.1:{port}'
                cdp.call('Page.navigate', {'url': base + '/setup'})
                cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
                self.assertTrue(cdp.eval("!!document.querySelector('link[rel=\"icon\"]')"))

                cdp.set_val('input[name=code]', 'PROPTEST')
                cdp.set_val('input[name=name]', 'Prop Admin')
                cdp.set_val('input[name=username]', 'padmin')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
                cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)
                self.assertTrue(cdp.eval("!!document.querySelector('link[rel=\"icon\"]')"))

                for p_route in ('/account', '/users'):
                    cdp.call('Page.navigate', {'url': base + p_route})
                    cdp.wait_for("!!document.querySelector('form')")
                    self.assertTrue(cdp.eval("!!document.querySelector('link[rel=\"icon\"]')"), f'Missing icon link on {p_route}')

                cdp.call('Page.navigate', {'url': base + '/'})
                cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)

                # (e) Colour classes (gold/ghost/danger) never hide the selected state of a toggle: for every toggle
                # component the app renders, .on must look different from off, with or without a colour class.
                toggle_check = cdp.eval("""(() => {
                    const bad = [], mk = (wrap, cls) => { const w = document.createElement('div'); w.className = wrap; w.style.cssText = 'position:fixed;left:0;top:0';
                      const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = 'X'; w.append(b); document.body.append(w); return [w, b]; };
                    const look = b => { const s = getComputedStyle(b); return [s.backgroundColor, s.backgroundImage, s.color, s.borderColor].join('|'); };
                    const colours = ['', 'gold', 'ghost', 'danger'];
                    for (const [wrap, bases] of [['seg', ['']], ['form-tabs', ['form-tab']]])
                      for (const base of bases) for (const extra of colours) {
                        const cls = [base, extra].filter(Boolean).join(' ');
                        const [w1, b1] = mk(wrap, cls), [w2, b2] = mk(wrap, cls + ' on');
                        if (look(b1) === look(b2)) bad.push(wrap + ' button.' + (cls || '*').replace(/ /g, '.'));
                        w1.remove(); w2.remove();
                      }
                    return bad;
                })()""")
                self.assertEqual(toggle_check, [], f'selected toggle looks identical to unselected: {toggle_check}')

                # (g) ACT.cancel immediately followed by opening a new inline form keeps new form in DOM
                cdp.click('#nav a[href="#suppliers"]')
                cdp.wait_for("location.hash === '#suppliers' && !!document.querySelector('#top-cta button[data-act=\"newSup\"]')")
                cdp.click('#top-cta button[data-act="newSup"]')
                cdp.wait_for("!!document.querySelector('#supform')")
                kept = cdp.eval("""(() => {
                    document.querySelector('#supform button[data-act="cancel"]').click();
                    document.querySelector('#top-cta button[data-act="newSup"]').click();
                    return !!document.querySelector('#supform');
                })()""")
                time.sleep(0.08)
                self.assertTrue(kept and cdp.eval("!!document.querySelector('#supform')"), 'Immediate reopen after cancel was wiped!')

                # (f) Two-tap armed (data-sure="1") preservation across background render()
                # Create a dummy material, open edit form, arm Delete button, trigger render(false), assert still armed
                cdp.click('#nav a[href="#materials"]')
                cdp.wait_for("!!document.querySelector('#matform')")
                cdp.set_val('#matform input[name=name]', 'Armed Test Mat')
                cdp.set_val('#matform input[name=unit]', 'pcs')
                cdp.set_val('#matform input[name=rate]', '10')
                cdp.click('#matform button')
                cdp.wait_for("document.body.innerText.includes('Armed Test Mat')")
                cdp.eval("""(() => {
                    const tr = [...document.querySelectorAll('#mbody tr')].find(r => r.innerText.includes('Armed Test Mat'));
                    tr.querySelector('button[data-act="editMat"]').click();
                })()""")
                cdp.wait_for("!!document.querySelector('#matedit button[data-act=\"delMat\"]')")
                still_armed = cdp.eval("""(() => {
                    const btn = document.querySelector('#matedit button[data-act="delMat"]');
                    btn.click(); // 1st tap -> data-sure="1"
                    const wasArmed = btn.dataset.sure === '1';
                    // Trigger non-forced background sync render()
                    if (typeof render === 'function') render(false);
                    return new Promise(r => setTimeout(() => {
                        const b2 = document.querySelector('#matedit button[data-act="delMat"]');
                        r({wasArmed, stillPresent: !!b2, stillSure: b2 && b2.dataset.sure === '1'});
                    }, 80));
                })()""")
                self.assertTrue(still_armed['wasArmed'] and still_armed['stillPresent'] and still_armed['stillSure'], still_armed)

                # Sign out and check /login icon link + zero /favicon.ico 404
                cdp.click('#signout')
                cdp.wait_for("location.pathname === '/login'")
                self.assertTrue(cdp.eval("!!document.querySelector('link[rel=\"icon\"]')"))
                self.assertEqual(cdp.http_errors, [])
                self.assertEqual(cdp.page_errors, [])
                self.assertEqual(cdp.console_errors, [])
            finally:
                cdp.close()
        finally:
            chrome.terminate()
            chrome.wait()
            srv.terminate()
            srv.wait()
            shutil.rmtree(prof, ignore_errors=True)
            shutil.rmtree(run_dir, ignore_errors=True)

    # (m) Cashbook Ledger calculations, role gating, views, and two-sheet Excel export
    def test_m_cashbooks_ledger_and_export_invariants(self):
        with open(os.path.join(ROOT, 'app', 'src', 'core.js'), encoding='utf-8') as fh:
            core_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'views.js'), encoding='utf-8') as fh:
            views_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'refresh.js'), encoding='utf-8') as fh:
            refresh_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'actions.js'), encoding='utf-8') as fh:
            actions_src = refresh_src + '\n' + fh.read()

        script = """
        const vm = require('vm');
        const stubEl = () => ({ innerHTML:'', textContent:'', hidden:false, dataset:{}, style:{}, value:'', classList:{toggle(){},add(){},remove(){},contains(){return false}}, querySelector:()=>null, querySelectorAll:()=>[], appendChild(){}, remove(){} });
        const exported = {};
        const ctx = vm.createContext({
          console, Date, Math, Object, Array, Map, Set, String, Number, Boolean, JSON, Intl, Promise, Error, RegExp,
          document: { querySelector:()=>stubEl(), querySelectorAll:()=>[], getElementById:()=>stubEl(), activeElement:null, body:stubEl(), documentElement:stubEl(), head:stubEl(), addEventListener(){}, createElement:()=>stubEl() },
          window: { addEventListener(){}, location:{hash:'#cashbooks'}, XLSX: { utils: { book_new:()=>({}), aoa_to_sheet:(r)=>({rows:r}), book_append_sheet:(wb,ws,n)=>{exported[n]=ws.rows} }, write:()=>new Uint8Array([1,2,3]) } },
          location: { hash:'#cashbooks' },
          localStorage: { getItem:()=>null, setItem(){} },
          matchMedia: ()=>({ matches:false }),
          requestAnimationFrame: ()=>{}, cancelAnimationFrame: ()=>{}, setInterval: ()=>{}, setTimeout: ()=>{}, clearTimeout: ()=>{}, clearInterval: ()=>{},
          scrollTo: ()=>{}, encodeURIComponent, decodeURIComponent, isFinite, isNaN,
          claude: { use: async (n) => n === 'downloads' ? { save: async () => {} } : null },
        });
        ctx.XLSX = ctx.window.XLSX;
        vm.runInContext(""" + json.dumps(core_src + '\n' + views_src + '\n' + actions_src) + """, ctx);
        ctx.__exported = exported;
        vm.runInContext(`
          (async () => {
            S.settings = { currency: 'OMR' };
            S.roles = { uAdm:{role:'admin'}, uAcc:{role:'accounts'}, uSal:{role:'sales'}, uImp:{role:'impl'} };
            Object.assign(names, { uAdm:'Owner', uAcc:'Acc User', uSal:'Sales User', uImp:'Impl User' });
            S.jobs = { 'J1': { _id:'J1', job:'J1', cust:'Alpha LLC', sale:1000 } };
            S.cashbooks = {
              'CB-1': { _id:'CB-1', name:'Main Cashbox', type:'Cash', holder:'Amina Ali', opening:100, notes:'Main till' },
              'CB-2': { _id:'CB-2', name:'Bank Muscat', type:'Bank', holder:'Salim', opening:500, notes:'Corporate' }
            };
            S.stages = {
              'S1': { _id:'S1', job:'J1', stage:'Advance', amount:400, receivedAmt:400, receivedDate:'2026-03-01', cashbookId:'CB-1', cashbookName:'Main Cashbox', receivedByName:'Amina Ali' },
              'S2': { _id:'S2', job:'J1', stage:'Final', amount:600, receivedAmt:0 }
            };
            S.payments = {
              'P1': { _id:'P1', job:'J1', costId:'C1', requestId:'PR-1', supplier:'Oman Timber', desc:'Ply', amount:150, date:'2026-03-02', method:'Cash', cashbookId:'CB-1', cashbookName:'Main Cashbox', paidByName:'Tariq' }
            };
            IX = null;
            myId = 'uAcc'; myName = 'Acc User'; isOwner = false;
            const cb1 = cashbookLedger(S.cashbooks['CB-1']);
            cbOpen = 'CB-1';
            const accView = vCashbooks();
            const accNav = navGroups().flatMap(g => g[1]).map(x => x[0]);
            view = 'cashbooks';
            await xlsCashbooks();

            const roleChecks = {};
            for (const [uid, r] of [['uAdm','admin'],['uAcc','accounts'],['uSal','sales'],['uImp','impl']]) {
              myId = uid; isOwner = (r === 'admin');
              roleChecks[r] = { canCb: canCb(), navHasCb: navGroups().flatMap(g => g[1]).some(x => x[0] === 'cashbooks'), blockedText: vCashbooks().includes('Not available') };
            }
            console.log(JSON.stringify({ cb1, accView, accNav, roleChecks, sumSheet: __exported['Summary'], txSheet: __exported['Transactions'] }));
          })();
        `, ctx);
        """
        out = json.loads(run_node(script))
        cb1 = out['cb1']
        self.assertAlmostEqual(cb1['opening'], 100.0)
        self.assertAlmostEqual(cb1['totalIn'], 400.0)
        self.assertAlmostEqual(cb1['totalOut'], 150.0)
        self.assertAlmostEqual(cb1['balance'], 350.0)
        self.assertEqual([r['bal'] for r in cb1['rows']], [500.0, 350.0])
        self.assertEqual([r['by'] for r in cb1['rows']], ['Amina Ali', 'Tariq'])
        self.assertIn('Main Cashbox', out['accView'])
        self.assertIn('Amina Ali', out['accView'])
        self.assertIn('Tariq', out['accView'])
        self.assertIn('cashbooks', out['accNav'])
        self.assertTrue(out['roleChecks']['admin']['canCb'] and out['roleChecks']['admin']['navHasCb'] and not out['roleChecks']['admin']['blockedText'])
        self.assertTrue(out['roleChecks']['accounts']['canCb'] and out['roleChecks']['accounts']['navHasCb'] and not out['roleChecks']['accounts']['blockedText'])
        for denied in ('sales', 'impl'):
            self.assertFalse(out['roleChecks'][denied]['canCb'])
            self.assertFalse(out['roleChecks'][denied]['navHasCb'])
            self.assertTrue(out['roleChecks'][denied]['blockedText'])
        self.assertEqual(out['sumSheet'][0][0], 'Cashbook Ledger')
        self.assertEqual(out['sumSheet'][-1][0], 'TOTAL (OMR)')
        self.assertEqual(out['sumSheet'][-1][6], 850)  # 350 + 500
        self.assertEqual(out['txSheet'][0][5], 'Received / Paid By')
        self.assertEqual(len(out['txSheet']), 3)  # header + 2 rows

    # (n) Live Chrome E2E for Cashbook Ledger + Received By / Paid By auto-fill & statements
    def test_n_cashbook_e2e_browser(self):
        if not os.path.exists(CHROME):
            self.skipTest('Chrome not installed')
        run_dir = tempfile.mkdtemp(prefix='shades_cb_e2e_')
        prof = tempfile.mkdtemp(prefix='shades_cb_prof_')
        port = 8016
        cdp_port = 9241
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen(
            [sys.executable, os.path.join(SERVER_DIR, 'server.py')],
            env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'CBE2E1'},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        chrome = subprocess.Popen(
            [CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
             f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for _ in range(60):
                try:
                    if op.open(f'http://127.0.0.1:{port}/health', timeout=1).read() == b'ok':
                        break
                except OSError:
                    time.sleep(0.1)
            ws_url = None
            for _ in range(50):
                try:
                    ts = json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                    pg = next((t for t in ts if t.get('type') == 'page'), None)
                    if pg and pg.get('webSocketDebuggerUrl'):
                        ws_url = pg['webSocketDebuggerUrl']
                        break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)

            cdp = _CDP(ws_url)
            try:
                cdp.call('Page.enable')
                cdp.call('Runtime.enable')
                cdp.call('Network.enable')
                cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})

                base = f'http://127.0.0.1:{port}'
                cdp.call('Page.navigate', {'url': base + '/setup'})
                cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
                cdp.set_val('input[name=code]', 'CBE2E1')
                cdp.set_val('input[name=name]', 'CB Admin')
                cdp.set_val('input[name=username]', 'cbadmin')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
                cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)

                # 1. Create a Cashbook Ledger under Masters & System -> Cashbook Ledger
                cdp.wait_for("!!document.querySelector('#nav a[href=\"#cashbooks\"]')", 15.0)
                cdp.click('#nav a[href="#cashbooks"]')
                cdp.wait_for("location.hash === '#cashbooks' && !!document.querySelector('#top-cta button[data-act=\"newCb\"]')")
                cdp.click('#top-cta button[data-act="newCb"]')
                cdp.wait_for("!!document.querySelector('#cbform')")
                cdp.set_val('#cbform input[name=name]', 'Main Cashbox')
                cdp.set_val('#cbform select[name=type]', 'Cash')
                cdp.set_val('#cbform input[name=holder]', 'Amina Ali')
                cdp.set_val('#cbform input[name=opening]', '100')
                cdp.set_val('#cbform input[name=notes]', 'Front desk till')
                cdp.click('#cbform button:not([type=button])')
                cdp.wait_for("document.body.innerText.includes('Main Cashbox') && document.body.innerText.includes('Amina Ali')")

                # 2. Book a sale job
                cdp.click('#nav a[href="#sales"]')
                cdp.wait_for("location.hash === '#sales' && !!document.querySelector('#saleform')")
                cdp.set_val('#saleform input[name=job]', '5001')
                cdp.set_val('#saleform input[name=cust]', 'Cashbook Test Client')
                cdp.set_val('#saleform input[name=desc]', 'Custom Wardrobe')
                cdp.set_val('#saleform input[name=sale]', '1000')
                cdp.eval("""(() => {
                    const row = document.querySelector('#stbody tr[data-row]');
                    const amt = row.querySelector('input[name=st_amount]');
                    amt.value = '1000';
                    amt.dispatchEvent(new Event('input', {bubbles:true}));
                })()""")
                cdp.click('#saleform button:not([type=button])')
                cdp.wait_for("document.body.innerText.includes('5001')")

                # 3. Open job 5001, add a cost line, record client receipt with Cashbook auto-fill
                cdp.eval("location.hash = '#job-5001'")
                cdp.wait_for("location.hash === '#job-5001' && !!document.querySelector('button[data-act=\"addLine\"]')")
                cdp.click('.jobtabs [data-k=cost]')
                cdp.click('button[data-act="addLine"][data-k="material"]')
                cdp.wait_for("!!document.querySelector('#lf')")
                cdp.set_val('#lf input[name=desc]', 'Box section 100x50')
                cdp.set_val('#lf input[name=qty]', '10')
                cdp.set_val('#lf input[name=rate]', '20')
                cdp.click('#lf button:not([type=button])')
                cdp.wait_for("document.body.innerText.includes('Box section 100x50') && !!document.querySelector('button[data-act=\"reqForJob\"]')")

                # Record client receipt -> select Main Cashbox -> verify Received by auto-fills 'Amina Ali'
                cdp.click('.jobtabs [data-k=receipts]')
                cdp.click('button[data-act="recv"]')
                cdp.wait_for("!!document.querySelector('#rcf')")
                cb_id = cdp.eval("""(() => {
                    const sel = document.querySelector('#rcf select[name=cashbookId]');
                    const opt = [...sel.options].find(o => o.textContent.includes('Main Cashbox'));
                    sel.value = opt.value;
                    sel.dispatchEvent(new Event('change', {bubbles:true}));
                    return opt.value;
                })()""")
                self.assertTrue(cb_id)
                self.assertEqual(cdp.eval("document.querySelector('#rcf input[name=receivedByName]').value"), 'Amina Ali')
                cdp.click('#rcf button:not([type=button])')
                cdp.wait_for("document.body.innerText.includes('Main Cashbox · Amina Ali')")

                # 4. Raise payment request and confirm payment with #pcashbook -> auto-fill #ppaidby
                cdp.click('button[data-act="reqForJob"]')
                cdp.wait_for("location.hash === '#newrequest' && !!document.querySelector('input[data-req]')")
                cdp.eval("""(() => {
                    const chk = document.querySelector('input[data-req]');
                    chk.click();
                })()""")
                cdp.wait_for("document.querySelector('#reqtotal').textContent.includes('1 lines')")
                cdp.click('button[data-act="sendRequest"]')
                cdp.wait_for("location.hash.startsWith('#pr-') && !!document.querySelector('#pcashbook')")
                cdp.click('button[data-act="payAll"]')
                cdp.wait_for("document.querySelector('input[data-payamt]')?.value !== ''")
                cdp.eval("""(() => {
                    const sel = document.querySelector('#pcashbook');
                    const opt = [...sel.options].find(o => o.textContent.includes('Main Cashbox'));
                    sel.value = opt.value;
                    sel.dispatchEvent(new Event('change', {bubbles:true}));
                })()""")
                self.assertEqual(cdp.eval("document.querySelector('#ppaidby').value"), 'Amina Ali')
                cdp.click('button[data-act="confirmPay"]')
                cdp.wait_for("document.querySelector('button[data-act=\"confirmPay\"]').dataset.sure === '1'")
                cdp.click('button[data-act="confirmPay"]')
                cdp.wait_for("document.body.innerText.includes('Paid') && !document.querySelector('#pcashbook')")

                # 5. Open Receipts -> Approved sub-tab to verify Cashbook + Received by column
                cdp.click('#nav a[href="#receipts"]')
                cdp.wait_for("location.hash === '#receipts' && !!document.querySelector('button[data-seg=\"recTab\"][data-k=\"approved\"]')")
                cdp.click('button[data-seg="recTab"][data-k="approved"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Main Cashbox') && document.querySelector('#main').innerText.includes('Amina Ali')")

                # 6. Open Cashbook Ledger, verify totals & expand ledger statement
                cdp.click('#nav a[href="#cashbooks"]')
                cdp.wait_for("location.hash === '#cashbooks' && !!document.querySelector('tr[data-cb]') && document.body.innerText.includes('Main Cashbox')")
                cdp.eval("document.querySelector('tr[data-cb]').click()")
                cdp.wait_for("!!document.querySelector('tr.detail .ledger') && document.body.innerText.includes('Client Receipt') && document.body.innerText.includes('Supplier Payment')")
                ledger_txt = cdp.eval("document.querySelector('tr.detail .ledger').innerText")
                self.assertIn('Opening 100', ledger_txt)
                self.assertIn('In 1,000', ledger_txt)
                self.assertIn('Out 210', ledger_txt)  # 200 + 5% VAT
                self.assertIn('Balance 890', ledger_txt)
                self.assertIn('Amina Ali', ledger_txt)

                self.assertEqual(cdp.http_errors, [])
                self.assertEqual(cdp.page_errors, [])
                self.assertEqual(cdp.console_errors, [])
            finally:
                cdp.close()
        finally:
            chrome.terminate()
            chrome.wait()
            srv.terminate()
            srv.wait()
            shutil.rmtree(prof, ignore_errors=True)
            shutil.rmtree(run_dir, ignore_errors=True)

    # (o) CRM-native Cash Flow (#cash), zero rolling forecast horizon, xlsCash, and live Chrome tabs/KPIs
    def test_o_crm_cashflow_and_no_forecast_horizon(self):
        with open(CORE_JS, encoding='utf-8') as fh:
            core_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'views.js'), encoding='utf-8') as fh:
            views_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'refresh.js'), encoding='utf-8') as fh:
            refresh_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'actions.js'), encoding='utf-8') as fh:
            actions_src = refresh_src + '\n' + fh.read()
        with open(os.path.join(ROOT, 'app', 'index.html'), encoding='utf-8') as fh:
            index_html = fh.read()

        forbidden = [
            'Rolling cash flow',
            'Payments overdue or undated',
            'left out unless included',
            'cashItems',
            'F.horizon',
            'F.overdue',
        ]
        for label, content in [('core.js', core_src), ('views.js', views_src), ('actions.js', actions_src), ('index.html', index_html)]:
            for marker in forbidden:
                self.assertNotIn(marker, content, f'Legacy forecast marker {marker!r} still present in {label}')

        script = """
        const vm = require('vm');
        const stubEl = () => ({ innerHTML:'', textContent:'', hidden:false, dataset:{}, style:{}, value:'', classList:{toggle(){},add(){},remove(){},contains(){return false}}, querySelector:()=>null, querySelectorAll:()=>[], appendChild(){}, remove(){} });
        const exported = {};
        const ctx = vm.createContext({
          console, Date, Math, Object, Array, Map, Set, String, Number, Boolean, JSON, Intl, Promise, Error, RegExp,
          document: { querySelector:()=>stubEl(), querySelectorAll:()=>[], getElementById:()=>stubEl(), activeElement:null, body:stubEl(), documentElement:stubEl(), head:stubEl(), addEventListener(){}, createElement:()=>stubEl() },
          window: { addEventListener(){}, location:{hash:'#cash'}, XLSX: { utils: { book_new:()=>({}), aoa_to_sheet:(r)=>({rows:r}), book_append_sheet:(wb,ws,n)=>{exported[n]=ws.rows} }, write:()=>new Uint8Array([1,2,3]) } },
          location: { hash:'#cash' },
          localStorage: { getItem:()=>null, setItem(){} },
          matchMedia: ()=>({ matches:false }),
          requestAnimationFrame: ()=>{}, cancelAnimationFrame: ()=>{}, setInterval: ()=>{}, setTimeout: ()=>{}, clearTimeout: ()=>{}, clearInterval: ()=>{},
          scrollTo: ()=>{}, encodeURIComponent, decodeURIComponent, isFinite, isNaN,
          claude: { use: async (n) => n === 'downloads' ? { save: async () => {} } : null },
        });
        ctx.XLSX = ctx.window.XLSX;
        vm.runInContext(""" + json.dumps(core_src + '\n' + views_src + '\n' + actions_src) + """, ctx);
        ctx.__exported = exported;
        vm.runInContext(`
          (async () => {
            S.settings = { currency: 'OMR' };
            S.roles = { uAdm:{role:'admin'} };
            myId = 'uAdm'; myName = 'Admin'; isOwner = true;
            S.cash = { opening: { _id:'opening', amount:500 } };
            S.cashbooks = { 'CB-1': { _id:'CB-1', name:'Main Cashbox', type:'Cash', holder:'Amina Ali', opening:0 } };
            S.jobs = {
              'J1': { _id:'J1', job:'J1', cust:'Alpha LLC', sale:1050, bookedAt:'2026-03-01T09:00:00Z', costingDoneAt:'2026-03-01T12:00:00Z', jobCategory:'Residential', saleChannel:'standard' },
              'J2': { _id:'J2', job:'J2', cust:'Beta Events', sale:2100, bookedAt:'2026-03-02T09:00:00Z', costingDoneAt:'2026-03-02T12:00:00Z', closed:true, closedAt:'2026-03-06T12:00:00Z', jobCategory:'Events', saleChannel:'commercial_admin' },
              'GEN': { _id:'GEN', job:'GEN', cust:'General Overhead', sale:0 }
            };
            S.stages = {
              'S1': { _id:'S1', job:'J1', stage:'Advance', amount:1050, receivedAmt:400, receivedDate:'2026-03-01', due:'2025-01-01', gate:'advance', cashbookId:'CB-1', cashbookName:'Main Cashbox', receivedByName:'Amina Ali' },
              'S2': { _id:'S2', job:'J2', stage:'Full', amount:2100, receivedAmt:2100, receivedDate:'2026-03-05', gate:'completion' }
            };
            S.costs = {
              'C1': { _id:'C1', job:'J1', cat:'Iron / MS', element:'fab', desc:'Ply', supplier:'Timber Co', ex:500, vat:25, total:525 },
              'C2': { _id:'C2', job:'J2', cat:'Commission', element:'other', desc:'Rigging', supplier:'Stage Co', ex:761.905, vat:38.095, total:800 },
              'CG': { _id:'CG', job:'GEN', cat:'Food and Fuel', element:'other', desc:'Fuel', ex:100, vat:0, total:100 }
            };
            S.requests = {
              'PR-1': { _id:'PR-1', no:'PR-1', at:'2026-03-01T14:00:00Z', lines:[{ costId:'C1', job:'J1', desc:'Ply', supplier:'Timber Co', amount:525 }] }
            };
            S.payments = {
              'P1': { _id:'P1', job:'J1', costId:'C1', requestId:'PR-1', supplier:'Timber Co', desc:'Ply', amount:200, date:'2026-03-02', method:'Cash', cashbookId:'CB-1', cashbookName:'Main Cashbox', paidByName:'Tariq' },
              'P2': { _id:'P2', job:'J2', costId:'C2', supplier:'Stage Co', desc:'Rigging', amount:800, date:'2026-03-06', method:'Bank Transfer' },
              'PG': { _id:'PG', job:'GEN', costId:'CG', desc:'Fuel', amount:100, date:'2026-03-07', method:'Cash' }
            };
            IX = null;
            F.cashTab = 'jobs'; F.cashStat = 'all'; F.chan = 'all'; F.cat = 'all'; F.period = 'all'; F.from = ''; F.to = '';
            const allRows = cashJobRows();
            const allTot = crmCashTotals(allRows);
            const allMv = crmCashMovements(allRows);
            const htmlJobs = vCash();
            F.cashTab = 'ledger';
            const htmlLedger = vCash();
            await xlsCash();
            F.cashTab = 'jobs'; F.cashStat = 'open';
            const openRows = cashJobRows();
            const openTot = crmCashTotals(openRows);
            F.cashStat = 'closed';
            const closedRows = cashJobRows();
            const closedTot = crmCashTotals(closedRows);
            console.log(JSON.stringify({
              allJobIds: allRows.map(r => r.j.job),
              allTot,
              mvCount: allMv.rows.length,
              mvClose: allMv.close,
              mvLastBal: allMv.rows[allMv.rows.length - 1].bal,
              htmlJobs, htmlLedger,
              openJobIds: openRows.map(r => r.j.job),
              openTot,
              closedJobIds: closedRows.map(r => r.j.job),
              closedTot,
              sheetJobs: __exported['Job cash flow'],
              sheetMoves: __exported['Cash movements'],
            }));
          })();
        `, ctx);
        """
        out = json.loads(run_node(script))
        self.assertEqual(set(out['allJobIds']), {'J1', 'J2', 'GEN'})
        t = out['allTot']['T']
        self.assertAlmostEqual(t['sale'], 3150.0)
        self.assertAlmostEqual(t['net'], 3000.0)
        self.assertAlmostEqual(t['received'], 2500.0)
        self.assertAlmostEqual(t['receivable'], 650.0)
        self.assertAlmostEqual(t['paid'], 1100.0)
        self.assertAlmostEqual(t['payable'], 325.0)
        self.assertAlmostEqual(out['allTot']['od'], 650.0)
        self.assertAlmostEqual(out['allTot']['pend'], 325.0)
        self.assertAlmostEqual(out['allTot']['actualCash'], 1900.0)
        self.assertAlmostEqual(out['allTot']['projectedCash'], 2225.0)
        self.assertEqual(out['mvCount'], 5)
        self.assertAlmostEqual(out['mvClose'], 1900.0)
        self.assertAlmostEqual(out['mvLastBal'], 1900.0)
        self.assertIn('Live CRM cash flow (OMR)', out['htmlJobs'])
        self.assertIn('Net CRM cash (OMR)', out['htmlJobs'])
        self.assertIn('Main Cashbox', out['htmlLedger'])
        self.assertIn('by Amina Ali', out['htmlLedger'])
        self.assertIn('by Tariq', out['htmlLedger'])
        self.assertEqual(set(out['openJobIds']), {'J1', 'GEN'})
        self.assertAlmostEqual(out['openTot']['actualCash'], 600.0)
        self.assertEqual(out['closedJobIds'], ['J2'])
        self.assertAlmostEqual(out['closedTot']['T']['sale'], 2100.0)
        # Excel export checks
        self.assertEqual(out['sheetJobs'][0][0], 'Job')
        tot_row = next(r for r in out['sheetJobs'] if r and str(r[0]).startswith('TOTAL'))
        self.assertEqual(tot_row[5:11], [3150, 2500, 650, 1100, 325, 1400])
        self.assertEqual(out['sheetMoves'][0][0], 'Date')
        self.assertEqual(out['sheetMoves'][1][5], 500)
        self.assertEqual(out['sheetMoves'][-1][5], 1900)

        if not os.path.exists(CHROME):
            return
        run_dir = tempfile.mkdtemp(prefix='shades_cash_e2e_')
        prof = tempfile.mkdtemp(prefix='shades_cash_prof_')
        port = 8017
        cdp_port = 9242
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen(
            [sys.executable, os.path.join(SERVER_DIR, 'server.py')],
            env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'CASHE2E'},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        chrome = subprocess.Popen(
            [CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
             f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for _ in range(60):
                try:
                    if op.open(f'http://127.0.0.1:{port}/health', timeout=1).read() == b'ok':
                        break
                except OSError:
                    time.sleep(0.1)
            ws_url = None
            for _ in range(50):
                try:
                    ts = json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                    pg = next((t for t in ts if t.get('type') == 'page'), None)
                    if pg and pg.get('webSocketDebuggerUrl'):
                        ws_url = pg['webSocketDebuggerUrl']
                        break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)

            cdp = _CDP(ws_url)
            try:
                cdp.call('Page.enable')
                cdp.call('Runtime.enable')
                cdp.call('Network.enable')
                cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})

                base = f'http://127.0.0.1:{port}'
                cdp.call('Page.navigate', {'url': base + '/setup'})
                cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
                cdp.set_val('input[name=code]', 'CASHE2E')
                cdp.set_val('input[name=name]', 'Cash Admin')
                cdp.set_val('input[name=username]', 'cashadmin')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
                cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)

                # Seed one open job (6001) and one closed job (6002) via /api/write
                seeded = cdp.eval("""(async () => {
                    const w = async (path, data) => {
                        const r = await fetch('/api/write', {
                            method:'POST',
                            headers:{'Content-Type':'application/json', 'X-CRM':'1'},
                            body: JSON.stringify({op:'set', path, data}),
                        });
                        if (!r.ok) throw new Error('write failed ' + path + ': ' + r.status);
                    };
                    await w('jobs/6001', { job:'6001', cust:'Open Kitchen Client', sale:1000, bookedAt:'2026-03-01T09:00:00Z', costingDoneAt:'2026-03-01T12:00:00Z', jobCategory:'Residential', saleChannel:'standard', items:[{product:'Pergola',category:'fab',variation:'4x3 m',qty:1,rate:1000,amount:1000}] });
                    await w('stages/6001-1', { job:'6001', stage:'Advance', amount:1000, receivedAmt:400, receivedDate:'2026-03-02', gate:'advance', receivedByName:'Amina Ali' });
                    await w('costs/C-6001', { job:'6001', element:'fab', cat:'Iron / MS', desc:'Ply 6001', ex:200, vat:10, total:210 });
                    await w('payments/P-6001', { job:'6001', costId:'C-6001', desc:'Ply 6001', amount:100, date:'2026-03-03', method:'Cash', paidByName:'Tariq' });
                    await w('jobs/6002', { job:'6002', cust:'Closed Event Client', sale:500, bookedAt:'2026-02-01T09:00:00Z', costingDoneAt:'2026-02-01T12:00:00Z', deliveredAt:'2026-02-10T10:00:00Z', installedAt:'2026-02-12T10:00:00Z', closed:true, closedAt:'2026-02-15T10:00:00Z', jobCategory:'Events', saleChannel:'commercial_admin', items:[{product:'TV Trolly',variation:'Standard',qty:1,rate:500,amount:500}] });
                    await w('stages/6002-1', { job:'6002', stage:'Full', amount:500, receivedAmt:500, receivedDate:'2026-02-05', gate:'completion' });
                    return true;
                })()""")
                self.assertTrue(seeded)

                # Navigate to #cash and save Opening cash = 300 via #cashform
                cdp.click('#nav a[href="#cash"]')
                cdp.wait_for("location.hash === '#cash' && !!document.querySelector('#cashform') && document.body.innerText.includes('Open Kitchen Client')")
                cdp.set_val('#cashform input[name=amount]', '300')
                cdp.click('#cashform button')
                cdp.wait_for("document.body.innerText.includes('1,100')")

                all_kpis = cdp.eval("[...document.querySelectorAll('.kpis .kpi')].map(k => k.innerText)")
                all_txt = cdp.eval("document.querySelector('#main').innerText")
                for marker in ('Rolling cash flow', 'Payments overdue or undated', 'left out unless included', '60 days', '90 days'):
                    self.assertNotIn(marker, all_txt)
                self.assertFalse(cdp.eval("!!document.querySelector('[data-seg=\"horizon\"], [data-filter=\"overdue\"]')"))
                self.assertTrue(any('1,500' in k for k in all_kpis), all_kpis)
                self.assertTrue(any('900' in k for k in all_kpis), all_kpis)
                self.assertTrue(any('600' in k for k in all_kpis), all_kpis)
                self.assertTrue(any('100' in k for k in all_kpis), all_kpis)
                self.assertTrue(any('110' in k for k in all_kpis), all_kpis)
                self.assertTrue(any('1,100' in k for k in all_kpis), all_kpis)
                self.assertIn('Total (2) · OMR', all_txt)

                # Switch cashStat -> Open jobs
                cdp.click('button[data-seg="cashStat"][data-k="open"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Open Kitchen Client') && !document.querySelector('#main').innerText.includes('Closed Event Client')")
                open_kpis = cdp.eval("[...document.querySelectorAll('.kpis .kpi')].map(k => k.innerText)")
                self.assertTrue(any('1,000' in k for k in open_kpis), open_kpis)

                # Switch cashStat -> Closed
                cdp.click('button[data-seg="cashStat"][data-k="closed"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Closed Event Client') && !document.querySelector('#main').innerText.includes('Open Kitchen Client')")
                closed_kpis = cdp.eval("[...document.querySelectorAll('.kpis .kpi')].map(k => k.innerText)")
                self.assertTrue(any('500' in k for k in closed_kpis), closed_kpis)

                # Switch back to All jobs and Cash movements tab
                cdp.click('button[data-seg="cashStat"][data-k="all"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Open Kitchen Client') && document.querySelector('#main').innerText.includes('Closed Event Client')")
                cdp.click('button[data-seg="cashTab"][data-k="ledger"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Opening cash') && document.querySelector('#main').innerText.includes('by Amina Ali') && document.querySelector('#main').innerText.includes('by Tariq')")

                self.assertEqual(cdp.http_errors, [])
                self.assertEqual(cdp.page_errors, [])
                self.assertEqual(cdp.console_errors, [])
            finally:
                cdp.close()
        finally:
            chrome.terminate()
            chrome.wait()
            srv.terminate()
            srv.wait()
            shutil.rmtree(prof, ignore_errors=True)
            shutil.rmtree(run_dir, ignore_errors=True)

    # (p) Receipts 3-tab approval + job filter + 30-row pagination
    def test_p_receipts_tabs_and_pagination(self):
        with open(CORE_JS, encoding='utf-8') as fh:
            core_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'views.js'), encoding='utf-8') as fh:
            views_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'refresh.js'), encoding='utf-8') as fh:
            refresh_src = fh.read()
        with open(os.path.join(ROOT, 'app', 'src', 'actions.js'), encoding='utf-8') as fh:
            actions_src = refresh_src + '\n' + fh.read()

        script = """
        const vm = require('vm');
        const stubEl = () => ({ innerHTML:'', textContent:'', hidden:false, dataset:{}, style:{}, value:'', classList:{toggle(){},add(){},remove(){},contains(){return false}}, querySelector:()=>null, querySelectorAll:()=>[], appendChild(){}, remove(){} });
        const ctx = vm.createContext({
          console, Date, Math, Object, Array, Map, Set, String, Number, Boolean, JSON, Intl, Promise, Error, RegExp,
          document: { querySelector:()=>stubEl(), querySelectorAll:()=>[], getElementById:()=>stubEl(), activeElement:null, body:stubEl(), documentElement:stubEl(), head:stubEl(), addEventListener(){}, createElement:()=>stubEl() },
          window: { addEventListener(){}, location:{hash:'#receipts'} },
          location: { hash:'#receipts' },
          localStorage: { getItem:()=>null, setItem(){} },
          matchMedia: ()=>({ matches:false }),
          requestAnimationFrame: ()=>{}, cancelAnimationFrame: ()=>{}, setInterval: ()=>{}, setTimeout: ()=>{}, clearTimeout: ()=>{}, clearInterval: ()=>{},
          scrollTo: ()=>{}, encodeURIComponent, decodeURIComponent, isFinite, isNaN,
          claude: { use: async () => null },
        });
        vm.runInContext(""" + json.dumps(core_src + '\n' + views_src + '\n' + actions_src) + """, ctx);
        vm.runInContext(`
          S.settings = { currency: 'OMR' };
          S.roles = { uAdm:{role:'admin'}, uAcc:{role:'accounts'}, uSal:{role:'sales'}, uImp:{role:'impl'} };
          Object.assign(names, { uAdm:'Admin', uAcc:'Acct', uSal:'Sales', uImp:'Impl' });
          S.cashbooks = { 'CB-1': { _id:'CB-1', name:'Main Till', type:'Cash', holder:'Amina', opening:0 } };
          S.jobs = {}; S.stages = {}; S.receipts = {}; S.costs = {}; S.payments = {}; S.requests = {};
          for (let i = 1; i <= 35; i++) {
            const jid = String(7000 + i);
            S.jobs[jid] = { _id:jid, job:jid, cust:'Client ' + i, sale:1000, bookedAt:'2026-03-01T00:00:00Z' };
            S.stages[jid + '-1'] = { _id:jid + '-1', job:jid, stage:'Advance', amount:1000, receivedAmt:(i === 35 ? 250 : 0), receivedDate:(i === 35 ? '2026-03-05' : null), due:'2026-03-10', gate:'advance' };
            S.receipts['RP-' + jid] = { _id:'RP-' + jid, job:jid, stageId:jid + '-1', stage:'Advance', cust:'Client ' + i, amount:100, date:'2026-03-08', postedAt:'2026-03-08T10:00:00Z', postedById:'uSal', postedByName:'Sales', postedByRole:'sales', status:'pending' };
            S.receipts['RA-' + jid] = { _id:'RA-' + jid, job:jid, stageId:jid + '-1', stage:'Advance', cust:'Client ' + i, amount:50, date:'2026-03-06', approvedAt:'2026-03-06T12:00:00Z', approvedById:'uAcc', approvedByName:'Acct', status:'approved', cashbookName:'Main Till', receivedByName:'Amina' };
          }
          IX = null;
          const navCheck = {};
          for (const [uid, r] of [['uAdm','admin'],['uAcc','accounts'],['uSal','sales'],['uImp','impl']]) {
            myId = uid; isOwner = (r === 'admin');
            navCheck[r] = navGroups().flatMap(g => g[1]).some(x => x[0] === 'receipts');
          }
          const tabChecks = {};
          canWrite = true;
          for (const [uid, r] of [['uSal','sales'],['uAcc','accounts']]) {
            myId = uid; isOwner = false;
            for (const tab of ['open','posted','approved']) {
              F.recTab = tab; Q.recJob = ''; recPage = 0;
              const p0 = receiptsTable();
              recPage = 1;
              const p1 = receiptsTable();
              Q.recJob = '7005'; recPage = 0;
              const filt = receiptsTable();
              const dataRows = h => (h.split('<tbody>')[1] || '').split('<tr>').length + (h.split('<tbody>')[1] || '').split('<tr ').length - 2 - (h.match(/id="rf-/g) || []).length;
              tabChecks[r + '_' + tab] = {
                p0Rows: dataRows(p0),
                p1Rows: dataRows(p1),
                p0HasPager: p0.includes('Page 1 of 2') && p0.includes('Showing 1\\u201330'),
                p1HasPager: p1.includes('Page 2 of 2') && p1.includes('Showing 31\\u2013'),
                hasPostBtn: p0.includes('Post receipt'),
                hasRecBtn: p0.includes('Record receipt'),
                hasApproveBtn: p0.includes('data-act="approveRec"'),
                hasPendChip: p0.includes('Pending approval'),
                filtHas7005: filt.includes('7005') && !filt.includes('7004') && !filt.includes('7006'),
              };
            }
          }
          console.log(JSON.stringify({ navCheck, tabChecks }));
        `, ctx);
        """
        out = json.loads(run_node(script))
        for r in ('admin', 'accounts', 'sales', 'impl'):
            self.assertTrue(out['navCheck'][r], f'{r} missing #receipts in navGroups')

        # All 3 sub-tabs paginate cleanly at 30 rows per page + job filter narrows to 7005
        for role_key in ('sales', 'accounts'):
            for tab in ('open', 'posted', 'approved'):
                tc = out['tabChecks'][f'{role_key}_{tab}']
                self.assertTrue(tc['p0HasPager'], (role_key, tab, tc))
                self.assertTrue(tc['p1HasPager'], (role_key, tab, tc))
                self.assertLessEqual(tc['p0Rows'], 31, (role_key, tab, tc))  # <=30 data rows + optional total row
                self.assertGreaterEqual(tc['p0Rows'], 30, (role_key, tab, tc))
                self.assertTrue(tc['filtHas7005'], (role_key, tab, tc))
        self.assertTrue(out['tabChecks']['sales_open']['hasPostBtn'])
        self.assertFalse(out['tabChecks']['sales_open']['hasRecBtn'])
        self.assertFalse(out['tabChecks']['sales_posted']['hasApproveBtn'])
        self.assertTrue(out['tabChecks']['sales_posted']['hasPendChip'])
        self.assertTrue(out['tabChecks']['accounts_open']['hasRecBtn'])
        self.assertTrue(out['tabChecks']['accounts_posted']['hasApproveBtn'])

        if not os.path.exists(CHROME):
            return
        run_dir = tempfile.mkdtemp(prefix='shades_rec_e2e_')
        prof = tempfile.mkdtemp(prefix='shades_rec_prof_')
        port = 8018
        cdp_port = 9243
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen(
            [sys.executable, os.path.join(SERVER_DIR, 'server.py')],
            env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'RECE2E'},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        chrome = subprocess.Popen(
            [CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
             f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for _ in range(60):
                try:
                    if op.open(f'http://127.0.0.1:{port}/health', timeout=1).read() == b'ok':
                        break
                except OSError:
                    time.sleep(0.1)
            ws_url = None
            for _ in range(50):
                try:
                    ts = json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                    pg = next((t for t in ts if t.get('type') == 'page'), None)
                    if pg and pg.get('webSocketDebuggerUrl'):
                        ws_url = pg['webSocketDebuggerUrl']
                        break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)

            cdp = _CDP(ws_url)
            try:
                cdp.call('Page.enable')
                cdp.call('Runtime.enable')
                cdp.call('Network.enable')
                cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})

                base = f'http://127.0.0.1:{port}'
                cdp.call('Page.navigate', {'url': base + '/setup'})
                cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
                cdp.set_val('input[name=code]', 'RECE2E')
                cdp.set_val('input[name=name]', 'Rep Admin')
                cdp.set_val('input[name=username]', 'repadmin')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
                cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)

                # Create a Sales user on /users and seed job 7101 + stage 7101-1
                cdp.call('Page.navigate', {'url': base + '/users'})
                cdp.wait_for("!!document.querySelector('form[action=\"/users\"]')")
                created = cdp.eval("""(async () => {
                    const csrf = document.querySelector('form[action="/users"] input[name=csrf]').value;
                    for (const [name, username, role] of [['Rep Sales','repsales','sales']]) {
                        const r = await fetch('/users', {
                            method:'POST',
                            headers:{'Content-Type':'application/x-www-form-urlencoded'},
                            body: new URLSearchParams({csrf, do:'add', name, username, password:'password-123', role}).toString(),
                        });
                        if (!r.ok) throw new Error('add user failed: ' + r.status);
                    }
                    const w = async (path, data) => {
                        const r = await fetch('/api/write', {
                            method:'POST',
                            headers:{'Content-Type':'application/json', 'X-CRM':'1'},
                            body: JSON.stringify({op:'set', path, data}),
                        });
                        if (!r.ok) throw new Error('write failed: ' + r.status);
                    };
                    await w('jobs/7101', { job:'7101', cust:'Approval Client', sale:600, bookedAt:'2026-03-10T09:00:00Z', costingDoneAt:'2026-03-10T10:00:00Z', jobCategory:'Residential', saleChannel:'standard', items:[{product:'Pergola',category:'fab',variation:'3x3 m',qty:1,rate:600,amount:600}] });
                    await w('stages/7101-1', { job:'7101', stage:'Advance', amount:600, receivedAmt:0, gate:'advance' });
                    return true;
                })()""")
                self.assertTrue(created)

                # 1. Sign in as Sales -> post receipt on #receipts, verify Job filter & Pending approval tab
                cdp.call('Page.navigate', {'url': base + '/'})
                cdp.wait_for("!!document.querySelector('#signout')")
                cdp.click('#signout')
                cdp.wait_for("location.pathname === '/login'")
                cdp.http_errors[:] = [e for e in cdp.http_errors if not (e.startswith('401 ') and '/api/sync' in e)]
                self.assertEqual(cdp.http_errors, [])
                cdp.set_val('input[name=username]', 'repsales')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/login\"]').submit()")
                cdp.wait_for("!!document.querySelector('#nav a[href=\"#receipts\"]')", 15.0)

                cdp.click('#nav a[href="#receipts"]')
                cdp.wait_for("location.hash === '#receipts' && !!document.querySelector('button[data-act=\"recv\"]') && !!document.querySelector('input[data-q=\"recJob\"]')")
                self.assertEqual(cdp.eval("document.querySelector('button[data-act=\"recv\"]').textContent.trim()"), 'Post receipt')
                cdp.click('button[data-act="recv"]')
                cdp.wait_for("!!document.querySelector('#rcf')")
                cdp.set_val('#rcf input[name=amount]', '250')
                cdp.click('#rcf button:not([type=button])')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Pending approval: 250')")

                # Filter by Job #7101 and check Posted by Sales / Implementation tab
                cdp.set_val('input[data-q="recJob"]', '7101')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Approval Client')")
                cdp.click('button[data-seg="recTab"][data-k="posted"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('Pending approval') && document.querySelector('#main').innerText.includes('250')")
                self.assertFalse(cdp.eval("!!document.querySelector('button[data-act=\"approveRec\"]')"))

                # 2. Sign in as Admin -> Approve on Posted tab -> Verify in Approved tab
                cdp.click('#signout')
                cdp.wait_for("location.pathname === '/login'")
                cdp.http_errors[:] = [e for e in cdp.http_errors if not (e.startswith('401 ') and '/api/sync' in e)]
                self.assertEqual(cdp.http_errors, [])
                cdp.set_val('input[name=username]', 'repadmin')
                cdp.set_val('input[name=password]', 'password-123')
                cdp.eval("document.querySelector('form[action=\"/login\"]').submit()")
                cdp.wait_for("!!document.querySelector('#nav a[href=\"#receipts\"]')", 15.0)
                cdp.click('#nav a[href="#receipts"]')
                cdp.wait_for("location.hash === '#receipts' && !!document.querySelector('button[data-seg=\"recTab\"][data-k=\"posted\"]')")
                cdp.click('button[data-seg="recTab"][data-k="posted"]')
                cdp.wait_for("!!document.querySelector('button[data-act=\"approveRec\"]')")
                cdp.click('button[data-act="approveRec"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('No receipts pending approval')")
                cdp.click('button[data-seg="recTab"][data-k="approved"]')
                cdp.wait_for("document.querySelector('#main').innerText.includes('7101') && document.querySelector('#main').innerText.includes('250') && document.querySelector('#main').innerText.includes('Rep Admin')")

                self.assertEqual(cdp.http_errors, [])
                self.assertEqual(cdp.page_errors, [])
                self.assertEqual(cdp.console_errors, [])
            finally:
                cdp.close()
        finally:
            chrome.terminate()
            chrome.wait()
            srv.terminate()
            srv.wait()
            shutil.rmtree(prof, ignore_errors=True)
            shutil.rmtree(run_dir, ignore_errors=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
