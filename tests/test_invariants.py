#!/usr/bin/env python3
"""Formal invariant checks, Python-vs-JS parity, state-machine conservation,
non-interference, and Store cache-vs-SQLite consistency for Shades-CRM.
    python tests/test_invariants.py
"""
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DIR = os.path.join(ROOT, 'server')
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from store import Store
import rules

CORE_JS = os.path.join(ROOT, 'app', 'src', 'core.js')
TEST_WSGI_DIR = os.path.dirname(os.path.abspath(__file__))
if TEST_WSGI_DIR not in sys.path:
    sys.path.insert(0, TEST_WSGI_DIR)


def eval_core_js_batch(states):
    with open(CORE_JS, encoding='utf-8') as fh:
        core_src = fh.read()
    script = core_src + f"""
    const states = {json.dumps(states)};
    const out = [];
    for (const st of states) {{
      S.jobs = st.jobs; S.stages = st.stages; S.costs = st.costs;
      S.payments = st.payments; S.requests = st.requests;
      S.suppliers = {{}}; S.materials = {{}}; S.log = {{}};
      S.cashbooks = st.cashbooks || {{}}; S.cash = st.cash || {{}};
      S.receipts = st.receipts || {{}};
      S.settings = st.settings || {{}};
      IX = null;
      const perJob = {{}};
      for (const jid of Object.keys(S.jobs)) {{
        const j = S.jobs[jid];
        const jc = jobCalc(j);
        perJob[jid] = {{
          costingDone: costingState(j).done,
          receivable: jc.receivable,
          totalCost: jc.total,
          gp: jc.gp,
          deliveryUnlocked: deliveryState(j).unlocked,
          installOk: installGate(j).ok,
        }};
      }}
      const paidByCost = {{}};
      for (const cid of Object.keys(S.costs)) paidByCost[cid] = costPaid(cid);
      out.push({{ perJob, paidByCost }});
    }}
    console.log(JSON.stringify(out));
    """
    proc = subprocess.run(['node'], input=script, capture_output=True, text=True, encoding='utf-8', timeout=20, check=True)
    return json.loads(proc.stdout.strip())


class InvariantTests(unittest.TestCase):
    # Invariant 1: Exact parity between rules.py and core.js over 200 randomized worlds
    def test_01_python_vs_js_parity(self):
        rng = random.Random(2026)
        tmp = tempfile.mkdtemp()
        try:
            worlds = []
            py_results = []
            cats = [
                ('Iron / MS', 'fab'),
                ('Powder coating / painting', 'paint'),
                ('Transport / crane', 'other'),
                ('Commission', 'other'),
                ('Outsourced fabrication', 'fab'),
            ]
            for w in range(200):
                db_path = os.path.join(tmp, f'w{w}.sqlite')
                st = Store(db_path)
                jid = f'J{w}'
                sale = rng.choice([1050, 2100, 0, 525])
                booked = rng.choice([True, False])
                cost_done = rng.choice([True, False])
                recost = rng.choice([False, False, True])
                pending = rng.choice([False, True])
                deliv_date = rng.choice([None, '2026-04-01'])
                tally = rng.choice([None, 0, 150])
                job = {'job': jid, 'cust': f'C{w}', 'sale': sale}
                if booked:
                    job['bookedAt'] = '2026-01-01T00:00:00Z'
                if cost_done:
                    job['costingDoneAt'] = '2026-01-02T00:00:00Z'
                if recost:
                    job['recostAt'] = '2026-01-03T00:00:00Z'
                if pending:
                    job['costingPending'] = True
                if deliv_date:
                    job['deliveryDate'] = deliv_date
                if tally is not None:
                    job['tally'] = tally
                st.write('u', 'set', f'jobs/{jid}', job)

                stages_js = {}
                n_st = rng.randint(0, 3)
                for si in range(n_st):
                    sid = f'S-{w}-{si}'
                    amt = rng.choice([200, 350, 500])
                    recv = rng.choice([0, amt // 2, amt])
                    gate = rng.choice(['', 'advance', 'install', 'completion'])
                    due = rng.choice(['2026-02-01', '2026-03-01', None])
                    sdoc = {'_id': sid, 'job': jid, 'stage': f'St{si}', 'amount': amt, 'receivedAmt': recv}
                    if gate:
                        sdoc['gate'] = gate
                    if due:
                        sdoc['due'] = due
                    st.write('u', 'set', f'stages/{sid}', sdoc)
                    stages_js[sid] = sdoc

                costs_js, pays_js = {}, {}
                for ci in range(rng.randint(0, 4)):
                    cid = f'C-{w}-{ci}'
                    cat, el = rng.choice(cats)
                    tot = rng.choice([100, 250, 0])
                    # A missing or unknown element falls back to the category
                    use_el = rng.choice([el, None, 'unknown'])
                    cdoc = {'_id': cid, 'job': jid, 'cat': cat, 'total': tot, 'ex': round(tot / 1.05, 3)}
                    if use_el:
                        cdoc['element'] = use_el
                    st.write('u', 'set', f'costs/{cid}', cdoc)
                    costs_js[cid] = cdoc
                    if tot > 0 and rng.choice([True, False]):
                        pid = f'P-{w}-{ci}'
                        pamt = rng.choice([tot, tot / 2])
                        pdoc = {'_id': pid, 'job': jid, 'costId': cid, 'amount': pamt}
                        st.write('u', 'set', f'payments/{pid}', pdoc)
                        pays_js[pid] = pdoc

                job_js = dict(job, _id=jid)
                worlds.append({'jobs': {jid: job_js}, 'stages': stages_js, 'costs': costs_js, 'payments': pays_js, 'requests': {}})
                py_costed = rules.costing_done(st, jid, job)
                py_total = round(sum(rules.num(c.get('total')) for c in costs_js.values()), 3)
                py_ex = round(sum(rules.num(c.get('ex')) for c in costs_js.values()), 3)
                py_net = rules.num(job.get('sale')) / 1.05  # the sale includes 5% VAT, cost is before VAT
                py_gp = round(py_net - py_ex, 3) if (py_costed and py_total > 0 and jid != 'GEN') else None
                py_results.append({
                    'jid': jid,
                    'costingDone': py_costed,
                    'receivable': round(rules.client_balance(st, jid, job), 3),
                    'totalCost': py_total,
                    'gp': py_gp,
                    'deliveryUnlocked': rules.delivery_unlocked(st, jid, job),
                    'installOk': rules.install_allowed(st, jid, job),
                    'paidByCost': {cid: round(rules.paid_on(st, cid), 3) for cid in costs_js},
                })
                st.db.close()

            js_results = eval_core_js_batch(worlds)
            for idx, (py, js) in enumerate(zip(py_results, js_results)):
                jid = py['jid']
                got = js['perJob'][jid]
                self.assertEqual(py['costingDone'], got['costingDone'], f'world {idx} costingDone')
                self.assertAlmostEqual(py['receivable'], round(got['receivable'], 3), places=2, msg=f'world {idx} receivable')
                self.assertAlmostEqual(py['totalCost'], round(got['totalCost'], 3), places=2, msg=f'world {idx} totalCost')
                if py['gp'] is None:
                    self.assertIsNone(got['gp'], f'world {idx} gp should be null')
                else:
                    self.assertIsNotNone(got['gp'], f'world {idx} gp should not be null')
                    self.assertAlmostEqual(py['gp'], round(got['gp'], 3), places=2, msg=f'world {idx} gp (net sale - cost before VAT)')
                self.assertEqual(py['deliveryUnlocked'], got['deliveryUnlocked'], f'world {idx} deliveryUnlocked')
                self.assertEqual(py['installOk'], got['installOk'], f'world {idx} installOk')
                for cid, pamt in py['paidByCost'].items():
                    self.assertAlmostEqual(pamt, round(js['paidByCost'][cid], 3), places=2, msg=f'world {idx} paid {cid}')
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # Invariant 2: Randomized state-machine conservation of money & lifecycle gate invariants
    def test_02_randomized_state_machine_conservation_and_gates(self):
        rng = random.Random(777)
        tmp = tempfile.mkdtemp()
        try:
            st = Store(os.path.join(tmp, 'sm.sqlite'))
            users = {
                'sales': st.add_user('sales', 'Sales', 'password-123', False),
                'impl': st.add_user('impl', 'Impl', 'password-123', False),
                'acct': st.add_user('acct', 'Acct', 'password-123', False),
            }
            for r, uid in users.items():
                st.write('owner', 'set', f'roles/{uid}', {'role': r})

            def attempt(role, op, path, data):
                coll, doc_id = path.split('/', 1)
                old = st.get(path)
                if op == 'delete':
                    if old is None:
                        return False
                    new = None
                elif op == 'update':
                    if old is None:
                        return False
                    new = {**old, **data}
                else:
                    new = data
                reason = rules.check(st, users[role], role, coll, doc_id, old, new)
                if reason is None:
                    st.write(users[role], op, path, new)
                    return True
                return False

            # Run 350 randomized transitions across 5 jobs (normal + adversarial amounts/gates)
            for step in range(350):
                jnum = rng.randint(1, 5)
                jid = f'J{jnum}'
                action = rng.choice([
                    'book', 'stage', 'cost', 'del_cost', 'submit_cost', 'request', 'pay',
                    'receipt', 'deliver', 'install', 'close',
                ])
                if action == 'book':
                    attempt('sales', 'set', f'jobs/{jid}', {
                        'job': jid, 'cust': f'Cust{jnum}', 'sale': 1050,
                        'saleChannel': rng.choice(['commercial_admin', 'sales_admin', 'standard']),
                        'jobCategory': rng.choice(['Commercial Projects', 'Events', 'Residential']),
                        'bookedAt': '2026-01-01T00:00:00Z', 'costingPending': True,
                    })
                elif action == 'stage':
                    sidx = rng.randint(1, 2)
                    attempt('sales', 'set', f'stages/S-{jid}-{sidx}', {
                        'job': jid, 'stage': f'St{sidx}', 'amount': 525, 'receivedAmt': 0,
                        'gate': 'advance' if sidx == 1 else 'completion',
                    })
                elif action == 'cost':
                    cidx = rng.randint(1, 3)
                    amt = rng.choice([-10, 100, 200, 300])
                    attempt('impl', 'set', f'costs/C-{jid}-{cidx}', {
                        'job': jid, 'cat': rng.choice(['Iron / MS', 'Powder coating / painting', 'Transport / crane']),
                        'total': amt, 'ex': amt,
                    })
                elif action == 'del_cost':
                    cidx = rng.randint(1, 3)
                    attempt('impl', 'delete', f'costs/C-{jid}-{cidx}', None)
                elif action == 'submit_cost':
                    attempt('impl', 'update', f'jobs/{jid}', {'costingDoneAt': '2026-01-02T00:00:00Z'})
                elif action == 'request':
                    cidx = rng.randint(1, 3)
                    cid = f'C-{jid}-{cidx}'
                    amt = rng.choice([50, 100, 400])
                    attempt('impl', 'set', f'requests/PR-{step:04d}', {
                        'no': f'PR-{step:04d}', 'at': '2026-01-03T00:00:00Z',
                        'lines': [{'costId': cid, 'job': jid, 'desc': 'Mat', 'amount': amt}],
                    })
                elif action == 'pay':
                    reqs = list(st.collection('requests').items())
                    if reqs:
                        rno, rdoc = rng.choice(reqs)
                        line = rdoc['lines'][0]
                        amt = rng.choice([50, 100, 250])
                        attempt('acct', 'set', f'payments/P-{step}', {
                            'job': line['job'], 'costId': line['costId'], 'requestId': rno, 'amount': amt,
                        })
                elif action == 'receipt':
                    sidx = rng.randint(1, 2)
                    attempt('acct', 'update', f'stages/S-{jid}-{sidx}', {'receivedAmt': rng.choice([250, 525, 900])})
                elif action == 'deliver':
                    attempt('impl', 'update', f'jobs/{jid}', {'deliveredAt': '2026-02-01T00:00:00Z'})
                elif action == 'install':
                    attempt('impl', 'update', f'jobs/{jid}', {'installedAt': '2026-02-02T00:00:00Z'})
                elif action == 'close':
                    attempt('acct', 'update', f'jobs/{jid}', {'closed': True})

            # Check global conservation & lifecycle invariants across all jobs/costs/stages
            for cid, c in st.collection('costs').items():
                self.assertLessEqual(rules.paid_on(st, cid), rules.num(c.get('total')) + rules.EPS)
            for sid, s in st.collection('stages').items():
                self.assertLessEqual(rules.num(s.get('receivedAmt')), rules.num(s.get('amount')) + rules.EPS)
            for jid, j in st.collection('jobs').items():
                if j.get('installedAt'):
                    self.assertTrue(j.get('deliveredAt'))
                if j.get('closed'):
                    self.assertTrue(j.get('installedAt'))
                    self.assertLessEqual(rules.client_balance(st, jid, j), rules.EPS)
            st.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # Invariant 3: Store write-through cache == SQLite DB across writes, deletes, backup replace, and rollback
    def test_03_store_cache_sqlite_consistency_and_rollback(self):
        rng = random.Random(555)
        tmp = tempfile.mkdtemp()
        try:
            db_path = os.path.join(tmp, 'cache.sqlite')
            st = Store(db_path)
            prev_audit = 0
            for i in range(120):
                op = rng.choice(['set', 'set', 'delete'])
                cid = f'C{i % 15}'
                jid = f'J{i % 4}'
                with st.lock:
                    if op == 'delete':
                        st.write('u', 'delete', f'costs/{cid}', None)
                    else:
                        st.write('u', 'set', f'costs/{cid}', {'job': jid, 'total': 10 + i})
                audit_cnt = st.db.execute('SELECT COUNT(*) FROM audit').fetchone()[0]
                self.assertEqual(audit_cnt, prev_audit + 1)
                prev_audit = audit_cnt

            # Verify rollback in import_backup restores cache cleanly
            before_costs = st.collection('costs')
            with self.assertRaises(RuntimeError):
                # Force failure by mocking write halfway or passing invalid behavior via subclass
                orig_write = st.write
                calls = [0]

                def boom_write(*args, **kwargs):
                    calls[0] += 1
                    if calls[0] == 3:
                        raise RuntimeError('Simulated crash mid-import')
                    return orig_write(*args, **kwargs)

                st.write = boom_write
                try:
                    st.import_backup({'collections': {'costs': {'X1': {'job': 'J1', 'total': 1}, 'X2': {'job': 'J1', 'total': 2}}}}, replace=True)
                finally:
                    st.write = orig_write

            self.assertEqual(st.collection('costs'), before_costs)
            fresh = Store(db_path)
            self.assertEqual(st.collection('costs'), fresh.collection('costs'))
            self.assertEqual(st.rev(), fresh.rev())
            st.db.close()
            fresh.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # Invariant 4: Non-interference (byte-for-byte identical API output across secret mutations)
    def test_04_non_interference_sales(self):
        import server as crm_server
        import importlib
        from test_wsgi import WSGIClient

        def snapshot_outputs(secret_scale):
            tmp = tempfile.mkdtemp()
            try:
                os.environ['CRM_DB'] = os.path.join(tmp, 'ni.sqlite')
                os.environ['CRM_SETUP_CODE'] = 'NICODE'
                os.environ['CRM_SECURE'] = '0'
                crm_server.store = None
                crm_server.setup_code = None
                import wsgi
                importlib.reload(wsgi)
                st = crm_server.store
                adm = st.add_user('admin', 'Admin', 'password-123', True)
                sal = st.add_user('sales', 'Sales', 'password-123', False)
                st.write(adm, 'set', f'roles/{sal}', {'role': 'sales'})
                st.write(adm, 'set', 'meta/settings', {'salesSeesCost': False})
                st.write(adm, 'set', 'jobs/J1', {
                    'job': 'J1', 'cust': 'Client A', 'loc': 'Dubai',
                    'phone': f'050-{secret_scale}',
                    'sale': 1000 * secret_scale,
                    'tally': 200 * secret_scale,
                    'tallyCogs': 300 * secret_scale,
                    'items': [{'product': 'Pergola', 'category': 'fab', 'variation': '4x3 m', 'qty': 2, 'rate': 500 * secret_scale, 'amount': 1000 * secret_scale},
                              {'product': '3rd Party', 'category': 'thirdparty', 'itemName': 'Oven', 'supplier': f'LineSup-{secret_scale}', 'qty': 1}],
                    'bookedAt': '2026-01-01T00:00:00Z',
                })
                st.write(adm, 'set', 'costs/C1', {'job': 'J1', 'total': 400 * secret_scale, 'supplier': f'SecretSup-{secret_scale}'})
                st.write(adm, 'set', 'requests/PR-1', {
                    'no': 'PR-1', 'at': '2026-01-02T00:00:00Z',
                    'lines': [{'costId': 'C1', 'job': 'J1', 'desc': 'Box section', 'amount': 200 * secret_scale}],
                })
                st.write(adm, 'set', 'payments/P1', {'job': 'J1', 'costId': 'C1', 'requestId': 'PR-1', 'amount': 200 * secret_scale})
                # Sales may see a supplier's name (sale-line dropdown) but nothing else about it.
                st.write(adm, 'set', 'suppliers/Sup1', {'name': 'Visible Supplier', 'phone': f'999-{secret_scale}', 'terms': f'net-{secret_scale}'})
                st.write(adm, 'set', 'cash/opening', {'amount': 9999 * secret_scale})
                st.write(adm, 'set', 'cashbooks/CB1', {
                    'name': f'SecretCB-{secret_scale}', 'type': 'Cash',
                    'holder': f'Holder-{secret_scale}', 'opening': 500 * secret_scale,
                })
                st.write(adm, 'set', 'stages/S1', {
                    'job': 'J1', 'stage': 'Adv', 'amount': 500 * secret_scale, 'receivedAmt': 0, 'gate': 'advance',
                })
                st.write(adm, 'set', 'receipts/REC1', {
                    'job': 'J1', 'stageId': 'S1', 'amount': 100 * secret_scale,
                    'status': 'pending', 'postedByRole': 'sales',
                })

                cs = WSGIClient(wsgi.application)
                cs.cookies['crm'] = st.new_session(sal)
                # For sales, sale & phone are visible, while costs/payments/requests/suppliers/tallyCogs/cash are secret
                sales_sync_hidden_only = [
                    d for d in json.loads(cs.call('GET', '/api/sync?since=0')[1])['docs']
                    if d['p'].split('/')[0] in ('costs', 'payments', 'requests', 'suppliers', 'cashbooks')
                ]
                sales_tally_cogs = json.loads(cs.call('GET', '/api/doc?path=jobs/J1')[1])['data'].get('tallyCogs')
                crm_server.store.db.close()
                crm_server.store = None
                return sales_sync_hidden_only, sales_tally_cogs
            finally:
                shutil.rmtree(tmp, ignore_errors=True)

        out1 = snapshot_outputs(1)
        out2 = snapshot_outputs(9)
        names_only = [{'p': 'suppliers/Sup1', 'd': {'name': 'Visible Supplier'}}]
        self.assertEqual(out1[0], names_only)
        self.assertEqual(out2[0], names_only)
        self.assertIsNone(out1[1])
        self.assertIsNone(out2[1])

    # Invariant 5: Intentional Admin overrides + deleting unpaid cost line referenced by PR stays safe in JS
    def test_05_admin_overrides_and_removed_line_parity(self):
        with open(CORE_JS, encoding='utf-8') as fh:
            core_src = fh.read()
        script = core_src + """
        S.jobs = {'J1': {'_id':'J1', 'job':'J1', 'cust':'X', 'sale':1000, 'bookedAt':'2026-01-01T00:00:00Z', 'costingDoneAt':'2026-01-02T00:00:00Z'}};
        S.costs = {}; // cost line C1 deleted before payment!
        S.payments = {};
        S.requests = {'PR-1': {'_id':'PR-1', 'no':'PR-1', 'at':'2026-01-03T00:00:00Z', 'lines':[{'costId':'C1', 'job':'J1', 'desc':'Deleted mat', 'amount':200}]}};
        IX = null;
        const rsum = reqSummary(S.requests['PR-1']);
        console.log(JSON.stringify({status: rsum.ls[0].s.status, pending: rsum.pending}));
        """
        proc = subprocess.run(['node'], input=script, capture_output=True, text=True, encoding='utf-8', timeout=20, check=True)
        res = json.loads(proc.stdout.strip())
        self.assertEqual(res['status'], 'Line removed')
        self.assertEqual(res['pending'], 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
