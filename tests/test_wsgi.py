#!/usr/bin/env python3
"""WSGI entrypoint tests for Shades-CRM (`server/wsgi.py` & `passenger_wsgi.py`).
Standard library only:
    python tests/test_wsgi.py
"""
import http.cookies
import importlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DIR = os.path.join(ROOT, 'server')


class WSGIClient:
    def __init__(self, app):
        self.app = app
        self.cookies = {}

    def call(self, method, path, body=b'', headers=None):
        url = path.split('?', 1)
        path_info = url[0]
        query = url[1] if len(url) > 1 else ''
        environ = {
            'REQUEST_METHOD': method,
            'PATH_INFO': path_info,
            'QUERY_STRING': query,
            'SERVER_PROTOCOL': 'HTTP/1.1',
            'REMOTE_ADDR': '127.0.0.1',
            'HTTP_HOST': '127.0.0.1:8000',
            'wsgi.input': io.BytesIO(body),
            'CONTENT_LENGTH': str(len(body)),
        }
        for k, v in (headers or {}).items():
            kl = k.lower()
            if kl == 'content-type':
                environ['CONTENT_TYPE'] = v
            else:
                environ['HTTP_' + kl.upper().replace('-', '_')] = v
        if self.cookies:
            environ['HTTP_COOKIE'] = '; '.join(f'{k}={v}' for k, v in self.cookies.items())

        captured = {}

        def start_response(status, resp_headers):
            captured['status'] = int(status.split(' ', 1)[0])
            captured['headers'] = resp_headers

        chunks = b''.join(self.app(environ, start_response))
        for k, v in captured['headers']:
            if k.lower() == 'set-cookie':
                jar = http.cookies.SimpleCookie()
                jar.load(v)
                for ck, morsel in jar.items():
                    if morsel['max-age'] == '0':
                        self.cookies.pop(ck, None)
                    else:
                        self.cookies[ck] = morsel.value
        return captured['status'], chunks.decode('utf-8', errors='replace'), dict(captured['headers'])

    def form(self, path, **fields):
        body = urllib.parse.urlencode(fields).encode()
        return self.call('POST', path, body, {'Content-Type': 'application/x-www-form-urlencoded'})

    def write(self, op, path, data=None):
        body = json.dumps({'op': op, 'path': path, 'data': data}).encode()
        return self.call('POST', '/api/write', body, {'Content-Type': 'application/json', 'X-CRM': '1'})[0]


class WSGITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        os.environ['CRM_DB'] = os.path.join(cls.tmp, 'wsgi-test.sqlite')
        os.environ['CRM_SETUP_CODE'] = 'WSGITEST'
        os.environ['CRM_SECURE'] = '0'
        if SERVER_DIR not in sys.path:
            sys.path.insert(0, SERVER_DIR)
        import server as crm_server
        crm_server.store = None
        crm_server.setup_code = None
        crm_server.FAILS.clear()
        import wsgi
        importlib.reload(wsgi)
        cls.app = wsgi.application
        cls.crm_server = crm_server

        cls.owner = WSGIClient(cls.app)
        status, _, _ = cls.owner.form(
            '/setup',
            code='WSGITEST',
            name='WSGI Owner',
            username='wsgiowner',
            password='password-123',
            seed='1',
        )
        assert status == 303, f'WSGI setup failed: {status}'
        _, acct_html, _ = cls.owner.call('GET', '/account')
        csrf = re.search(r'name="csrf" value="([0-9a-f]+)"', acct_html).group(1)
        for uname, role in (('wsales', 'sales'), ('wimpl', 'impl'), ('wacct', 'accounts')):
            cls.owner.form('/users', csrf=csrf, do='add', name=uname.title(), username=uname, password='password-123', role=role)

        cls.sales = WSGIClient(cls.app)
        assert cls.sales.form('/login', username='wsales', password='password-123')[0] == 303
        cls.impl = WSGIClient(cls.app)
        assert cls.impl.form('/login', username='wimpl', password='password-123')[0] == 303
        cls.acct = WSGIClient(cls.app)
        assert cls.acct.form('/login', username='wacct', password='password-123')[0] == 303

    @classmethod
    def tearDownClass(cls):
        if cls.crm_server.store is not None:
            cls.crm_server.store.db.close()
            cls.crm_server.store = None
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_01_health_and_method_handling(self):
        status, body, _ = self.owner.call('GET', '/health')
        self.assertEqual(status, 200)
        self.assertEqual(body, 'ok')
        status_head, body_head, _ = self.owner.call('HEAD', '/health')
        self.assertEqual(status_head, 200)
        self.assertEqual(body_head, '')
        status_del, _, _ = self.owner.call('DELETE', '/health')
        self.assertEqual(status_del, 405)

    def test_02_wsgi_sales_isolation_and_booking(self):
        self.assertEqual(
            self.sales.write(
                'set',
                'jobs/W-101',
                {
                    'job': 'W-101',
                    'cust': 'WSGI Client',
                    'desc': 'Pergola 5x4 m',
                    'sale': 1575,
                    'saleChannel': 'commercial_admin',
                    'jobCategory': 'Commercial Projects',
                    'items': [{'product': 'Pergola', 'category': 'fab', 'variation': '5x4 m', 'customSpec': '', 'qty': 1, 'rate': 1500, 'amount': 1500, 'note': ''}],
                    'bookedAt': '2026-03-10T09:00:00Z',
                    'costingPending': True,
                },
            ),
            200,
        )
        self.assertEqual(
            self.impl.write(
                'set',
                'costs/CW-101',
                {'job': 'W-101', 'element': 'fab', 'cat': 'Iron / MS', 'total': 420, 'ex': 400},
            ),
            200,
        )
        self.assertEqual(self.owner.write('update', 'jobs/W-101', {'tallyCogs': 420}), 200)

        _, sync_text, _ = self.sales.call('GET', '/api/sync?since=0')
        docs = {d['p']: d['d'] for d in json.loads(sync_text)['docs']}
        self.assertNotIn('costs/CW-101', docs)
        self.assertIn('jobs/W-101', docs)
        self.assertNotIn('tallyCogs', docs['jobs/W-101'])

        _, doc_text, _ = self.sales.call('GET', '/api/doc?path=costs/CW-101')
        self.assertFalse(json.loads(doc_text)['exists'])

        # Enable salesSeesCost -> sales can see costs and tallyCogs
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': True}), 200)
        _, doc_open_text, _ = self.sales.call('GET', '/api/doc?path=costs/CW-101')
        self.assertTrue(json.loads(doc_open_text)['exists'])
        _, job_open_text, _ = self.sales.call('GET', '/api/doc?path=jobs/W-101')
        self.assertEqual(json.loads(job_open_text)['data'].get('tallyCogs'), 420)

        # Restore default salesSeesCost=False
        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': False}), 200)

    def test_03_passenger_wsgi_importable(self):
        if ROOT not in sys.path:
            sys.path.insert(0, ROOT)
        import passenger_wsgi
        self.assertTrue(callable(passenger_wsgi.application))

    def test_04_wsgi_upload_and_serve(self):
        import base64
        png = b'\x89PNG\r\n\x1a\n'
        up_body = json.dumps({'job': 'W-101', 'kind': 'fabrication', 'filename': 'wsgi.png', 'dataBase64': base64.b64encode(png).decode()}).encode()
        st, txt, _ = self.impl.call('POST', '/api/upload', up_body, {'Content-Type': 'application/json', 'X-CRM': '1'})
        self.assertEqual(st, 200)
        fmeta = json.loads(txt)['file']
        self.assertEqual(self.owner.write('update', 'jobs/W-101', {'drawings': [fmeta]}), 200)

        st_f, _, hdr_f = self.acct.call('GET', f"/api/file?job=W-101&id={fmeta['id']}")
        self.assertEqual(st_f, 200)
        self.assertIn('inline;', hdr_f.get('Content-Disposition', ''))

    def test_05_wsgi_cashbooks_isolation_and_custody(self):
        self.assertEqual(self.owner.write('set', 'cashbooks/CB-W1', {
            'name': 'WSGI Petty Cash', 'type': 'Petty Cash', 'holder': 'Nadia', 'opening': 50,
        }), 200)
        for denied in (self.sales, self.impl):
            self.assertEqual(denied.write('set', 'cashbooks/CB-BAD', {'name': 'X', 'type': 'Cash', 'opening': 0}), 403)

        self.assertEqual(self.owner.write('update', 'meta/settings', {'salesSeesCost': False}), 200)
        for hidden_client in (self.sales,):
            _, s_txt, _ = hidden_client.call('GET', '/api/sync?since=0')
            docs = {d['p']: d['d'] for d in json.loads(s_txt)['docs']}
            self.assertNotIn('cashbooks/CB-W1', docs)
            _, d_txt, _ = hidden_client.call('GET', '/api/doc?path=cashbooks/CB-W1')
            self.assertFalse(json.loads(d_txt)['exists'])

        self.assertEqual(self.owner.write('set', 'stages/W-101-CB', {
            'job': 'W-101', 'stage': 'Deposit', 'amount': 200, 'receivedAmt': 200,
            'receivedDate': '2026-03-11', 'gate': 'advance',
            'cashbookId': 'CB-W1', 'cashbookName': 'WSGI Petty Cash', 'receivedByName': 'Nadia',
        }), 200)
        _, st_txt, _ = self.owner.call('GET', '/api/doc?path=stages/W-101-CB')
        st_data = json.loads(st_txt)['data']
        self.assertEqual(st_data['cashbookId'], 'CB-W1')
        self.assertEqual(st_data['receivedByName'], 'Nadia')

        self.assertEqual(self.owner.write('set', 'requests/PR-W1', {
            'no': 'PR-W1', 'at': '2026-03-11T10:00:00Z',
            'lines': [{'costId': 'CW-101', 'job': 'W-101', 'desc': 'Ply', 'amount': 100}],
        }), 200)
        self.assertEqual(self.owner.write('set', 'payments/P-W1', {
            'job': 'W-101', 'costId': 'CW-101', 'requestId': 'PR-W1', 'desc': 'Ply',
            'amount': 100, 'date': '2026-03-11', 'method': 'Cash',
            'cashbookId': 'CB-W1', 'cashbookName': 'WSGI Petty Cash', 'paidByName': 'Nadia',
        }), 200)
        _, p_txt, _ = self.owner.call('GET', '/api/doc?path=payments/P-W1')
        p_data = json.loads(p_txt)['data']
        self.assertEqual(p_data['cashbookName'], 'WSGI Petty Cash')
        self.assertEqual(p_data['paidByName'], 'Nadia')

    def test_06_wsgi_receipts(self):
        self.assertEqual(self.sales.write('set', 'stages/W-101-REC', {
            'job': 'W-101', 'stage': 'Progress', 'amount': 300, 'receivedAmt': 0, 'gate': 'install',
        }), 200)
        self.assertEqual(self.sales.write('set', 'receipts/RW-1', {
            'job': 'W-101', 'stageId': 'W-101-REC', 'stage': 'Progress', 'amount': 150,
            'status': 'pending', 'postedByRole': 'sales',
        }), 200)
        self.assertEqual(self.sales.write('update', 'receipts/RW-1', {'status': 'approved'}), 403)
        self.assertEqual(self.sales.write('update', 'stages/W-101-REC', {'receivedAmt': 150}), 403)
        self.assertEqual(self.owner.write('update', 'receipts/RW-1', {'status': 'approved'}), 200)


if __name__ == '__main__':
    unittest.main(verbosity=2)
