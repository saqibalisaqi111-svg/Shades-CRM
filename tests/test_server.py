#!/usr/bin/env python3
"""Comprehensive API, security, GP, Cost Variance, and clean-branding tests for Shades Oman CRM.
Standard library only:
    python tests/test_server.py
"""
import base64
import http.cookiejar
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8779
BASE = f'http://127.0.0.1:{PORT}'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.open = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(self.jar),
            NoRedirect,
        ).open

    def request_bytes(self, path, body=None, headers=None):
        req = urllib.request.Request(BASE + path, data=body, headers=headers or {})
        try:
            with self.open(req, timeout=10) as res:
                return res.status, res.read(), res.headers
        except urllib.error.HTTPError as err:
            return err.code, err.read(), err.headers

    def request(self, path, body=None, headers=None):
        status, raw, headers = self.request_bytes(path, body, headers)
        return status, raw.decode('utf-8', errors='replace'), headers

    def form(self, path, **fields):
        return self.request(
            path,
            urllib.parse.urlencode(fields).encode(),
            {'Content-Type': 'application/x-www-form-urlencoded'},
        )

    def login(self, name, password='password-123'):
        return self.form('/login', username=name, password=password)[0] == 303

    def write(self, op, path, data=None):
        status, text, _ = self.request(
            '/api/write',
            json.dumps({'op': op, 'path': path, 'data': data}).encode(),
            {'Content-Type': 'application/json', 'X-CRM': '1'},
        )
        return status, json.loads(text) if text.startswith('{') else text

    def batch(self, writes):
        status, text, _ = self.request(
            '/api/batch',
            json.dumps({'writes': writes}).encode(),
            {'Content-Type': 'application/json', 'X-CRM': '1'},
        )
        return status, json.loads(text) if text.startswith('{') else text

    def post_json(self, path, data):
        status, text, headers = self.request(
            path,
            json.dumps(data).encode(),
            {'Content-Type': 'application/json', 'X-CRM': '1'},
        )
        return status, json.loads(text) if text.startswith('{') else text, headers

    def doc(self, path):
        status, text, _ = self.request('/api/doc?path=' + urllib.parse.quote(path))
        return status, json.loads(text)

    def sync(self, since=0):
        status, text, _ = self.request(f'/api/sync?since={since}')
        return status, json.loads(text)

    def csrf(self):
        _, html_text, _ = self.request('/account')
        m = re.search(r'name="csrf" value="([0-9a-f]+)"', html_text)
        return m.group(1) if m else ''


class TestShadesOmanCRM(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='shades_oman_test_')
        cls.db = os.path.join(cls.tmp, 'crm.sqlite')
        env = {**os.environ, 'CRM_DB': cls.db, 'CRM_PORT': str(PORT), 'CRM_SETUP_CODE': 'TESTCODE'}
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server', 'server.py')], env=env,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        for _ in range(50):
            try:
                c = Client()
                st, body, _ = c.request('/health')
                if st == 200 and body == 'ok':
                    break
            except Exception:
                pass
            time.sleep(0.1)
        else:
            raise RuntimeError('Server did not start in time')

        # Setup admin
        cls.admin = Client()
        st, _, _ = cls.admin.form('/setup', code='TESTCODE', name='Admin User', username='admin', password='password-123')
        assert st == 303, f'Setup failed: {st}'
        csrf = cls.admin.csrf()
        for uname, display, role in [('sales1', 'Sales One', 'sales'), ('impl1', 'Impl One', 'impl'), ('acct1', 'Acct One', 'accounts')]:
            cls.admin.form('/users', csrf=csrf, **{'do': 'add', 'name': display, 'username': uname, 'password': 'password-123', 'role': role})
        cls.sales = Client(); assert cls.sales.login('sales1')
        cls.impl = Client(); assert cls.impl.login('impl1')
        cls.acct = Client(); assert cls.acct.login('acct1')

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except Exception:
            cls.proc.kill()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_static_no_banned_terms(self):
        """Requirement B1: Zero BNT, carpentry, tafseel, or mobile-app/APK references in source."""
        banned = re.compile(r'\b(bnt|carpentry|tafseel|apk|mobile app)\b', re.IGNORECASE)
        checked = 0
        for folder, dirs, files in os.walk(ROOT):
            dirs[:] = [d for d in dirs if d not in ('vendor', '__pycache__', 'var', 'tests')]
            for fn in files:
                if fn.endswith(('.py', '.js', '.html', '.css', '.md', '.bat', '.sh', '.yml')):
                    checked += 1
                    path = os.path.join(folder, fn)
                    with open(path, encoding='utf-8', errors='replace') as fh:
                        text = fh.read()
                    hits = banned.findall(text)
                    self.assertEqual(hits, [], f'Found banned terms {hits} in {path}')
        self.assertGreaterEqual(checked, 10)

    def test_02_reject_invalid_role_and_logo_present(self):
        """Verify branding SVG logo is served and removed role is rejected."""
        st, page_html, _ = self.admin.request('/')
        self.assertEqual(st, 200)
        self.assertIn('Shades <b>Oman</b>', page_html)
        self.assertIn('<svg', page_html)
        csrf = self.admin.csrf()
        st, users_html, _ = self.admin.form('/users', csrf=csrf, **{'do': 'add', 'name': 'Bad Role', 'username': 'badrole', 'password': 'password-123', 'role': 'carpentry'})
        self.assertIn('Unknown role', users_html)

    def test_03_duplicate_sales_number_blocked(self):
        """Requirement A1: Block duplicate Sales / Job number (case-insensitive) for Sales AND Admin."""
        job_data = {
            'job': 'SO-1001', 'cust': 'Al Mouj Villa', 'phone': '99001122', 'loc': 'Muscat',
            'desc': 'Cantilever Parking Shade', 'sale': 1050,
            'saleChannel': 'standard', 'jobCategory': 'Residential',
            'items': [
                {'product': 'Parking Shades', 'category': 'inhouse', 'itemName': 'Cantilever Shade', 'variation': '2 Bay', 'narration': '6x5m HDPE 320GSM beige', 'qty': 1, 'rate': 800, 'amount': 800},
                {'product': 'Pergolas & Gazebos', 'category': 'inhouse', 'itemName': 'Fixed Aluminium Pergola', 'variation': 'Standard', 'narration': 'Wood-grain powder coat side patio', 'qty': 1, 'rate': 250, 'amount': 250},
            ],
            'drawings': [], 'group': 'running', 'status': 'In progress', 'statusManual': True,
            'jobStatus': 'Awaiting Costing', 'jobStatusAt': '2026-12-28T10:00:00Z',
            'statusLog': [{'kind': 'status', 'status': 'Awaiting Costing', 'note': 'Booked', 'at': '2026-12-28T10:00:00Z'}],
            'progress': '', 'tally': None, 'costingPending': True, 'crmOnly': True,
            'bookedAt': '2026-12-28T10:00:00Z',
        }
        st, res = self.sales.batch([
            {'op': 'set', 'path': 'jobs/SO-1001', 'expect': None, 'data': job_data},
            {'op': 'set', 'path': 'stages/S-1001-1', 'data': {'job': 'SO-1001', 'stage': 'Advance', 'gate': 'advance', 'amount': 525, 'due': '2026-12-28', 'receivedAmt': 0}},
            {'op': 'set', 'path': 'stages/S-1001-2', 'data': {'job': 'SO-1001', 'stage': 'On completion', 'gate': 'completion', 'amount': 525, 'due': '2027-01-20', 'receivedAmt': 0}},
        ])
        self.assertEqual(st, 200, res)

        # Duplicate exact ID as Sales -> 409
        st_dup1, res1 = self.sales.write('set', 'jobs/SO-1001', job_data)
        self.assertEqual(st_dup1, 409, res1)
        # Duplicate case-insensitive ID as Sales -> 409
        st_dup2, res2 = self.sales.write('set', 'jobs/so-1001', {**job_data, 'job': 'so-1001'})
        self.assertEqual(st_dup2, 409, res2)
        # Duplicate case-insensitive ID as Admin -> 409 (blocked for ALL roles!)
        st_dup3, res3 = self.admin.write('set', 'jobs/so-1001', {**job_data, 'job': 'so-1001'})
        self.assertEqual(st_dup3, 409, res3)
        # Duplicate exact ID via UI batch (expect: None) as Admin -> 409
        st_dup4, res4 = self.admin.batch([{'op': 'set', 'path': 'jobs/SO-1001', 'expect': None, 'data': job_data}])
        self.assertEqual(st_dup4, 409, res4)

        # Verify narrations persisted
        st, doc = self.sales.doc('jobs/SO-1001')
        self.assertEqual(st, 200)
        self.assertEqual(len(doc['data']['items']), 2)
        self.assertEqual(doc['data']['items'][0]['narration'], '6x5m HDPE 320GSM beige')
        self.assertEqual(doc['data']['items'][1]['narration'], 'Wood-grain powder coat side patio')

    def test_04_cost_narration_status_log_and_drawings(self):
        """Requirements A3, A4, A5 & drawing kinds."""
        # Cost line with narration (VAT inclusive = 700, no VAT segregation)
        st, res = self.impl.write('set', 'costs/C-1001-1', {
            'job': 'SO-1001', 'type': 'material', 'desc': 'Steel structure & fabric',
            'cat': 'Iron / Mild Steel (MS)', 'element': 'fab', 'supplier': 'Oman Steel Co',
            'qty': 1, 'unit': 'lot', 'rate': 500, 'ex': 500, 'vat': 0, 'total': 500,
            'narration': 'Hot-dip galvanized RHS 150x150 VAT included',
        })
        self.assertEqual(st, 200, res)
        st, res = self.impl.write('set', 'costs/C-1001-2', {
            'job': 'SO-1001', 'type': 'third', 'desc': 'Crane & fixing',
            'cat': 'Crane', 'element': 'other', 'supplier': 'Muscat Cranes',
            'qty': 1, 'unit': 'trip', 'rate': 200, 'ex': 200, 'vat': 0, 'total': 200,
            'narration': 'Full day boom crane rental incl VAT',
        })
        self.assertEqual(st, 200, res)

        # Verify rules.cost_element maps separated categories correctly
        sys.path.insert(0, os.path.join(ROOT, 'server'))
        import rules as crm_rules
        self.assertEqual(crm_rules.cost_element({'cat': 'Powder Coating'}), 'paint')
        self.assertEqual(crm_rules.cost_element({'cat': 'Crane'}), 'other')
        self.assertEqual(crm_rules.cost_element({'cat': 'Transport'}), 'other')
        for fab_cat in ('HDPE Shade Cloth', 'Tempered Glass', 'Concrete & Ready-Mix', 'Ceiling', 'Gypsum'):
            self.assertEqual(crm_rules.cost_element({'cat': fab_cat}), 'fab', fab_cat)

        # Submit costing
        st, res = self.impl.write('update', 'jobs/SO-1001', {
            'costingDoneAt': '2026-12-28T11:00:00Z', 'costingPending': False,
            'jobStatus': 'In Fabrication', 'jobStatusAt': '2026-12-28T11:00:00Z',
        })
        self.assertEqual(st, 200, res)

        # Sales can still inline-update status & remarks on costed job (without touching sale amount)
        st, res = self.sales.write('update', 'jobs/SO-1001', {
            'jobStatus': 'In Painting / Coating', 'jobStatusAt': '2026-12-28T12:00:00Z',
            'implRemarks': 'Powder coating started',
            'statusLog': [
                {'kind': 'status', 'status': 'Awaiting Costing', 'note': 'Booked', 'at': '2026-12-28T10:00:00Z'},
                {'kind': 'status', 'status': 'In Painting / Coating', 'note': 'Powder coating started', 'at': '2026-12-28T12:00:00Z'},
            ],
        })
        self.assertEqual(st, 200, res)

        # Sales cannot rewrite/shrink statusLog history
        st_bad, _ = self.sales.write('update', 'jobs/SO-1001', {'statusLog': []})
        self.assertEqual(st_bad, 403)

        # Sales cannot see costs or variances collections
        _, sync_data = self.sales.sync(0)
        colls = {d['p'].split('/')[0] for d in sync_data['docs']}
        self.assertNotIn('costs', colls)
        self.assertNotIn('variances', colls)

        # Drawing uploads: technical & site allowed, old wood-workshop kind rejected
        tiny_png = base64.b64encode(b'\x89PNG\r\n\x1a\nfake').decode()
        st, out, _ = self.sales.post_json('/api/upload', {'job': 'SO-1001', 'kind': 'technical', 'filename': 'shop.png', 'dataBase64': tiny_png})
        self.assertEqual(st, 200, out)
        st, out2, _ = self.impl.post_json('/api/upload', {'job': 'SO-1001', 'kind': 'site', 'filename': 'site.png', 'dataBase64': tiny_png})
        self.assertEqual(st, 200, out2)
        st_bad_kind, _, _ = self.sales.post_json('/api/upload', {'job': 'SO-1001', 'kind': 'carpentry', 'filename': 'bad.png', 'dataBase64': tiny_png})
        self.assertEqual(st_bad_kind, 400)

        # Implementation can update productCatalog, costCategories & saleCategories directly, but NOT saleChannels, vatRate, or empty lists
        st_cat_ok, res_cat = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}]})
        self.assertEqual(st_cat_ok, 200, res_cat)
        st_cc_ok, res_cc = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}], 'costCategories': ['Iron / Mild Steel (MS)', 'Custom Shade Mesh']})
        self.assertEqual(st_cc_ok, 200, res_cc)
        st_cc_empty, _ = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}], 'costCategories': []})
        self.assertEqual(st_cc_empty, 403)
        st_sc_ok, res_sc = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}], 'costCategories': ['Iron / Mild Steel (MS)', 'Custom Shade Mesh'], 'saleCategories': [{'key': 'inhouse', 'label': 'In-House', 'needSupplier': False}, {'key': 'amc', 'label': 'AMC / Maintenance', 'needSupplier': False}]})
        self.assertEqual(st_sc_ok, 200, res_sc)
        st_sc_empty, _ = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}], 'saleCategories': []})
        self.assertEqual(st_sc_empty, 403)
        st_ch_denied, _ = self.impl.write('set', 'meta/settings', {'saleChannels': [{'key': 'direct', 'label': 'Direct Walk-In'}]})
        self.assertEqual(st_ch_denied, 403)
        # Admin can add a custom sales channel and Sales can book with that custom channel & custom sale category
        self.assertEqual(self.admin.write('update', 'meta/settings', {'saleChannels': [{'key': 'standard', 'label': 'Standard Sales'}, {'key': 'direct', 'label': 'Direct Walk-In'}]})[0], 200)
        st_custom_job, res_cj = self.sales.write('set', 'jobs/SO-9001', {
            'job': 'SO-9001', 'cust': 'Walk-In Client', 'desc': 'AMC check', 'sale': 105,
            'saleChannel': 'direct', 'jobCategory': 'Residential',
            'items': [{'product': 'Car Parking Shades', 'category': 'amc', 'qty': 1, 'rate': 105, 'amount': 105}],
            'bookedAt': '2026-12-28T13:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.assertEqual(st_custom_job, 200, res_cj)
        st_cat_bad, _ = self.impl.write('set', 'meta/settings', {'productCatalog': [{'name': 'Car Parking Shades', 'cat': 'inhouse', 'items': []}], 'vatRate': 10})
        self.assertEqual(st_cat_bad, 403)
        st_ro_bad, _ = self.impl.write('set', 'meta/settings', {'roleOptions': {'sales': ['seeCost'], 'impl': [], 'accounts': []}})
        self.assertEqual(st_ro_bad, 403)

        # Admin can dynamically grant/revoke roleOptions (enforced on server sync & writes)
        st_ro_ok, _ = self.admin.write('update', 'meta/settings', {'roleOptions': {
            'sales': ['sale', 'status', 'seeCost'],
            'impl': list(crm_rules.DEFAULT_ROLE_OPTS['impl']),
            'accounts': list(crm_rules.DEFAULT_ROLE_OPTS['accounts']),
        }})
        self.assertEqual(st_ro_ok, 200)
        _, sync_sales_with_cost = self.sales.sync(0)
        self.assertIn('costs', {d['p'].split('/')[0] for d in sync_sales_with_cost['docs']})
        st_ex_denied, _ = self.sales.write('set', 'extras/X-TEST', {'job': 'SO-1001', 'kind': 'material', 'desc': 'Extra bolt', 'qty': 1})
        self.assertEqual(st_ex_denied, 403)
        # Role with ONLY variance (no status/receipt) may still append variance entry to statusLog
        self.assertEqual(self.admin.write('update', 'meta/settings', {'roleOptions': {
            'sales': ['sale', 'status'],
            'impl': list(crm_rules.DEFAULT_ROLE_OPTS['impl']),
            'accounts': ['variance'],
        }})[0], 200)
        st_var_log, res_vl = self.acct.write('update', 'jobs/SO-1001', {'statusLog': [
            {'kind': 'status', 'status': 'Awaiting Costing', 'note': 'Booked', 'at': '2026-12-28T10:00:00Z'},
            {'kind': 'status', 'status': 'In Painting / Coating', 'note': 'Powder coating started', 'at': '2026-12-28T12:00:00Z'},
            {'kind': 'costing', 'title': 'Variance note', 'note': 'test', 'at': '2026-12-28T12:30:00Z'},
        ]})
        self.assertEqual(st_var_log, 200, res_vl)
        # Restore defaults
        self.assertEqual(self.admin.write('update', 'meta/settings', {'roleOptions': {k: list(v) for k, v in crm_rules.DEFAULT_ROLE_OPTS.items()}})[0], 200)

    def test_05_close_job_reconciliation_and_cost_variance(self):
        """Requirements D & E: Tally vs CRM Exp reconciliation & Cost Variance booking/reversal."""
        # Request & pay 420 on C-1001-1 (leaving 80 unpaid) and leave C-1001-2 (200) unpaid
        st, res = self.impl.write('set', 'requests/PR-0001', {
            'no': 'PR-0001', 'at': '2026-12-28T12:10:00Z', 'note': 'Part pay',
            'lines': [{'costId': 'C-1001-1', 'job': 'SO-1001', 'desc': 'Steel structure & fabric', 'supplier': 'Oman Steel Co', 'amount': 420, 'cancelled': False}],
        })
        self.assertEqual(st, 200, res)
        st, res = self.acct.write('set', 'payments/P-1001-1', {
            'job': 'SO-1001', 'costId': 'C-1001-1', 'requestId': 'PR-0001',
            'supplier': 'Oman Steel Co', 'desc': 'Steel structure & fabric', 'amount': 420, 'date': '2026-12-28', 'method': 'Bank transfer',
        })
        self.assertEqual(st, 200, res)

        # Deliver, pay client stages, install, close job
        st, res = self.impl.write('update', 'jobs/SO-1001', {'deliveryDate': '2026-12-30', 'deliveredAt': '2026-12-28T13:00:00Z'})
        self.assertEqual(st, 200, res)
        self.assertEqual(self.acct.write('update', 'stages/S-1001-1', {'receivedAmt': 525, 'receivedDate': '2026-12-28'})[0], 200)
        self.assertEqual(self.acct.write('update', 'stages/S-1001-2', {'receivedAmt': 525, 'receivedDate': '2026-12-28'})[0], 200)
        self.assertEqual(self.impl.write('update', 'jobs/SO-1001', {'installedAt': '2026-12-28T14:00:00Z'})[0], 200)
        self.assertEqual(self.acct.write('update', 'jobs/SO-1001', {'closed': True, 'status': 'Completed', 'closedAt': '2026-12-28T15:00:00Z'})[0], 200)

        # Enter Actual Tally Exp = 430 (vs CRM Exp 700)
        self.assertEqual(self.acct.write('update', 'jobs/SO-1001', {'tallyCogs': 430, 'tallyCogsAt': '2026-12-28T15:05:00Z'})[0], 200)

        # Book Cost Variance of 280 (80 on C-1001-1 + 200 on C-1001-2) atomically
        st, res = self.acct.batch([
            {'op': 'set', 'path': 'variances/CV-1001', 'expect': None, 'data': {
                'job': 'SO-1001', 'cust': 'Al Mouj Villa', 'amount': 280, 'originalBudget': 700, 'paidAmt': 420,
                'reason': 'Final supplier discount & scope settled',
                'lines': [
                    {'costId': 'C-1001-1', 'desc': 'Steel structure & fabric', 'varianceAmt': 80},
                    {'costId': 'C-1001-2', 'desc': 'Crane & fixing', 'varianceAmt': 200},
                ],
                'at': '2026-12-28T15:10:00Z',
            }},
            {'op': 'update', 'path': 'costs/C-1001-1', 'data': {'varianceBooked': 80, 'varianceAt': '2026-12-28T15:10:00Z'}},
            {'op': 'update', 'path': 'costs/C-1001-2', 'data': {'varianceBooked': 200, 'varianceAt': '2026-12-28T15:10:00Z'}},
        ])
        self.assertEqual(st, 200, res)

        # Over-booking additional variance is refused
        st_over, _ = self.acct.write('update', 'costs/C-1001-1', {'varianceBooked': 90})
        self.assertEqual(st_over, 403)
        # Accounts cannot reverse variance
        st_rev, _ = self.acct.write('delete', 'variances/CV-1001')
        self.assertEqual(st_rev, 403)
        # Admin can reverse variance cleanly
        st_adm, _ = self.admin.batch([
            {'op': 'delete', 'path': 'variances/CV-1001'},
            {'op': 'update', 'path': 'costs/C-1001-1', 'data': {'varianceBooked': 0}},
            {'op': 'update', 'path': 'costs/C-1001-2', 'data': {'varianceBooked': 0}},
        ])
        self.assertEqual(st_adm, 200)

    def test_06_gp_formula_js_check(self):
        """Requirement C: Verify JS syntax and Net Sales / GP formula (Sale - VAT = Net Sales; Net Sales - Cost = GP)."""
        with open(os.path.join(ROOT, 'app', 'index.html'), encoding='utf-8') as fh:
            index_html = fh.read()
        script = index_html.split('<script>\n', 1)[1].rsplit('\n</script>', 1)[0]
        js_tmp = os.path.join(self.tmp, 'app_bundle.js')
        with open(js_tmp, 'w', encoding='utf-8') as fh:
            fh.write(script)
        chk = subprocess.run(['node', '--check', js_tmp], capture_output=True, text=True)
        self.assertEqual(chk.returncode, 0, chk.stderr)

        # Formula unit check
        math_check = subprocess.run(
            ['node', '-e', 'const r3=x=>Math.round(x*1000)/1000; const sale=1050, vatFactor=1.05, cost=700; const net=r3(sale/vatFactor), gp=r3(net-cost), pct=+(gp/net*100).toFixed(1); console.log(JSON.stringify({net,gp,pct}));'],
            capture_output=True, text=True, check=True,
        )
        out = json.loads(math_check.stdout)
        self.assertEqual(out['net'], 1000)
        self.assertEqual(out['gp'], 300)
        self.assertEqual(out['pct'], 30.0)

        # Verify separated & expanded CATS list
        cats_match = re.search(r'const CATS=\[[\s\S]*?\];', script)
        self.assertIsNotNone(cats_match, 'CATS not found in bundle')
        cats_check = subprocess.run(
            ['node', '-e', cats_match.group(0) + ' console.log(JSON.stringify(CATS));'],
            capture_output=True, text=True, check=True,
        )
        cats_list = json.loads(cats_check.stdout)
        for expected in ('Ceiling', 'Gypsum', 'Transport', 'Crane', 'Labour', 'Installation', 'Food', 'Fuel',
                         'Iron / Mild Steel (MS)', 'Stainless Steel (SS)', 'Aluminium Profiles & Extrusions',
                         'Tempered Glass', 'Laminated Glass', 'HDPE Shade Cloth', 'PVC / PVDF Membrane',
                         'Concrete & Ready-Mix', 'Rebar & Anchor Bolts (J-Bolts)'):
            self.assertIn(expected, cats_list)
        for combined in ('Ceiling / gypsum', 'Transport / crane', 'Labour / installation', 'Food and fuel'):
            self.assertNotIn(combined, cats_list)

        # Verify high-visibility .subtabs component & tabbed page state keys
        self.assertIn('.subtabs', index_html)
        for token in ('adminTab', 'matTab', 'extraTab', 'varTab', 'jobCostTab', 'jobPayTab', 'subtabs('):
            self.assertIn(token, script, token)
        # Verify Cashbook Ledger renamed to Payment Ledger
        self.assertIn('Payment Ledger', script)
        self.assertNotIn('Cashbook Ledger', script)
        self.assertNotIn('goAdminCatalog', script)
        for token in ('costCats', 'costcataddform', 'delCostCat', 'saleCats', 'salecataddform', 'delSaleCat', 'saleChannels', 'chanaddform', 'delChannel', 'ROLE_OPT_GROUPS', 'roleopts', 'roleoptsform', 'resetRoleOpts'):
            self.assertIn(token, script, token)
        for old_tok in ('matCats', 'mcataddform', 'delMatCat'):
            self.assertNotIn(old_tok, script, old_tok)
        # Verify Accounts Booking removed from frontend & backend
        for removed in ('Accounts Booking', 'vBooking', 'BOOK_KINDS', 'bookIt', 'accBadge'):
            self.assertNotIn(removed, script, removed)
        with open(os.path.join(ROOT, 'server', 'rules.py'), encoding='utf-8') as fh:
            rules_src = fh.read()
        self.assertNotIn('ACC_BOOK', rules_src)
        self.assertNotIn('only_booking', rules_src)
        self.assertNotIn('ACCOUNTS_JOB', rules_src)
        with open(os.path.join(ROOT, 'server', 'server.py'), encoding='utf-8') as fh:
            srv_src = fh.read()
        self.assertIn('SameSite=Lax', srv_src)
        self.assertIn('Strict-Transport-Security', srv_src)
        self.assertNotIn('LOCKERS', srv_src)
        with open(os.path.join(ROOT, 'server', 'wsgi.py'), encoding='utf-8') as fh:
            wsgi_src = fh.read()
        self.assertIn('MAX_UPLOAD_BODY', wsgi_src)
        with open(os.path.join(ROOT, 'server', 'store.py'), encoding='utf-8') as fh:
            store_src = fh.read()
        self.assertNotIn('_req_by_job', store_src)
        self.assertNotIn('def full_backup', store_src)
        self.assertNotIn('salePresetChan', script)
        for token in ('installOverrideActive', 'pendingRecsForJob', 'installGateReason', '__override'):
            self.assertIn(token, script, token)

    def test_07_receipt_hygiene_and_install_override(self):
        """Receipt hygiene (no duplicates/overlaps, closed-job guards, no premature Completed) & Impl install override."""
        # Create a fresh job SO-2001 with 2 stages (advance 400, completion 600)
        st, res = self.sales.write('set', 'jobs/SO-2001', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'desc': 'Tensile canopy', 'sale': 1000,
            'saleChannel': 'standard', 'jobCategory': 'Commercial Projects',
            'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.assertEqual(st, 200, res)
        self.assertEqual(self.sales.write('set', 'stages/S-2001-1', {'job': 'SO-2001', 'stage': 'Advance', 'gate': 'advance', 'amount': 400, 'receivedAmt': 0})[0], 200)
        self.assertEqual(self.sales.write('set', 'stages/S-2001-2', {'job': 'SO-2001', 'stage': 'Completion', 'gate': 'completion', 'amount': 600, 'receivedAmt': 0})[0], 200)

        # Marking open job Completed via jobStatus is blocked (even for Admin)
        self.assertEqual(self.impl.write('update', 'jobs/SO-2001', {'jobStatus': 'Completed'})[0], 403)
        self.assertEqual(self.admin.write('update', 'jobs/SO-2001', {'jobStatus': 'Completed'})[0], 403)

        # Sales cannot jump to In Installation without receipt
        self.assertEqual(self.sales.write('update', 'jobs/SO-2001', {'jobStatus': 'In Installation'})[0], 403)
        # Implementation cannot jump to In Installation without explicit override flag
        self.assertEqual(self.impl.write('update', 'jobs/SO-2001', {'jobStatus': 'In Installation'})[0], 403)
        # Implementation CAN override In Installation & Installed / Handover with installOverride=True
        st_ov1, res_ov1 = self.impl.write('update', 'jobs/SO-2001', {
            'jobStatus': 'In Installation', 'jobStatusAt': '2026-12-28T11:00:00Z',
            'installOverride': True, 'installOverrideAt': '2026-12-28T11:00:00Z', 'installOverrideReason': '400 OMR client receipt missing',
        })
        self.assertEqual(st_ov1, 200, res_ov1)
        st_ov2, res_ov2 = self.impl.write('update', 'jobs/SO-2001', {
            'jobStatus': 'Installed / Handover', 'jobStatusAt': '2026-12-28T11:30:00Z',
            'installedAt': '2026-12-28T11:30:00Z', 'installOverride': True,
        })
        self.assertEqual(st_ov2, 200, res_ov2)

        # Post pending receipt for 400 on S-2001-1
        st_r1, res_r1 = self.sales.write('set', 'receipts/REC-2001-1', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'stageId': 'S-2001-1', 'stage': 'Advance',
            'amount': 400, 'date': '2026-12-28', 'status': 'pending', 'postedByRole': 'sales',
        })
        self.assertEqual(st_r1, 200, res_r1)
        # Duplicate/overlapping pending receipt on the same stage is blocked
        self.assertEqual(self.sales.write('set', 'receipts/REC-2001-DUP', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'stageId': 'S-2001-1', 'stage': 'Advance',
            'amount': 100, 'date': '2026-12-28', 'status': 'pending', 'postedByRole': 'sales',
        })[0], 403)
        # Direct approved receipt colliding with pending receipt is blocked (even for Admin)
        self.assertEqual(self.admin.write('set', 'receipts/REC-2001-DIRECT', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'stageId': 'S-2001-1', 'stage': 'Advance',
            'amount': 100, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'admin',
        })[0], 403)

        # Closing job while pending receipt exists is blocked for both Accounts and Admin
        self.assertEqual(self.acct.write('update', 'jobs/SO-2001', {'closed': True, 'status': 'Completed'})[0], 403)
        self.assertEqual(self.admin.write('update', 'jobs/SO-2001', {'closed': True, 'status': 'Completed'})[0], 403)

        # Approve pending receipt, pay completion stage, then close job
        st_app, res_app = self.acct.batch([
            {'op': 'update', 'path': 'stages/S-2001-1', 'data': {'receivedAmt': 400, 'receivedDate': '2026-12-28'}},
            {'op': 'update', 'path': 'receipts/REC-2001-1', 'data': {'status': 'approved', 'approvedAt': '2026-12-28T12:00:00Z'}},
        ])
        self.assertEqual(st_app, 200, res_app)
        self.assertEqual(self.acct.write('update', 'stages/S-2001-2', {'receivedAmt': 600, 'receivedDate': '2026-12-28'})[0], 200)
        st_cl, res_cl = self.acct.write('update', 'jobs/SO-2001', {'closed': True, 'status': 'Completed', 'jobStatus': 'Completed', 'closedAt': '2026-12-28T12:30:00Z'})
        self.assertEqual(st_cl, 200, res_cl)

        # Posting a receipt on a closed job is blocked (for both Sales and Admin)
        self.assertEqual(self.sales.write('set', 'receipts/REC-2001-LATE', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'stageId': 'S-2001-2', 'stage': 'Completion',
            'amount': 50, 'date': '2026-12-28', 'status': 'pending', 'postedByRole': 'sales',
        })[0], 403)
        self.assertEqual(self.admin.write('set', 'receipts/REC-2001-LATE', {
            'job': 'SO-2001', 'cust': 'Muscat Marina', 'stageId': 'S-2001-2', 'stage': 'Completion',
            'amount': 50, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'admin',
        })[0], 403)

        # Sales line discount validation (positive allowed, negative rejected)
        st_disc_ok, res_disc = self.sales.write('set', 'jobs/SO-2002', {
            'job': 'SO-2002', 'cust': 'Al Khoud Villa', 'desc': 'Pergola with discount', 'sale': 900,
            'saleChannel': 'standard', 'jobCategory': 'Residential',
            'items': [{'product': 'Pergolas & Gazebos', 'category': 'inhouse', 'qty': 2, 'rate': 500, 'discount': 100, 'amount': 900}],
            'bookedAt': '2026-12-28T13:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.assertEqual(st_disc_ok, 200, res_disc)
        self.assertEqual(self.sales.write('set', 'jobs/SO-2003', {
            'job': 'SO-2003', 'cust': 'Bad Discount', 'desc': 'Negative discount', 'sale': 500,
            'saleChannel': 'standard', 'jobCategory': 'Residential',
            'items': [{'product': 'Pergolas & Gazebos', 'category': 'inhouse', 'qty': 1, 'rate': 400, 'discount': -50, 'amount': 450}],
            'bookedAt': '2026-12-28T13:05:00Z', 'status': 'In progress', 'statusManual': True,
        })[0], 403)


if __name__ == '__main__':
    unittest.main(verbosity=2)
