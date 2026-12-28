#!/usr/bin/env python3
"""End-to-end API, permissions, sales-isolation, and workflow tests for Shades-CRM.
Standard library only:
    python tests/test_server.py
"""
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
PORT = 8768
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
        return status, raw.decode(), headers

    def form(self, path, **fields):
        return self.request(
            path,
            urllib.parse.urlencode(fields).encode(),
            {'Content-Type': 'application/x-www-form-urlencoded'},
        )

    def login(self, name, password='password-123'):
        return self.form('/login', username=name, password=password)[0] == 303

    def write(self, op, path, data=None):
        status, _, _ = self.request(
            '/api/write',
            json.dumps({'op': op, 'path': path, 'data': data}).encode(),
            {'Content-Type': 'application/json', 'X-CRM': '1'},
        )
        return status

    def post_json(self, path, data):
        status, text, headers = self.request(
            path,
            json.dumps(data).encode(),
            {'Content-Type': 'application/json', 'X-CRM': '1'},
        )
        return status, json.loads(text) if text.startswith('{') else text, headers

    def doc_raw(self, path):
        status, text, _ = self.request('/api/doc?path=' + urllib.parse.quote(path))
        return status, json.loads(text)

    def doc(self, path):
        return self.doc_raw(path)[1]['data']

    def sync(self, since=0):
        return json.loads(self.request(f'/api/sync?since={since}')[1])

    def csrf(self):
        return re.search(r'name="csrf" value="([0-9a-f]+)"', self.request('/account')[1]).group(1)


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        env = {
            **os.environ,
            'CRM_DB': os.path.join(cls.tmp, 'shades-test.sqlite'),
            'CRM_PORT': str(PORT),
            'CRM_SETUP_CODE': 'SHADESTEST1',
        }
        cls.env = env
        cls.server = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, 'server', 'server.py')],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        health_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
        for _ in range(100):
            try:
                health_open(BASE + '/health', timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        try:
            cls.owner = Client()
            status = cls.owner.form(
                '/setup',
                code='SHADESTEST1',
                name='Owner',
                username='owner',
                password='password-123',
                seed='1',
            )[0]
            assert status == 303, f'Setup failed with status {status}'
            token = cls.owner.csrf()
            for name, role in (
                ('sales', 'sales'),
                ('impl', 'impl'),
                ('acct', 'accounts'),
                ('norole', ''),
                ('admin2', 'admin'),
            ):
                cls.owner.form(
                    '/users',
                    csrf=token,
                    do='add',
                    name=name.title(),
                    username=name,
                    password='password-123',
                    role=role,
                )
            cls.who = {}
            for name in ('sales', 'impl', 'acct', 'norole', 'admin2'):
                cls.who[name] = Client()
                assert cls.who[name].login(name), f'Login failed for {name}'
        except Exception:
            cls.server.terminate()
            cls.server.wait()
            shutil.rmtree(cls.tmp, ignore_errors=True)
            raise

    @classmethod
    def tearDownClass(cls):
        cls.server.terminate()
        cls.server.wait()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_seed_defaults(self):
        docs = {d['p']: d['d'] for d in self.owner.sync()['docs']}
        group = lambda c: [v for p, v in docs.items() if p.startswith(c + '/')]
        self.assertEqual(len(group('jobs')), 0)
        self.assertEqual(len(group('costs')), 0)
        self.assertEqual(len(group('payments')), 0)
        self.assertEqual(len(group('stages')), 0)
        self.assertEqual(len(group('materials')), 0)
        settings = docs['meta/settings']
        self.assertEqual(settings['brand'], 'Shades CRM')
        self.assertEqual(settings['currency'], 'OMR')
        self.assertNotIn('endDate', settings)
        self.assertEqual(settings['fabDays'], 10)
        self.assertEqual(settings['paintDays'], 3)
        self.assertEqual(settings['vatPct'], 5)
        self.assertEqual(settings['deliverDays'], 25)
        self.assertFalse(settings['salesSeesCost'])
        with open(os.path.join(ROOT, 'data', 'shades-crm-data.json'), encoding='utf-8') as fh:
            seed_txt = fh.read()
        for forbidden in ('endDate', '2026-12-31', 'carpentry', 'BNT'):
            self.assertNotIn(forbidden, seed_txt)

    def test_02_signed_out_gets_nothing(self):
        anon = Client()
        self.assertEqual(anon.request('/api/sync')[0], 401)
        self.assertEqual(anon.request('/')[0], 303)
        self.assertEqual(anon.request('/users')[0], 303)
        self.assertEqual(anon.write('set', 'jobs/1', {}), 401)
        self.assertFalse(Client().login('owner', 'wrong-password'))
        self.assertEqual(
            anon.form('/setup', code='SHADESTEST1', name='x', username='intruder', password='password-123')[0],
            303,
        )
        self.assertFalse(Client().login('intruder'))

    def test_03_cookie_and_headers(self):
        client = Client()
        headers = client.form('/login', username='sales', password='password-123')[2]
        self.assertIn('HttpOnly', headers['Set-Cookie'])
        self.assertIn('SameSite=Strict', headers['Set-Cookie'])
        self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
        body = json.dumps({'op': 'set', 'path': 'log/x', 'data': {}}).encode()
        self.assertEqual(client.request('/api/write', body, {'Content-Type': 'application/json'})[0], 403)
        self.assertEqual(client.request('/api/write', body, {'X-CRM': '1', 'Origin': 'http://evil.example'})[0], 403)

    def test_04_no_role_sees_nothing(self):
        client = self.who['norole']
        paths = [d['p'] for d in client.sync()['docs']]
        self.assertFalse([p for p in paths if p.split('/')[0] in ('jobs', 'costs', 'payments', 'stages', 'suppliers')])
        self.assertIsNone(client.doc('meta/nonexistent'))
        self.assertEqual(client.write('set', 'log/zz', {'action': 'x'}), 403)

    def test_05_products_channels_and_categories(self):
        sales = self.who['sales']
        # Book a job with five products, variations, customSpec, Commercial Sales Admin & Commercial Projects
        items = [
            {'product': 'Pergola', 'category': 'fab', 'variation': '5x4 m', 'customSpec': '', 'qty': 2, 'rate': 450, 'amount': 900, 'note': 'Grey finish'},
            {'product': 'Shade', 'category': 'fab', 'variation': 'Custom Size', 'customSpec': '210x200cm', 'qty': 1, 'rate': 650, 'amount': 650, 'note': 'Hip shade'},
            {'product': 'Decking', 'category': 'fab', 'variation': '20 sqm', 'customSpec': '', 'qty': 1, 'rate': 1200, 'amount': 1200, 'note': 'WPC'},
            {'product': 'Roof', 'category': 'fab', 'variation': 'Custom', 'customSpec': '240x45x55cm Matte', 'qty': 1, 'rate': 320, 'amount': 320, 'note': ''},
            {'product': '3rd Party', 'category': 'thirdparty', 'itemName': 'LED strip', 'supplier': 'Lighting Co', 'variation': 'Imported', 'customSpec': 'LED strip and driver', 'qty': 4, 'rate': 45, 'amount': 180, 'note': 'Lighting Co'},
        ]
        job_comm = {
            'job': '2001',
            'cust': 'Al Noor Towers',
            'phone': '+971500000001',
            'loc': 'Business Bay',
            'desc': 'Courtyard pergolas and lighting',
            'sale': 3412.5,
            'saleChannel': 'commercial_admin',
            'jobCategory': 'Commercial Projects',
            'items': items,
            'bookedAt': '2026-03-01T09:00:00Z',
            'costingPending': True,
        }
        self.assertEqual(sales.write('set', 'jobs/2001', job_comm), 200)
        saved_comm = self.owner.doc('jobs/2001')
        self.assertEqual(saved_comm['saleChannel'], 'commercial_admin')
        self.assertEqual(saved_comm['jobCategory'], 'Commercial Projects')
        self.assertEqual([i['product'] for i in saved_comm['items']], ['Pergola', 'Shade', 'Decking', 'Roof', '3rd Party'])

        # Book an Events job via Sales By Admin
        job_evt = {
            'job': '2002',
            'cust': 'Expo Pavilion',
            'desc': 'Event pavilion shades',
            'sale': 2100,
            'saleChannel': 'sales_admin',
            'jobCategory': 'Events',
            'items': [
                {'product': 'Pergola', 'category': 'fab', 'variation': 'Other', 'customSpec': 'Reception Pod 3.2m', 'qty': 2, 'rate': 500, 'amount': 1000, 'note': ''},
                {'product': 'Decking', 'category': 'fab', 'variation': 'Other', 'customSpec': '45 sqm', 'qty': 1, 'rate': 1000, 'amount': 1000, 'note': ''},
            ],
            'bookedAt': '2026-03-02T10:00:00Z',
            'costingPending': True,
        }
        self.assertEqual(sales.write('set', 'jobs/2002', job_evt), 200)
        self.assertEqual(self.owner.doc('jobs/2002')['saleChannel'], 'sales_admin')
        self.assertEqual(self.owner.doc('jobs/2002')['jobCategory'], 'Events')

        # Reject an item without a category, invalid saleChannel, invalid jobCategory
        self.assertEqual(sales.write('set', 'jobs/2099', {**job_evt, 'job': '2099', 'saleChannel': 'unknown_channel'}), 403)
        self.assertEqual(sales.write('set', 'jobs/2099', {**job_evt, 'job': '2099', 'jobCategory': 'Unknown Category'}), 403)
        self.assertEqual(
            sales.write('set', 'jobs/2099', {**job_evt, 'job': '2099', 'items': [{'product': 'Pergola', 'qty': 1, 'rate': 100, 'amount': 100}]}),
            403,
        )

    def test_06_commercial_events_costs_suppliers_and_sales_read_isolation(self):
        sales, impl, acct = self.who['sales'], self.who['impl'], self.who['acct']

        # Implementation adds suppliers & cost lines across fabrication, painting and other for Commercial Projects & Events
        self.assertEqual(impl.write('set', 'suppliers/SUP-1', {'name': 'Emirates Timber LLC', 'cat': 'Iron / MS'}), 200)
        self.assertEqual(impl.write('set', 'suppliers/SUP-2', {'name': 'Expo Rigging Co', 'cat': 'Event Setup / Rigging'}), 200)
        self.assertEqual(
            impl.write(
                'set',
                'costs/C-2001-fab',
                {
                    'job': '2001',
                    'kind': 'material',
                    'element': 'fab',
                    'cat': 'Iron / MS',
                    'supplier': 'Emirates Timber LLC',
                    'desc': 'Box section 100x50',
                    'qty': 20,
                    'rate': 18.5,
                    'ex': 370,
                    'vat': 18.5,
                    'total': 388.5,
                },
            ),
            200,
        )
        self.assertEqual(
            impl.write(
                'set',
                'costs/C-2001-pnt',
                {
                    'job': '2001',
                    'kind': 'third',
                    'element': 'paint',
                    'cat': 'Powder coating / painting',
                    'supplier': 'Emirates Timber LLC',
                    'desc': 'Powder coating, matte',
                    'ex': 200,
                    'vat': 10,
                    'total': 210,
                },
            ),
            200,
        )
        self.assertEqual(
            impl.write(
                'set',
                'costs/C-2002-evt',
                {
                    'job': '2002',
                    'kind': 'third',
                    'element': 'other',
                    'cat': 'Event Setup / Rigging',
                    'supplier': 'Expo Rigging Co',
                    'desc': 'Rigging & overnight crew',
                    'ex': 300,
                    'vat': 15,
                    'total': 315,
                },
            ),
            200,
        )

        # Payment request + payment on C-2001-fab so payments & requests exist
        self.assertEqual(
            impl.write('set', 'requests/PR-2001', {
                'no': 'PR-2001',
                'at': '2026-03-03T10:00:00Z',
                'lines': [{'costId': 'C-2001-fab', 'job': '2001', 'desc': 'Box section 100x50', 'amount': 388.5}],
            }),
            200,
        )
        self.assertEqual(
            acct.write('set', 'payments/PAY-2001', {'job': '2001', 'costId': 'C-2001-fab', 'requestId': 'PR-2001', 'amount': 388.5}),
            200,
        )
        # Admin sets tallyCogs on job 2001
        self.assertEqual(self.owner.write('update', 'jobs/2001', {'tallyCogs': 598.5}), 200)

        # ---- Sales Read-Isolation when salesSeesCost is False ----
        sync_docs = {d['p']: d['d'] for d in sales.sync()['docs']}
        # Suppliers: names only (for the dropdown on sale lines), never contact details, trade or terms.
        self.assertEqual(sync_docs['suppliers/SUP-1'], {'name': 'Emirates Timber LLC'})
        self.assertEqual(sales.doc('suppliers/SUP-2'), {'name': 'Expo Rigging Co'})
        # Sales may add a new supplier, but not change or delete an existing one.
        self.assertEqual(sales.write('set', 'suppliers/SUP-SALES', {'name': 'Added By Sales'}), 200)
        self.assertEqual(sales.write('set', 'suppliers/SUP-1', {'name': 'Renamed'}), 403)
        self.assertEqual(sales.write('delete', 'suppliers/SUP-1'), 403)
        self.assertEqual(sales.write('set', 'suppliers/SUP-BLANK', {'name': '  '}), 403)
        for hidden_prefix in ('costs/', 'payments/', 'requests/'):
            self.assertFalse(
                [p for p in sync_docs if p.startswith(hidden_prefix)],
                f'Sales sync leaked {hidden_prefix} when salesSeesCost=False',
            )
        self.assertIn('jobs/2001', sync_docs)
        self.assertNotIn('tallyCogs', sync_docs['jobs/2001'])

        for hidden_doc in ('costs/C-2001-fab', 'payments/PAY-2001', 'requests/PR-2001'):
            res = sales.doc_raw(hidden_doc)[1]
            self.assertFalse(res['exists'], f'Sales /api/doc leaked {hidden_doc}')
            self.assertIsNone(res['data'])
        self.assertNotIn('tallyCogs', sales.doc('jobs/2001'))

        # Admin toggles salesSeesCost -> True, sales sees everything
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': True}), 200)
        sync_open = {d['p']: d['d'] for d in sales.sync()['docs']}
        self.assertIn('costs/C-2001-fab', sync_open)
        self.assertIn('payments/PAY-2001', sync_open)
        self.assertIn('requests/PR-2001', sync_open)
        self.assertIn('suppliers/SUP-1', sync_open)
        self.assertEqual(sync_open['jobs/2001'].get('tallyCogs'), 598.5)
        self.assertEqual(sales.doc('costs/C-2001-fab')['total'], 388.5)

        # Toggle back to False and confirm isolation re-engages
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': False}), 200)
        self.assertIsNone(sales.doc('costs/C-2001-fab'))
        self.assertNotIn('tallyCogs', sales.doc('jobs/2001'))

    def test_07_elements_gates_requests_receipts_and_closure(self):
        sales, impl, acct = self.who['sales'], self.who['impl'], self.who['acct']

        # Create job 2003 with fabrication, painting and other lines to test delivery_unlocked()
        self.assertEqual(
            sales.write(
                'set',
                'jobs/2003',
                {
                    'job': '2003',
                    'cust': 'Palm Villa',
                    'desc': 'Pergola and roof',
                    'sale': 1050,
                    'saleChannel': 'standard',
                    'jobCategory': 'Residential',
                    'items': [{'product': 'Pergola', 'category': 'fab', 'variation': '4x3 m', 'customSpec': '', 'qty': 1, 'rate': 1000, 'amount': 1000, 'note': ''}],
                    'bookedAt': '2026-03-05T08:00:00Z',
                    'costingPending': True,
                },
            ),
            200,
        )
        self.assertEqual(sales.write('set', 'stages/S2003-1', {'job': '2003', 'amount': 700, 'receivedAmt': 0, 'gate': 'advance'}), 200)
        self.assertEqual(sales.write('set', 'stages/S2003-2', {'job': '2003', 'amount': 350, 'receivedAmt': 0, 'gate': 'completion'}), 200)

        # Add fabrication, painting and other ('Transport / crane') lines
        self.assertEqual(
            impl.write('set', 'costs/C-2003-fab', {'job': '2003', 'element': 'fab', 'cat': 'Iron / MS', 'total': 200, 'ex': 200}),
            200,
        )
        self.assertEqual(
            impl.write('set', 'costs/C-2003-pnt', {'job': '2003', 'element': 'paint', 'cat': 'Powder coating / painting', 'total': 100, 'ex': 100}),
            200,
        )
        self.assertEqual(
            impl.write('set', 'costs/C-2003-log', {'job': '2003', 'element': 'other', 'cat': 'Transport / crane', 'total': 80, 'ex': 80}),
            200,
        )

        # Costing submission + days
        self.assertEqual(
            impl.write('update', 'jobs/2003', {'costingDoneAt': '2026-03-06T08:00:00Z', 'fabDays': 8, 'paintDays': 4}),
            200,
        )
        # Sheet is locked after costing submission
        self.assertEqual(impl.write('update', 'costs/C-2003-fab', {'total': 210}), 403)
        self.assertEqual(sales.write('update', 'jobs/2003', {'sale': 9999}), 403)

        # Fabrication and painting done
        self.assertEqual(impl.write('update', 'jobs/2003', {'fabDoneAt': '2026-03-10T08:00:00Z'}), 200)
        self.assertEqual(impl.write('update', 'jobs/2003', {'paintDoneAt': '2026-03-12T08:00:00Z'}), 200)
        # Undo requires Admin
        self.assertEqual(impl.write('update', 'jobs/2003', {'fabDoneAt': None}), 403)

        # Delivery blocked while fabrication/painting are unpaid and no deliveryDate
        self.assertEqual(impl.write('update', 'jobs/2003', {'deliveredAt': '2026-03-14T08:00:00Z'}), 403)

        # Pay ONLY fabrication and painting (leave 'other' Transport / crane unpaid, and NO deliveryDate!)
        self.assertEqual(
            impl.write(
                'set',
                'requests/PR-2003',
                {'no': 'PR-2003', 'lines': [{'costId': 'C-2003-fab', 'job': '2003', 'amount': 200}, {'costId': 'C-2003-pnt', 'job': '2003', 'amount': 100}]},
            ),
            200,
        )
        self.assertEqual(acct.write('set', 'payments/PAY-2003-1', {'job': '2003', 'costId': 'C-2003-fab', 'requestId': 'PR-2003', 'amount': 200}), 200)
        self.assertEqual(acct.write('set', 'payments/PAY-2003-2', {'job': '2003', 'costId': 'C-2003-pnt', 'requestId': 'PR-2003', 'amount': 100}), 200)

        # Now delivery IS unlocked even though C-2003-log ('other') is unpaid and deliveryDate is unset
        self.assertEqual(impl.write('update', 'jobs/2003', {'deliveredAt': '2026-03-14T08:00:00Z'}), 200)

        # Install gate blocked until advance stage receipt is recorded
        self.assertEqual(impl.write('update', 'jobs/2003', {'installedAt': '2026-03-15T08:00:00Z'}), 403)
        self.assertEqual(acct.write('update', 'stages/S2003-1', {'receivedAmt': 800}), 403)  # over stage amount
        self.assertEqual(acct.write('update', 'stages/S2003-1', {'receivedAmt': 700}), 200)
        self.assertEqual(acct.write('update', 'stages/S2003-1', {'receivedAmt': 0}), 403)  # undo is Admin

        # Now installation succeeds
        self.assertEqual(impl.write('update', 'jobs/2003', {'installedAt': '2026-03-15T08:00:00Z'}), 200)

        # Closure blocked while 350 completion balance remains
        self.assertEqual(acct.write('update', 'jobs/2003', {'closed': True}), 403)
        self.assertEqual(acct.write('update', 'stages/S2003-2', {'receivedAmt': 350}), 200)
        self.assertEqual(acct.write('update', 'jobs/2003', {'closed': True}), 200)
        self.assertEqual(acct.write('update', 'jobs/2003', {'closed': False}), 403)  # reopen is Admin

    def test_08_lease(self):
        def take(client, holder):
            body = json.dumps({'path': 'requests/PR-0777', 'holder': holder, 'ttlMs': 3000}).encode()
            return json.loads(client.request('/api/acquire', body, {'X-CRM': '1'})[1])['acquired']

        self.assertTrue(take(self.who['impl'], 'a'))
        self.assertFalse(take(self.who['acct'], 'b'))

    def test_09_owner_protected_and_disable(self):
        admin2 = self.who['admin2']
        owner_id = json.loads(self.owner.request('/api/me')[1])['id']
        admin2.form('/users', csrf=admin2.csrf(), do='reset', id=owner_id, password='taken-over-123')
        self.assertTrue(Client().login('owner'))
        sales_id = json.loads(self.who['sales'].request('/api/me')[1])['id']
        self.owner.form('/users', csrf=self.owner.csrf(), do='disable', id=sales_id)
        self.assertEqual(self.who['sales'].request('/api/sync')[0], 401)
        self.assertFalse(Client().login('sales'))

    def test_10_backup_roundtrip(self):
        out = os.path.join(self.tmp, 'out.json')
        manage = os.path.join(ROOT, 'server', 'manage.py')
        subprocess.run([sys.executable, manage, 'export', out], env=self.env, check=True, stdout=subprocess.DEVNULL)
        with open(out, encoding='utf-8') as fh:
            data = json.load(fh)
        self.assertEqual(data['app'], 'shades-crm')
        env2 = {**self.env, 'CRM_DB': os.path.join(self.tmp, 'second.sqlite')}
        subprocess.run([sys.executable, manage, 'import', out], env=env2, check=True, stdout=subprocess.DEVNULL)
        again = os.path.join(self.tmp, 'again.json')
        subprocess.run([sys.executable, manage, 'export', again], env=env2, check=True, stdout=subprocess.DEVNULL)
        with open(again, encoding='utf-8') as fh:
            second = json.load(fh)
        for coll in ('jobs', 'costs', 'payments', 'stages', 'suppliers', 'materials', 'requests', 'cashbooks', 'receipts', 'meta'):
            self.assertEqual(data['collections'][coll], second['collections'][coll], coll)

    def test_11_login_lockout(self):
        for _ in range(5):
            Client().login('acct', 'wrong-password')
        self.assertFalse(Client().login('acct'))

    def test_12_drawing_attachments_upload_and_serve(self):
        import base64
        sales, impl, acct, norole = (
            self.who['sales'], self.who['impl'], self.who['acct'], self.who['norole']
        )
        # Re-enable sales if disabled by test_09 (test_09 disables sales, so re-enable via owner first)
        sales_id = json.loads(self.owner.request('/api/sync?since=0')[1])
        u_sales = next((d['p'].split('/')[1] for d in sales_id['docs'] if d['p'].startswith('roles/') and d['d'].get('role') == 'sales'), None)
        if u_sales:
            self.owner.form('/users', csrf=self.owner.csrf(), do='enable', id=u_sales)
        sales_live = Client()
        self.assertTrue(sales_live.login('sales'))

        png_bytes = b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'
        dwg_bytes = b'AC1032-DWG-BINARY'
        pdf_bytes = b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'

        # Reject unauthorized roles & signed-out
        self.assertEqual(Client().post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': base64.b64encode(png_bytes).decode()})[0], 401)
        self.assertEqual(acct.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': base64.b64encode(png_bytes).decode()})[0], 403)
        self.assertEqual(norole.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'a.png', 'dataBase64': base64.b64encode(png_bytes).decode()})[0], 403)

        # Reject invalid extension, invalid kind, oversized >5MB
        self.assertEqual(impl.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'bad.exe', 'dataBase64': base64.b64encode(b'MZ').decode()})[0], 400)
        self.assertEqual(impl.post_json('/api/upload', {'job': '2001', 'kind': 'carpentry', 'filename': 'a.png', 'dataBase64': base64.b64encode(png_bytes).decode()})[0], 400)
        big_b64 = base64.b64encode(b'A' * (5 * 1024 * 1024 + 100)).decode()
        self.assertIn(impl.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'big.png', 'dataBase64': big_b64})[0], (400, 413))

        # Valid uploads from sales (.png, .dwg) and impl (.pdf)
        st1, r1, _ = sales_live.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'cab_elev.png', 'mime': 'image/png', 'dataBase64': base64.b64encode(png_bytes).decode()})
        self.assertEqual(st1, 200)
        st2, r2, _ = sales_live.post_json('/api/upload', {'job': '2001', 'kind': 'site', 'filename': 'sofa.dwg', 'mime': 'application/acad', 'dataBase64': base64.b64encode(dwg_bytes).decode()})
        self.assertEqual(st2, 200)
        st3, r3, _ = impl.post_json('/api/upload', {'job': '2001', 'kind': 'fabrication', 'filename': 'shop.pdf', 'mime': 'application/pdf', 'dataBase64': base64.b64encode(pdf_bytes).decode()})
        self.assertEqual(st3, 200)

        drawings = [r1['file'], r2['file'], r3['file']]
        self.assertEqual(self.owner.write('update', 'jobs/2001', {'drawings': drawings}), 200)

        # Serve files: Accounts can view inline png/pdf and attachment dwg; norole gets 403; traversal gets 400
        st_png, body_png, hdr_png = acct.request_bytes(f"/api/file?job=2001&id={r1['file']['id']}")
        self.assertEqual(st_png, 200)
        self.assertEqual(body_png, png_bytes)
        self.assertIn('inline;', hdr_png['Content-Disposition'])
        self.assertEqual(hdr_png['X-Content-Type-Options'], 'nosniff')
        self.assertIn("frame-ancestors 'self'", hdr_png['Content-Security-Policy'])

        st_dwg, body_dwg, hdr_dwg = acct.request_bytes(f"/api/file?job=2001&id={r2['file']['id']}")
        self.assertEqual(st_dwg, 200)
        self.assertEqual(body_dwg, dwg_bytes)
        self.assertIn('attachment;', hdr_dwg['Content-Disposition'])

        self.assertEqual(norole.request(f"/api/file?job=2001&id={r1['file']['id']}")[0], 403)
        self.assertEqual(acct.request('/api/file?job=2001&id=missing-id')[0], 404)
        self.assertEqual(acct.request('/api/file?job=../etc&id=1')[0], 400)

    def test_14_cashbooks_rbac_isolation_and_custody(self):
        with open(os.path.join(ROOT, 'data', 'shades-crm-data.json'), encoding='utf-8') as fh:
            seed = json.load(fh)
        self.assertEqual(seed['collections'].get('cashbooks'), {})

        acct, impl, norole, admin2 = (
            self.who['acct'], self.who['impl'], self.who['norole'], self.who['admin2']
        )
        sales_live = Client()
        self.assertTrue(sales_live.login('sales'))

        # Accounts and Admin can create/edit cashbooks; non-accounts/admin cannot; opening >= 0
        self.assertEqual(acct.write('set', 'cashbooks/CB-1', {
            'name': 'Main Cashbox', 'type': 'Cash', 'holder': 'Amina Ali', 'opening': 100, 'notes': 'Front desk',
        }), 200)
        self.assertEqual(acct.write('update', 'cashbooks/CB-1', {'notes': 'Main box'}), 200)
        self.assertEqual(acct.write('set', 'cashbooks/CB-BAD', {'name': 'Neg', 'type': 'Cash', 'opening': -5}), 403)
        self.assertEqual(admin2.write('set', 'cashbooks/CB-2', {
            'name': 'Bank Muscat', 'type': 'Bank', 'holder': 'Salim', 'opening': 2500,
        }), 200)

        for denied in (sales_live, impl, norole):
            self.assertEqual(denied.write('set', 'cashbooks/CB-NO', {'name': 'Nope', 'type': 'Cash', 'opening': 0}), 403)

        # Delete is Admin-only (Accounts denied, Admin allowed)
        self.assertEqual(acct.write('delete', 'cashbooks/CB-2'), 403)
        self.assertEqual(admin2.write('delete', 'cashbooks/CB-2'), 200)

        # Read isolation: hidden from sales when salesSeesCost=false, always hidden without a role
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': False}), 200)
        sales_sync = {d['p']: d['d'] for d in sales_live.sync(0)['docs']}
        self.assertFalse([p for p in sales_sync if p.startswith('cashbooks/')])
        self.assertIsNone(sales_live.doc('cashbooks/CB-1'))

        none_sync = {d['p']: d['d'] for d in norole.sync(0)['docs']}
        self.assertFalse([p for p in none_sync if p.startswith('cashbooks/')])
        self.assertIsNone(norole.doc('cashbooks/CB-1'))

        # Visible to sales when salesSeesCost=true, still hidden without a role
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': True}), 200)
        self.assertIsNotNone(sales_live.doc('cashbooks/CB-1'))
        self.assertIsNone(norole.doc('cashbooks/CB-1'))
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': False}), 200)

        # Received By / Paid By + Cashbook round-trip on stages and payments
        self.assertEqual(sales_live.write('set', 'jobs/2010', {
            'job': '2010', 'cust': 'Custody Client', 'phone': '91230000', 'loc': 'Muscat',
            'desc': 'Wardrobe', 'sale': 500, 'saleChannel': 'standard', 'jobCategory': 'Residential',
            'items': [{'product': 'Pergola', 'category': 'fab', 'variation': '3x3 m', 'qty': 1, 'rate': 500, 'amount': 500}],
            'bookedAt': '2026-03-10T09:00:00Z',
        }), 200)
        self.assertEqual(sales_live.write('set', 'stages/2010-1', {
            'job': '2010', 'stage': 'Full', 'amount': 500, 'receivedAmt': 0, 'gate': 'advance',
        }), 200)
        self.assertEqual(impl.write('set', 'costs/C-2010', {
            'job': '2010', 'element': 'fab', 'cat': 'Iron / MS', 'desc': 'Ply',
            'supplier': 'Oman Timber', 'ex': 100, 'vat': 5, 'total': 105,
        }), 200)
        self.assertEqual(impl.write('set', 'requests/PR-2010', {
            'no': 'PR-2010', 'at': '2026-03-10T10:00:00Z',
            'lines': [{'costId': 'C-2010', 'job': '2010', 'desc': 'Ply', 'supplier': 'Oman Timber', 'amount': 105}],
        }), 200)

        self.assertEqual(acct.write('update', 'stages/2010-1', {
            'receivedAmt': 500, 'receivedDate': '2026-03-11', 'tallyMiss': 0,
            'cashbookId': 'CB-1', 'cashbookName': 'Main Cashbox', 'receivedByName': 'Amina Ali',
        }), 200)
        st_doc = acct.doc('stages/2010-1')
        self.assertEqual(st_doc['cashbookId'], 'CB-1')
        self.assertEqual(st_doc['cashbookName'], 'Main Cashbox')
        self.assertEqual(st_doc['receivedByName'], 'Amina Ali')

        # Undo receipt clears cashbook & receivedByName
        self.assertEqual(admin2.write('update', 'stages/2010-1', {
            'receivedAmt': 0, 'receivedDate': None, 'tallyMiss': 0,
            'cashbookId': '', 'cashbookName': '', 'receivedByName': '',
        }), 200)
        st_cleared = acct.doc('stages/2010-1')
        self.assertEqual(st_cleared['cashbookId'], '')
        self.assertEqual(st_cleared['cashbookName'], '')
        self.assertEqual(st_cleared['receivedByName'], '')

        # Payment persists cashbookId, cashbookName, paidByName
        self.assertEqual(acct.write('set', 'payments/P-CB-1', {
            'job': '2010', 'costId': 'C-2010', 'requestId': 'PR-2010', 'supplier': 'Oman Timber',
            'desc': 'Ply', 'amount': 105, 'date': '2026-03-11', 'method': 'Cash',
            'cashbookId': 'CB-1', 'cashbookName': 'Main Cashbox', 'paidByName': 'Tariq',
        }), 200)
        pay_doc = acct.doc('payments/P-CB-1')
        self.assertEqual(pay_doc['cashbookId'], 'CB-1')
        self.assertEqual(pay_doc['cashbookName'], 'Main Cashbox')
        self.assertEqual(pay_doc['paidByName'], 'Tariq')

    def test_06b_extra_material_permissions_and_locked_cost_sheet(self):
        sales, impl, acct, norole = self.who['sales'], self.who['impl'], self.who['acct'], self.who['norole']
        self.assertEqual(sales.write('set', 'jobs/9001', {'job': '9001', 'cust': 'Extra Client', 'sale': 500, 'bookedAt': '2026-04-01T08:00:00Z'}), 200)
        self.assertEqual(impl.write('set', 'costs/9001-a', {'job': '9001', 'desc': 'Ply', 'total': 100}), 200)
        self.assertEqual(impl.write('update', 'jobs/9001', {'costingDoneAt': '2026-04-02T08:00:00Z'}), 200)
        line = {'job': '9001', 'extra': True, 'extraKind': 'delivery', 'desc': 'Delivery', 'total': 0}
        entry = {'job': '9001', 'kind': 'delivery', 'desc': 'Delivery', 'qty': 1, 'costId': '9001-x1'}
        # The sheet is locked for ordinary lines, open for extras.
        self.assertEqual(impl.write('set', 'costs/9001-b', {'job': '9001', 'desc': 'More ply', 'total': 5}), 403)
        self.assertEqual(sales.write('set', 'costs/9001-x1', line), 200)
        self.assertEqual(sales.write('set', 'extras/X-1', entry), 200)
        # Sales can only add: never edit a cost line, edit the log, or add an ordinary line.
        self.assertEqual(sales.write('set', 'costs/9001-x1', dict(line, total=999)), 403)
        self.assertEqual(sales.write('set', 'costs/9001-a', dict(line, desc='takeover')), 403)
        self.assertEqual(sales.write('set', 'costs/9001-c', {'job': '9001', 'desc': 'Ordinary', 'total': 5}), 403)
        self.assertEqual(sales.write('set', 'extras/X-1', dict(entry, desc='changed')), 403)
        self.assertEqual(sales.write('delete', 'extras/X-1'), 403)
        self.assertEqual(sales.write('set', 'extras/X-2', dict(entry, costId='9001-a')), 403)
        for who in (acct, norole):
            self.assertEqual(who.write('set', 'costs/9001-x2', line), 403)
            self.assertEqual(who.write('set', 'extras/X-3', entry), 403)
        # Implementation prices it later, but cannot turn an ordinary locked line into an extra.
        self.assertEqual(impl.write('set', 'costs/9001-x1', dict(line, total=25)), 200)
        self.assertEqual(impl.write('set', 'costs/9001-a', {'job': '9001', 'desc': 'Ply', 'total': 1, 'extra': True}), 403)
        self.assertEqual(impl.write('set', 'costs/9001-x1', dict(line, extra=False)), 403)
        # Sales and Accounts see the log; a person without a role does not; Sales still sees no cost.
        for who in (sales, acct, impl):
            self.assertIn('extras/X-1', [d['p'] for d in who.sync()['docs']])
        self.assertNotIn('extras/X-1', [d['p'] for d in norole.sync()['docs']])
        self.assertNotIn('costs/9001-x1', [d['p'] for d in sales.sync()['docs']])

    def test_06c_only_accounts_books_sales_costs_and_payments(self):
        sales, impl, acct, norole = self.who['sales'], self.who['impl'], self.who['acct'], self.who['norole']
        self.assertEqual(sales.write('set', 'jobs/9002', {'job': '9002', 'cust': 'Book Client', 'sale': 500, 'bookedAt': '2026-04-01T08:00:00Z'}), 200)
        self.assertEqual(impl.write('set', 'costs/9002-a', {'job': '9002', 'desc': 'Ply', 'total': 100}), 200)
        self.assertEqual(impl.write('set', 'requests/PR-9002', {'no': 'PR-9002', 'lines': [{'costId': '9002-a', 'job': '9002', 'amount': 100}]}), 200)
        self.assertEqual(impl.write('update', 'jobs/9002', {'costingDoneAt': '2026-04-02T08:00:00Z'}), 200)
        self.assertEqual(acct.write('set', 'payments/P-9002', {'job': '9002', 'costId': '9002-a', 'requestId': 'PR-9002', 'amount': 100}), 200)

        mark = {'accAt': '2026-04-03T08:00:00Z', 'accById': 'x', 'accAmt': 100}
        for path in ('jobs/9002', 'costs/9002-a', 'payments/P-9002'):
            for who in (sales, impl, norole):
                self.assertEqual(who.write('update', path, mark), 403, path)
            self.assertEqual(acct.write('update', path, mark), 200, path)
            self.assertEqual(acct.write('update', path, {'accAt': None, 'accById': None, 'accAmt': None}), 200, path)
        # Booking is all Accounts can change on a cost line or a payment.
        self.assertEqual(acct.write('update', 'costs/9002-a', dict(mark, total=1)), 403)
        self.assertEqual(acct.write('update', 'payments/P-9002', dict(mark, amount=1)), 403)
        # Nobody can create a line that is already booked.
        self.assertEqual(impl.write('set', 'costs/9002-x', {'job': '9002', 'desc': 'x', 'total': 1, 'extra': True, **mark}), 403)

    def test_06e_extra_logged_first_then_added_to_cost(self):
        sales, impl, acct, norole = self.who['sales'], self.who['impl'], self.who['acct'], self.who['norole']
        self.assertEqual(sales.write('set', 'jobs/9004', {'job': '9004', 'cust': 'Log Client', 'sale': 100, 'bookedAt': '2026-04-01T08:00:00Z'}), 200)
        entry = {'job': '9004', 'kind': 'material', 'desc': 'Screws', 'qty': 1, 'costId': ''}
        self.assertEqual(sales.write('set', 'extras/X-L', entry), 200)
        line = {'job': '9004', 'extra': True, 'extraId': 'X-L', 'desc': 'Screws', 'total': 3, 'supplier': 'Any'}
        self.assertEqual(impl.write('set', 'costs/9004-x', line), 200)
        self.assertEqual(impl.write('set', 'costs/9004-y', dict(line, extraId='X-other')), 200)
        for who in (acct, norole):
            self.assertEqual(who.write('update', 'extras/X-L', {'costId': '9004-x'}), 403)
        self.assertEqual(sales.write('update', 'extras/X-L', {'costId': '9004-y'}), 403)  # another item's line
        self.assertEqual(sales.write('update', 'extras/X-L', {'costId': '9004-x', 'desc': 'changed'}), 403)
        self.assertEqual(sales.write('update', 'extras/X-L', {'costId': '9004-x'}), 200)
        self.assertEqual(sales.write('update', 'extras/X-L', {'costId': ''}), 403)  # once added it stays

    def test_06f_general_cost_reaches_payment_requests(self):
        sales, impl, acct, norole = self.who['sales'], self.who['impl'], self.who['acct'], self.who['norole']
        gen = {'job': 'GEN', 'cust': 'General Cost', 'group': 'overhead', 'status': 'In progress', 'statusManual': True}
        if not any(d['p'] == 'jobs/GEN' for d in impl.sync()['docs']):
            for who in (acct, norole):
                self.assertEqual(who.write('set', 'jobs/GEN', gen), 403)
            self.assertEqual(impl.write('set', 'jobs/GEN', dict(gen, sale=500)), 403)
            self.assertEqual(impl.write('set', 'jobs/GEN', gen), 200)
        line = {'job': 'GEN', 'extra': True, 'extraId': 'X-G', 'desc': 'Glue', 'total': 15}
        self.assertEqual(impl.write('set', 'costs/GEN-x', line), 200)
        self.assertEqual(impl.write('set', 'requests/PR-9100', {'no': 'PR-9100', 'lines': [{'costId': 'GEN-x', 'job': 'GEN', 'amount': 15}]}), 200)
        self.assertEqual(acct.write('set', 'payments/P-9100', {'job': 'GEN', 'costId': 'GEN-x', 'requestId': 'PR-9100', 'amount': 15}), 200)

    def test_15_receipts_approval_workflow(self):
        with open(os.path.join(ROOT, 'data', 'shades-crm-data.json'), encoding='utf-8') as fh:
            seed = json.load(fh)
        self.assertEqual(seed['collections'].get('receipts'), {})

        acct, impl, norole, admin2 = (
            self.who['acct'], self.who['impl'], self.who['norole'], self.who['admin2']
        )
        sales_live = Client()
        self.assertTrue(sales_live.login('sales'))

        self.assertEqual(sales_live.write('set', 'jobs/2011', {
            'job': '2011', 'cust': 'Receipt Approval Client', 'phone': '91234444', 'loc': 'Sohar',
            'desc': 'Kitchen', 'sale': 800, 'saleChannel': 'standard', 'jobCategory': 'Residential',
            'items': [{'product': 'Pergola', 'category': 'fab', 'variation': '4x3 m', 'qty': 1, 'rate': 800, 'amount': 800}],
            'bookedAt': '2026-03-12T09:00:00Z',
        }), 200)
        self.assertEqual(sales_live.write('set', 'stages/2011-1', {
            'job': '2011', 'stage': 'Advance', 'amount': 500, 'receivedAmt': 0, 'gate': 'advance',
        }), 200)

        # Sales & Impl cannot touch stages.receivedAmt directly
        self.assertEqual(sales_live.write('update', 'stages/2011-1', {'receivedAmt': 200}), 403)
        self.assertEqual(impl.write('update', 'stages/2011-1', {'receivedAmt': 200}), 403)

        # Sales & Impl CAN post pending receipts within open balance, matching postedByRole
        self.assertEqual(sales_live.write('set', 'receipts/R-SAL-1', {
            'job': '2011', 'stageId': '2011-1', 'stage': 'Advance', 'amount': 200,
            'date': '2026-03-12', 'status': 'pending', 'postedByRole': 'sales', 'postedByName': 'Sales',
            'cashbookName': 'Main Cashbox', 'receivedByName': 'Amina Ali',
        }), 200)
        self.assertEqual(impl.write('set', 'receipts/R-IMP-1', {
            'job': '2011', 'stageId': '2011-1', 'stage': 'Advance', 'amount': 150,
            'date': '2026-03-12', 'status': 'pending', 'postedByRole': 'impl', 'postedByName': 'Impl',
        }), 200)

        # Stage remains untouched while pending; sales can read pending receipts via sync/doc
        self.assertEqual(acct.doc('stages/2011-1')['receivedAmt'], 0)
        self.assertIsNotNone(sales_live.doc('receipts/R-SAL-1'))

        # Sales & Impl rejections: > open balance, approved status, spoofed role, update, delete
        self.assertEqual(sales_live.write('set', 'receipts/R-OVER', {
            'job': '2011', 'stageId': '2011-1', 'amount': 501, 'status': 'pending', 'postedByRole': 'sales',
        }), 403)
        self.assertEqual(sales_live.write('set', 'receipts/R-APP', {
            'job': '2011', 'stageId': '2011-1', 'amount': 100, 'status': 'approved', 'postedByRole': 'sales',
        }), 403)
        self.assertEqual(impl.write('set', 'receipts/R-SPOOF', {
            'job': '2011', 'stageId': '2011-1', 'amount': 100, 'status': 'pending', 'postedByRole': 'sales',
        }), 403)
        self.assertEqual(sales_live.write('update', 'receipts/R-SAL-1', {'status': 'approved'}), 403)
        self.assertEqual(impl.write('delete', 'receipts/R-IMP-1'), 403)

        # Accounts cannot tamper with amount during approval, and cannot delete; CAN approve & reject
        self.assertEqual(acct.write('update', 'receipts/R-SAL-1', {'status': 'approved', 'amount': 250}), 403)
        self.assertEqual(acct.write('delete', 'receipts/R-SAL-1'), 403)
        self.assertEqual(acct.write('update', 'stages/2011-1', {
            'receivedAmt': 200, 'receivedDate': '2026-03-12', 'tallyMiss': 0,
            'cashbookName': 'Main Cashbox', 'receivedByName': 'Amina Ali',
        }), 200)
        self.assertEqual(acct.write('update', 'receipts/R-SAL-1', {'status': 'approved', 'approvedByName': 'Acct'}), 200)
        self.assertEqual(acct.doc('receipts/R-SAL-1')['status'], 'approved')
        self.assertEqual(acct.write('update', 'receipts/R-IMP-1', {'status': 'rejected'}), 200)
        self.assertEqual(acct.doc('receipts/R-IMP-1')['status'], 'rejected')

        # Admin can delete receipts
        self.assertEqual(admin2.write('delete', 'receipts/R-IMP-1'), 200)
        self.assertIsNone(acct.doc('receipts/R-IMP-1'))

        # Without a role, receipts can be neither read nor posted
        none_sync = {d['p']: d['d'] for d in norole.sync(0)['docs']}
        self.assertFalse([p for p in none_sync if p.startswith('receipts/')])
        self.assertIsNone(norole.doc('receipts/R-SAL-1'))
        self.assertEqual(norole.write('set', 'receipts/R-NONE', {
            'job': '2011', 'stageId': '2011-1', 'amount': 50, 'status': 'pending', 'postedByRole': 'sales',
        }), 403)


class PersistentLoginTests(unittest.TestCase):
    """90-day sliding sessions: Max-Age, survives server restart, ends on logout / disable."""
    PORT2 = 8769

    def _start(self, env):
        proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server', 'server.py')], env=env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(100):
            try:
                opener.open(f'http://127.0.0.1:{self.PORT2}/health', timeout=1)
                return proc
            except OSError:
                time.sleep(0.1)
        proc.terminate()
        self.fail('server did not start')

    def test_persistent_session(self):
        global BASE
        tmp = tempfile.mkdtemp()
        old_base = BASE
        BASE = f'http://127.0.0.1:{self.PORT2}'
        env = {**os.environ, 'CRM_DB': os.path.join(tmp, 'p.sqlite'), 'CRM_PORT': str(self.PORT2), 'CRM_SETUP_CODE': 'PERSIST1'}
        proc = self._start(env)
        try:
            owner = Client()
            _, _, hdr = owner.form('/setup', code='PERSIST1', name='Owner', username='owner', password='password-123')
            max_age = int(re.search(r'Max-Age=(\d+)', hdr['Set-Cookie']).group(1))
            self.assertGreaterEqual(max_age, 90 * 24 * 3600, '/setup cookie must last 90 days')
            self.assertIn('HttpOnly', hdr['Set-Cookie'])
            self.assertIn('SameSite=Strict', hdr['Set-Cookie'])
            token = owner.csrf()
            owner.form('/users', csrf=token, do='add', name='Worker', username='worker', password='password-123', role='impl')

            worker = Client()
            _, _, hdr2 = worker.form('/login', username='worker', password='password-123')
            self.assertGreaterEqual(int(re.search(r'Max-Age=(\d+)', hdr2['Set-Cookie']).group(1)), 90 * 24 * 3600)
            self.assertEqual(worker.request('/api/me')[0], 200)
            self.assertEqual(owner.request('/api/me')[0], 200)

            # Simulated restart: same DB, same cookies, new process
            proc.terminate()
            proc.wait()
            proc = self._start(env)
            self.assertEqual(worker.request('/api/me')[0], 200, 'worker session lost after restart')
            self.assertEqual(owner.request('/api/me')[0], 200, 'owner session lost after restart')

            # Explicit sign-out ends the session, even across the restart
            worker_out = Client()
            worker_out.login('worker')
            self.assertEqual(worker_out.request('/api/me')[0], 200)
            worker_out.form('/logout', csrf=worker_out.csrf())
            self.assertEqual(worker_out.request('/api/me')[0], 401)

            # Disabling a user kills their persistent session immediately
            worker_id = json.loads(worker.request('/api/me')[1])['id']
            owner.form('/users', csrf=owner.csrf(), do='disable', id=worker_id)
            self.assertEqual(worker.request('/api/me')[0], 401)
            self.assertFalse(Client().login('worker'))
        finally:
            BASE = old_base
            proc.terminate()
            proc.wait()
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
