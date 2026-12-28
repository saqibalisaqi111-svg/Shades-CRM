"""Regression tests for the findings of the December 2026 audit (AUDIT-REPORT.md). Run: python tests/test_audit_fixes.py"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_properties import CHROME, ROOT, _CDP  # noqa: E402  (also puts server/ on sys.path)
import server as srv  # noqa: E402
from store import Store  # noqa: E402

NOW = '2026-01-05T08:00:00Z'
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class Quiet(srv.Handler):
    def log_message(self, *args):
        pass


class Base(unittest.TestCase):
    """A real server on a throwaway database with one user per role."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='shades_fix_')
        self._saved = (srv.store, srv.APP_HTML)
        self.db_path = os.path.join(self.tmp, 'crm.sqlite')
        srv.store = self.store = Store(self.db_path)
        self.users = {'admin': self.store.add_user('owner', 'Owner', 'password-123', True)}
        for role in ('sales', 'impl', 'accounts'):
            uid = self.store.add_user('u_' + role, role, 'password-123')
            self.store.write(self.users['admin'], 'set', 'roles/' + uid, {'role': role})
            self.users[role] = uid
        self.tokens = {r: self.store.new_session(u) for r, u in self.users.items()}
        self.httpd = srv.ThreadingHTTPServer(('127.0.0.1', 0), Quiet)
        self.httpd.daemon_threads = True
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.httpd.server_address[1]}'

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.store.db.close()
        srv.store, srv.APP_HTML = self._saved
        shutil.rmtree(self.tmp, ignore_errors=True)

    def put(self, path, doc):
        self.store.write(self.users['admin'], 'set', path, doc)

    def call(self, role, path, body=None):
        headers = {'Cookie': 'crm=' + self.tokens[role]}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers.update({'Content-Type': 'application/json', 'X-CRM': '1'})
        try:
            with OPENER.open(urllib.request.Request(self.base + path, data, headers), timeout=20) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if r.headers['Content-Type'].startswith('application/json') else raw), r.headers
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw), e.headers
            except ValueError:
                return e.code, raw, e.headers

    def write(self, role, op, path, data=None):
        return self.call(role, '/api/write', {'op': op, 'path': path, 'data': data})[0]

    def batch(self, role, writes):
        return self.call(role, '/api/batch', {'writes': writes})[0]

    def reopened(self):
        """What a freshly started server would read from disk."""
        other = Store(self.db_path)
        self.addCleanup(other.db.close)
        return other


class Takeover(Base):
    """C1: stored text must never run as script."""

    def test_page_refuses_inline_event_handlers(self):
        csp = self.call('admin', '/')[2]['Content-Security-Policy']
        self.assertIn("script-src-attr 'none'", csp)

    def test_server_rejects_html_in_revision_number_cashbook_type_and_poster_role(self):
        self.put('jobs/J1', {'job': 'J1', 'sale': 10, 'bookedAt': NOW})
        bad = '<img src=x onerror=1>'
        self.assertEqual(self.write('impl', 'update', 'jobs/J1', {'costRevs': [{'no': bad}]}), 403)
        self.assertEqual(self.write('impl', 'update', 'jobs/J1', {'costRevs': [{'no': 1, 'reason': 'r'}]}), 200)
        self.assertEqual(self.write('accounts', 'set', 'cashbooks/c1', {'name': 'x', 'type': bad}), 403)
        self.assertEqual(self.write('accounts', 'set', 'cashbooks/c1', {'name': 'x', 'type': 'Bank'}), 200)
        self.put('stages/S1', {'job': 'J1', 'amount': 10})
        receipt = {'job': 'J1', 'stageId': 'S1', 'amount': 1, 'status': 'pending', 'postedByRole': bad}
        self.assertEqual(self.write('accounts', 'set', 'receipts/r1', receipt), 403)


class AllOrNothing(Base):
    """H1: a receipt is saved completely or not at all, and never twice."""

    def setUp(self):
        super().setUp()
        self.put('jobs/J1', {'job': 'J1', 'cust': 'C', 'sale': 1000, 'bookedAt': NOW, 'tally': 1000})
        self.put('stages/S1', {'job': 'J1', 'stage': 'Advance', 'amount': 1000, 'receivedAmt': 0, 'gate': 'advance'})
        self.put('receipts/R1', {'job': 'J1', 'stageId': 'S1', 'stage': 'Advance', 'amount': 300, 'date': '2026-01-04', 'status': 'pending'})

    def approval(self, seen=0):
        return [
            {'op': 'update', 'path': 'stages/S1', 'expect': {'receivedAmt': seen}, 'data': {'receivedAmt': seen + 300}},
            {'op': 'update', 'path': 'jobs/J1', 'data': {'tally': 700 - seen}},
            {'op': 'update', 'path': 'receipts/R1', 'expect': {'status': 'pending'}, 'data': {'status': 'approved'}},
        ]

    def test_one_refused_write_undoes_the_others(self):
        writes = self.approval()
        writes[2]['data'] = {'status': 'approved', 'amount': 999}  # Accounts may not change the amount
        rev = self.store.rev()
        self.assertEqual(self.batch('accounts', writes), 403)
        for store in (self.store, self.reopened()):
            self.assertEqual(store.get('stages/S1')['receivedAmt'], 0)
            self.assertEqual(store.get('jobs/J1')['tally'], 1000)
            self.assertEqual(store.get('receipts/R1')['status'], 'pending')
            self.assertEqual(store.rev(), rev)

    def test_approving_twice_counts_once_even_for_admin(self):
        for role in ('admin',):
            self.assertEqual(self.batch(role, self.approval()), 200)
            self.assertEqual(self.batch(role, self.approval()), 409)
            self.assertEqual(self.batch(role, self.approval(seen=300)), 409)  # fresh figures, receipt already approved
        self.assertEqual(self.store.get('stages/S1')['receivedAmt'], 300)
        self.assertEqual(self.store.get('jobs/J1')['tally'], 700)

    def test_batch_has_the_same_permissions_as_single_writes(self):
        self.assertEqual(self.batch('impl', self.approval()), 403)
        self.assertEqual(self.batch('sales', [{'op': 'set', 'path': 'roles/' + self.users['sales'], 'data': {'role': 'admin'}}]), 403)
        self.assertEqual(self.batch('admin', []), 400)


class TwoProcesses(Base):
    """H2: a second process on the same database (manage.py, or a second server worker)."""

    def test_running_server_sees_what_another_process_saved(self):
        other = self.reopened()
        other.write(self.users['admin'], 'set', 'jobs/J2', {'job': 'J2', 'sale': 200})
        docs = {d['p'] for d in self.call('admin', '/api/sync?since=0')[1]['docs']}
        self.assertIn('jobs/J2', docs)
        self.assertEqual(self.write('admin', 'set', 'jobs/J3', {'job': 'J3'}), 200)
        dup = other.db.execute('SELECT rev FROM docs GROUP BY rev HAVING COUNT(*)>1').fetchall()
        self.assertEqual(dup, [])
        other.refresh()
        self.assertIsNotNone(other.get('jobs/J3'))

    def test_password_reset_from_manage_py_takes_effect_at_once(self):
        self.assertEqual(self.call('sales', '/api/me')[0], 200)
        self.reopened().set_password(self.users['sales'], 'a-new-password')
        self.assertEqual(self.call('sales', '/api/me')[0], 401)

    def test_money_limits_hold_across_processes(self):
        self.put('jobs/J1', {'job': 'J1', 'sale': 500})
        self.put('costs/c1', {'job': 'J1', 'desc': 'steel', 'total': 100})
        self.put('requests/PR-1', {'no': 'PR-1', 'lines': [{'costId': 'c1', 'job': 'J1', 'amount': 100}]})
        self.reopened().write('x', 'set', 'payments/p0', {'job': 'J1', 'costId': 'c1', 'requestId': 'PR-1', 'amount': 100})
        pay = {'job': 'J1', 'costId': 'c1', 'requestId': 'PR-1', 'amount': 100}
        self.assertEqual(self.write('accounts', 'set', 'payments/p1', pay), 403)


class BadRecords(Base):
    """H3: a malformed record must never stop the server."""

    def test_import_with_broken_records_still_starts_and_syncs(self):
        self.store.import_backup({'collections': {
            'requests': {'PR-1': {'no': 'PR-1', 'lines': ['junk', None, 5]}, 'PR-2': {'no': 'PR-2', 'lines': 'junk'},
                         'PR-3': {'no': 'PR-3', 'lines': [{'job': ['x'], 'costId': {}}]}},
            'costs': {'c1': {'job': ['not', 'an', 'id'], 'total': 5}},
            'payments': {'p1': {'costId': {'a': 1}, 'amount': 5}},
            'jobs': {'J1': {'job': ['bad'], 'sale': 1}},
        }})
        self.reopened()  # a restart must succeed
        for role in ('admin', 'impl'):
            self.assertEqual(self.call(role, '/api/sync?since=0')[0], 200)

    def test_unreadable_row_is_skipped_not_fatal(self):
        self.store.db.execute("INSERT INTO docs VALUES('jobs/bad','jobs','bad','{not json',0,9999)")
        self.assertIsNone(self.reopened().get('jobs/bad'))


class BackupRestore(Base):
    """H4: backups include the uploaded drawings."""

    def upload(self):
        import base64
        self.put('jobs/J1', {'job': 'J1', 'sale': 1})
        code, out, _ = self.call('admin', '/api/upload', {'job': 'J1', 'kind': 'fabrication', 'filename': 'plan.pdf',
                                                          'dataBase64': base64.b64encode(b'%PDF drawing').decode()})
        self.assertEqual(code, 200)
        self.put('jobs/J1', {'job': 'J1', 'sale': 1, 'drawings': [out['file']]})
        return out['file']['id']

    def test_full_backup_restores_data_and_drawings_on_an_empty_server(self):
        from store import restore_backup
        fid = self.upload()
        archive = os.path.join(self.tmp, 'full.zip')
        self.assertEqual(self.store.full_backup(archive), 1)
        fresh = os.path.join(self.tmp, 'new-server', 'crm.sqlite')
        self.assertEqual(restore_backup(archive, fresh), 1)
        srv.store = restored = Store(fresh)
        try:
            code, body, _ = self.call('admin', f'/api/file?job=J1&id={fid}')
            self.assertEqual((code, body), (200, b'%PDF drawing'))
        finally:
            restored.db.close()
            srv.store = self.store

    def test_daily_backup_copies_drawings(self):
        self.upload()
        target = os.path.join(self.tmp, 'backups', 'uploads')
        self.assertEqual(self.store.mirror_uploads(target), 1)
        self.assertEqual(self.store.mirror_uploads(target), 0)

    def test_restore_refuses_a_wrong_file_and_changes_nothing(self):
        import zipfile
        from store import restore_backup
        bad = os.path.join(self.tmp, 'bad.zip')
        with zipfile.ZipFile(bad, 'w') as z:
            z.writestr('something.txt', 'x')
        with self.assertRaises(ValueError):
            restore_backup(bad, self.db_path)
        self.assertEqual(self.reopened().user_count(), len(self.users))


class Permissions(Base):
    """H5: Sales without "sees cost" receives no cost figure. L4, L5: no stray records or locks."""

    def test_restricted_sales_receives_no_cost_information(self):
        secret = 4321.987
        self.put('jobs/J1', {'job': 'J1', 'sale': 9000, 'tallyCogs': secret,
                             'costRevs': [{'no': 1, 'total': secret, 'lines': [{'supplier': 'SecretSupplier', 'total': secret}]}]})
        self.put('log/l1', {'action': 'Cost sheet submitted', 'detail': f'Job J1: {secret}'})
        self.put('cash/opening', {'amount': secret})
        self.put('materials/m1', {'name': 'Iron box', 'rate': secret})
        self.put('costs/c1', {'job': 'J1', 'total': secret, 'supplier': 'SecretSupplier'})
        self.put('meta/settings', {'salesSeesCost': False, 'openingCash': secret})
        everything = json.dumps(self.call('sales', '/api/sync?since=0')[1])
        for path in ('jobs/J1', 'log/l1', 'cash/opening', 'materials/m1', 'costs/c1', 'meta/settings'):
            everything += json.dumps(self.call('sales', '/api/doc?path=' + path)[1])
        self.assertNotIn(str(secret), everything)
        self.assertNotIn('SecretSupplier', everything)
        self.assertIn('Iron box', everything)
        self.assertIn(str(secret), json.dumps(self.call('accounts', '/api/sync?since=0')[1]))

    def test_only_roles_that_save_a_record_can_lock_it(self):
        lock = lambda role, path: self.call(role, '/api/acquire', {'path': path, 'holder': role, 'ttlMs': 5000})[0]
        self.assertEqual(lock('impl', 'stages/S1'), 403)
        self.assertEqual(lock('sales', 'stages/S1'), 403)
        for role, path in (('accounts', 'stages/S1'), ('sales', 'jobs/J9'), ('impl', 'requests/PR-1'), ('admin', 'stages/S2')):
            self.assertEqual(lock(role, path), 200)

    def test_nothing_is_attached_to_a_job_that_does_not_exist(self):
        self.assertEqual(self.write('impl', 'set', 'extras/x1', {'job': 'NOPE', 'kind': 'material', 'desc': 'd', 'qty': 1}), 403)
        self.assertEqual(self.call('impl', '/api/upload', {'job': 'NOPE', 'kind': 'fabrication', 'filename': 'a.pdf', 'dataBase64': 'JVBERg=='})[0], 404)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, 'uploads', 'NOPE')))


class PaymentRequests(Base):
    """M1: the same money cannot be requested twice."""

    def setUp(self):
        super().setUp()
        self.put('jobs/J1', {'job': 'J1', 'sale': 500})
        self.put('costs/c1', {'job': 'J1', 'desc': 'steel', 'total': 100})

    def ask(self, no, *amounts, **extra):
        lines = [{'costId': 'c1', 'job': 'J1', 'desc': 'steel', 'amount': a} for a in amounts]
        return self.write('impl', 'set', 'requests/' + no, {'no': no, 'lines': lines, **extra})

    def test_not_twice_but_the_remainder_can_be_requested(self):
        self.assertEqual(self.ask('PR-1', 50, 50), 403)  # one line listed twice
        self.assertEqual(self.ask('PR-1', 60), 200)
        self.assertEqual(self.ask('PR-2', 60), 403)
        self.assertEqual(self.ask('PR-2', 40), 200)
        self.assertEqual(self.ask('PR-3', 1), 403)

    def test_paid_and_cancelled_amounts_are_counted_correctly(self):
        self.assertEqual(self.ask('PR-1', 60), 200)
        self.assertEqual(self.write('accounts', 'set', 'payments/p1', {'job': 'J1', 'costId': 'c1', 'requestId': 'PR-1', 'amount': 25}), 200)
        self.assertEqual(self.ask('PR-2', 41), 403)  # 100 - 25 paid - 35 still waiting = 40
        self.assertEqual(self.ask('PR-2', 40), 200)
        lines = self.store.get('requests/PR-2')['lines']
        self.assertEqual(self.write('impl', 'update', 'requests/PR-2', {'lines': [{**lines[0], 'cancelled': True}]}), 200)
        self.assertEqual(self.ask('PR-3', 40), 200)

    def test_wrong_types_are_refused(self):
        self.assertEqual(self.ask('PR-1', 5, at=12345), 403)
        self.assertEqual(self.write('impl', 'set', 'requests/PR-1', {'no': 'PR-1', 'lines': ['junk']}), 403)
        self.assertEqual(self.write('impl', 'set', 'suppliers/s1', {'name': 12345}), 403)
        self.assertEqual(self.write('impl', 'update', 'jobs/J1', {'costRevs': 'junk'}), 403)

    def test_bad_date_already_stored_does_not_break_sync(self):
        """H6"""
        line = {'costId': 'c1', 'job': 'J1', 'desc': 'steel', 'amount': 1}
        self.put('requests/PR-1', {'no': 'PR-1', 'at': 12345, 'lines': [line]})
        self.put('requests/PR-2', {'no': 'PR-2', 'at': NOW, 'lines': [line]})
        code, body, _ = self.call('impl', '/api/sync?since=0')
        self.assertEqual(code, 200)
        self.assertIn('jobs/J1', {d['p'] for d in body['docs']})


@unittest.skipUnless(CHROME and os.path.exists(CHROME), 'Chrome not available')
class InTheBrowser(Base):
    def open_app(self, role='admin'):
        html = open(os.path.join(ROOT, 'app', 'index.html'), encoding='utf-8').read()
        a, b = html.index('<script>\n{\n'), html.rindex('}\n</script>')
        srv.APP_HTML = os.path.join(self.tmp, 'app.html')  # same app, with its variables reachable from the test
        with open(srv.APP_HTML, 'w', encoding='utf-8') as fh:
            fh.write(html[:a] + '<script>\n' + html[a + 11:b] + '\n</script>' + html[b + 11:])
        with __import__('socket').socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        chrome = subprocess.Popen([CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={port}',
                                   f'--user-data-dir={os.path.join(self.tmp, "chrome")}', 'about:blank'],
                                  env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(lambda: (chrome.terminate(), chrome.wait(10)))
        for _ in range(100):
            try:
                tabs = json.loads(OPENER.open(f'http://127.0.0.1:{port}/json/list', timeout=1).read())
                ws = next(t for t in tabs if t['type'] == 'page')['webSocketDebuggerUrl']
                break
            except Exception:
                time.sleep(0.2)
        cdp = _CDP(ws)
        for m in ('Page.enable', 'Runtime.enable', 'Network.enable'):
            cdp.call(m)
        cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})
        cdp.call('Network.setCookie', {'name': 'crm', 'value': self.tokens[role], 'url': self.base})
        cdp.call('Page.navigate', {'url': self.base + '/'})
        cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 30.0)
        time.sleep(0.5)
        return cdp

    def test_open_page_reloads_after_the_server_is_restored_to_an_older_copy(self):
        self.put('jobs/J1', {'job': 'J1', 'cust': 'Old', 'sale': 1})
        older = os.path.join(self.tmp, 'older.sqlite')
        self.store.backup_file(older)
        for i in range(5):
            self.put(f'jobs/N{i}', {'job': f'N{i}', 'sale': 1})
        cdp = self.open_app()
        self.assertEqual(cdp.eval('Object.keys(S.jobs).length'), 6)
        srv.store = restored = Store(older)
        try:
            cdp.wait_for('Object.keys(S.jobs).length===1', 15.0)
        finally:
            srv.store = self.store
            restored.db.close()

    RENDER_ALL = """(()=>{const failed=[];const run=(n,fn)=>{try{IX=null;fn()}catch(e){failed.push(n+': '+e.message)}};
      for(const v of Object.keys(VIEWS)){view=v;arg=null;run(v,()=>VIEWS[v]())}
      view='job';arg='J1';run('job',()=>vJob('J1'));view='pr';arg='PR-1';run('request',()=>vRequest('PR-1'));run('alerts',()=>alerts());
      return failed})()"""

    def test_wrong_types_in_stored_records_do_not_blank_any_screen(self):
        """M5"""
        self.put('jobs/J1', {'job': 'J1', 'cust': 'C', 'sale': 10, 'bookedAt': NOW, 'items': 'junk', 'drawings': [None],
                             'progress': 12345, 'costRevs': [None, 1]})
        self.put('requests/PR-1', {'no': 'PR-1', 'at': NOW, 'lines': 'junk'})
        self.put('suppliers/s1', {'name': 12345})
        cdp = self.open_app()
        self.assertEqual(cdp.eval(self.RENDER_ALL), [])

    def test_screens_still_work_for_restricted_sales(self):
        """H5: the hidden fields must not be needed by any screen Sales can open."""
        self.put('jobs/J1', {'job': 'J1', 'cust': 'C', 'sale': 10, 'bookedAt': NOW, 'tallyCogs': 1, 'costRevs': [{'no': 1}]})
        self.put('materials/m1', {'name': 'Iron box', 'rate': 5})
        self.put('meta/settings', {'salesSeesCost': False})
        cdp = self.open_app('sales')
        self.assertEqual(cdp.eval(self.RENDER_ALL.replace("view='pr';arg='PR-1';run('request',()=>vRequest('PR-1'));", '')), [])

    def test_hostile_text_is_shown_not_run(self):
        evil = '<img src=x onerror="window.__ran=1">'
        self.put('jobs/J1', {'job': 'J1', 'cust': 'C', 'sale': 10, 'bookedAt': NOW,
                             'costRevs': [{'no': evil, 'reason': 'r', 'openedAt': NOW, 'closedAt': NOW, 'total': 1, 'lines': []}]})
        self.put('stages/S1', {'job': 'J1', 'amount': 10})
        self.put('cashbooks/c1', {'name': 'x', 'type': evil})
        self.put('receipts/r1', {'job': 'J1', 'stageId': 'S1', 'amount': 1, 'status': 'approved', 'date': evil, 'postedByRole': evil})
        self.put('meta/settings', {'currency': evil})
        cdp = self.open_app()
        found = cdp.eval("""(async()=>{const box=document.createElement('div');document.body.appendChild(box);
          view='job';arg='J1';let html=vJob('J1');for(const v of Object.keys(VIEWS)){view=v;arg=null;html+=VIEWS[v]()}
          box.innerHTML=html;
          await new Promise(r=>setTimeout(r,800));
          return {ran:!!window.__ran,tags:box.querySelectorAll('img[onerror]').length,shown:box.textContent.split('<img src=x').length-1>0,rev:/Rev <img/.test(box.textContent)}})()""")
        self.assertEqual(found, {'ran': False, 'tags': 0, 'shown': True, 'rev': True})  # rendered as plain text

    def test_dropped_connection_during_approval_never_doubles_the_money(self):
        self.put('jobs/J1', {'job': 'J1', 'cust': 'C', 'sale': 1000, 'bookedAt': NOW})
        self.put('stages/S1', {'job': 'J1', 'stage': 'Advance', 'amount': 1000, 'receivedAmt': 0, 'gate': 'advance'})
        self.put('receipts/R1', {'job': 'J1', 'stageId': 'S1', 'stage': 'Advance', 'amount': 300, 'date': '2026-01-04', 'status': 'pending'})
        cdp = self.open_app()
        approve = "(async()=>{const b=document.createElement('button');b.dataset.id='R1';await ACT.approveRec(b);return true})()"
        # 1: the request never reaches the server
        cdp.eval("""(()=>{window.__real=window.fetch;window.__mode='drop';window.fetch=async(u,o)=>{
          if(String(u).includes('/api/batch')){if(__mode==='drop')throw new TypeError('offline');
            if(__mode==='lost'){await __real(u,o);throw new TypeError('reply lost')}}
          return __real(u,o)};return true})()""")
        cdp.eval(approve)
        self.assertEqual(self.store.get('stages/S1')['receivedAmt'], 0)
        self.assertEqual(self.store.get('receipts/R1')['status'], 'pending')
        # 2: the server saves, but the reply is lost; 3: the user taps Approve again
        cdp.eval("window.__mode='lost'")
        cdp.eval(approve)
        cdp.eval("window.__mode='ok'")
        cdp.eval(approve)
        self.assertEqual(self.store.get('stages/S1')['receivedAmt'], 300)
        self.assertEqual(self.store.get('receipts/R1')['status'], 'approved')


def find_bash():
    for p in (r'C:\Program Files\Git\bin\bash.exe', '/bin/bash', '/usr/bin/bash'):
        if os.path.exists(p):
            return p
    return None


@unittest.skipUnless(find_bash(), 'bash not available')
class DeployScript(unittest.TestCase):
    """C2: deploying must never overwrite a database that is already on the server. Docker is faked."""

    def run_script(self, server_has_db):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        os.makedirs(os.path.join(tmp, 'deploy'))
        os.makedirs(os.path.join(tmp, 'var'))
        os.makedirs(os.path.join(tmp, 'bin'))
        shutil.copy(os.path.join(ROOT, 'deploy-hostinger.sh'), tmp)
        open(os.path.join(tmp, 'var', 'crm.sqlite'), 'w').write('local copy')
        with open(os.path.join(tmp, 'bin', 'docker'), 'w', newline='\n') as fh:
            fh.write('#!/bin/sh\necho "$*" >> "$LOG"\ncase "$*" in *"echo yes"*) echo "$ANSWER";; esac\n')
        os.chmod(os.path.join(tmp, 'bin', 'docker'), 0o755)
        r = subprocess.run([find_bash(), '-c', 'export PATH="$PWD/bin:$PATH" LOG="$PWD/log"; bash ./deploy-hostinger.sh'],
                           cwd=tmp, env={**os.environ, 'DOMAIN': 'crm.test', 'ANSWER': server_has_db}, capture_output=True, text=True, timeout=60)
        log = open(os.path.join(tmp, 'log')).read() if os.path.exists(os.path.join(tmp, 'log')) else ''
        return r.returncode, log

    def test_existing_server_database_is_backed_up_and_kept(self):
        code, log = self.run_script('yes')
        self.assertEqual(code, 0)
        self.assertNotIn('compose cp', log)
        self.assertIn('manage.py backup', log)
        self.assertIn('compose up -d', log)

    def test_first_install_copies_the_local_database(self):
        code, log = self.run_script('no')
        self.assertEqual(code, 0)
        self.assertIn('compose cp', log)

    def test_unknown_state_stops_without_touching_anything(self):
        code, log = self.run_script('error talking to docker')
        self.assertNotEqual(code, 0)
        self.assertNotIn('compose cp', log)
        self.assertNotIn('compose up', log)


if __name__ == '__main__':
    unittest.main()
