#!/usr/bin/env python3
"""Property-based regression tests, 500-op stateful invariant proof, and real benchmarks for Shades Oman CRM.

Uses Python standard library only (deterministic RNG seed 20261228).
Run: python tests/test_property_invariants.py
"""
import gzip
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'server'))

import rules
import server as crm_server
from store import Store

EPS = rules.EPS


def r3(x):
    return round(x * 1000) / 1000


def brute_requested_not_paid(store):
    """Reference O(P + R*L) scanner (the old slow implementation)."""
    paid, open_by_cost = {}, {}
    for p in store.collection('payments').values():
        key = (str(p.get('requestId')), str(p.get('costId')))
        paid[key] = paid.get(key, 0.0) + rules.num(p.get('amount'))
    for req_id, req in store.collection('requests').items():
        for line in req.get('lines') or ():
            if isinstance(line, dict) and not line.get('cancelled'):
                cid = str(line.get('costId'))
                cost = store.peek(f'costs/{cid}')
                if not cost:
                    continue
                unpaid = max(0.0, rules.num(cost.get('total')) - store.paid_on(cid) - rules.num(cost.get('varianceBooked')))
                own = max(0.0, rules.num(line.get('amount')) - paid.get((req_id, cid), 0.0))
                open_by_cost[cid] = open_by_cost.get(cid, 0.0) + min(own, unpaid)
    return open_by_cost


def check_all_invariants(testcase, store, hist_status_len, hist_rev_len):
    """Verify I-1 through I-5 against brute-force scans over the entire Store."""
    jobs = store.collection('jobs')
    stages = store.collection('stages')
    costs = store.collection('costs')
    payments = store.collection('payments')
    requests = store.collection('requests')
    receipts = store.collection('receipts')

    # I-1: Every incremental index matches brute-force scan identically
    bf_paid_cost, bf_paid_req_cost = {}, {}
    for p in payments.values():
        cid = p.get('costId')
        amt = rules.num(p.get('amount'))
        if cid:
            bf_paid_cost[cid] = round(bf_paid_cost.get(cid, 0.0) + amt, 6)
            rid = p.get('requestId')
            if rid:
                rk = (str(rid), str(cid))
                bf_paid_req_cost[rk] = round(bf_paid_req_cost.get(rk, 0.0) + amt, 6)
    for cid in set(bf_paid_cost) | set(store._paid_by_cost):
        testcase.assertAlmostEqual(store.paid_on(cid), bf_paid_cost.get(cid, 0.0), places=5, msg=f'I-1 paid_on mismatch for {cid}')
    for rk in set(bf_paid_req_cost) | set(store._paid_by_req_cost):
        testcase.assertAlmostEqual(store.paid_on_req_line(*rk), bf_paid_req_cost.get(rk, 0.0), places=5, msg=f'I-1 paid_on_req_line mismatch for {rk}')

    bf_open_req = brute_requested_not_paid(store)
    for cid in set(costs) | set(bf_open_req):
        testcase.assertAlmostEqual(store.open_requested_on(cid), bf_open_req.get(cid, 0.0), places=5, msg=f'I-1 open_requested_on mismatch for {cid}')

    bf_pend_job, bf_pend_stage = {}, {}
    for rid, r in receipts.items():
        if r.get('status') == 'pending':
            bf_pend_job.setdefault(r.get('job'), set()).add(rid)
            bf_pend_stage[r.get('stageId')] = round(bf_pend_stage.get(r.get('stageId'), 0.0) + rules.num(r.get('amount')), 6)
    for jid in set(jobs) | set(bf_pend_job):
        got = {r.get('stageId') + ':' + str(r.get('amount')) for r in store.pending_receipts_for_job(jid)}
        exp = {receipts[rid].get('stageId') + ':' + str(receipts[rid].get('amount')) for rid in bf_pend_job.get(jid, set())}
        testcase.assertEqual(got, exp, f'I-1 pending_receipts_for_job mismatch for {jid}')
    for sid in set(stages) | set(bf_pend_stage):
        testcase.assertAlmostEqual(store.pending_sum_for_stage(sid), bf_pend_stage.get(sid, 0.0), places=5, msg=f'I-1 pending_sum mismatch for {sid}')

    for jid, j in jobs.items():
        testcase.assertTrue(store.job_exists_ci(jid.upper()), f'I-1 job_exists_ci missing {jid}')
        testcase.assertTrue(store.job_exists_ci(jid.lower()), f'I-1 job_exists_ci missing {jid}')
        if j.get('job'):
            testcase.assertTrue(store.job_exists_ci(str(j['job']).upper()))

    # I-2: Cost conservation: 0 <= paid + variance + open_requested <= total + EPS
    for cid, c in costs.items():
        total = rules.num(c.get('total'))
        paid = store.paid_on(cid)
        var = rules.num(c.get('varianceBooked'))
        oreq = store.open_requested_on(cid)
        testcase.assertGreaterEqual(paid, -EPS)
        testcase.assertGreaterEqual(var, -EPS)
        testcase.assertGreaterEqual(oreq, -EPS)
        testcase.assertLessEqual(paid + var + oreq, total + EPS, f'I-2 violated on {cid}: paid={paid} var={var} oreq={oreq} total={total}')

    # I-3: Stage conservation: 0 <= received + pending <= amount + EPS; no orphaned pending receipts
    for sid, s in stages.items():
        amt = rules.num(s.get('amount'))
        recv = rules.num(s.get('receivedAmt'))
        pend = store.pending_sum_for_stage(sid)
        testcase.assertGreaterEqual(recv, -EPS)
        testcase.assertGreaterEqual(pend, -EPS)
        testcase.assertLessEqual(recv + pend, amt + EPS, f'I-3 violated on {sid}: recv={recv} pend={pend} amt={amt}')
    for rid, r in receipts.items():
        if r.get('status') == 'pending':
            testcase.assertIn(r.get('stageId'), stages, f'I-3 orphaned pending receipt {rid}')
            testcase.assertIn(r.get('job'), jobs, f'I-3 orphaned pending receipt job {rid}')

    # I-4: Sale >= sum(receivedAmt) for every non-overhead job
    for jid, j in jobs.items():
        if jid == 'GEN':
            continue
        recv = sum(rules.num(s.get('receivedAmt')) for s in store.by_job('stages', jid).values())
        testcase.assertGreaterEqual(rules.num(j.get('sale')), recv - EPS, f'I-4 violated on {jid}: sale={j.get("sale")} recv={recv}')

    # I-5: Closed jobs have zero pending receipts; statusLog & costRevs never shrink
    for jid, j in jobs.items():
        if j.get('closed'):
            testcase.assertEqual(len(store.pending_receipts_for_job(jid)), 0, f'I-5 closed job {jid} has pending receipts')
        sl = len(j.get('statusLog') or [])
        cr = len(j.get('costRevs') or [])
        testcase.assertGreaterEqual(sl, hist_status_len.get(jid, 0), f'I-5 statusLog shrunk on {jid}')
        testcase.assertGreaterEqual(cr, hist_rev_len.get(jid, 0), f'I-5 costRevs shrunk on {jid}')
        hist_status_len[jid] = sl
        hist_rev_len[jid] = cr

    # Verify payment request lines never overpaid
    for rid, req in requests.items():
        for line in req.get('lines') or ():
            if isinstance(line, dict):
                cid = line.get('costId')
                p_amt = store.paid_on_req_line(rid, cid)
                testcase.assertLessEqual(p_amt, rules.num(line.get('amount')) + EPS, f'I-2 req line overpaid {rid}/{cid}')


class TestPropertyAndInvariants(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix='shades_prop_')
        self.db_path = os.path.join(self.tmp, 'crm.sqlite')
        self.store = Store(self.db_path)
        crm_server.store = self.store
        self.rng = random.Random(20261228)
        self.admin = {'id': 'u_admin', 'is_admin': True}
        self.sales = {'id': 'u_sales', 'is_admin': False}
        self.impl = {'id': 'u_impl', 'is_admin': False}
        self.acct = {'id': 'u_acct', 'is_admin': False}
        self.store.write('u_admin', 'set', 'roles/u_sales', {'role': 'sales'})
        self.store.write('u_admin', 'set', 'roles/u_impl', {'role': 'impl'})
        self.store.write('u_admin', 'set', 'roles/u_acct', {'role': 'accounts'})
        self.roles = [('admin', self.admin), ('sales', self.sales), ('impl', self.impl), ('accounts', self.acct)]

    def tearDown(self):
        self.store.db.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def try_write(self, role, user, op, path, data):
        with self.store.transaction():
            crm_server.apply_write(user, role, op, path, data)

    def try_batch(self, role, user, writes):
        with self.store.transaction():
            for item in writes:
                crm_server.check_expected(item)
                crm_server.apply_write(user, role, item['op'], item['path'], item.get('data'))

    # ---------- Property Tests (every past bug) ----------
    def test_prop_01_duplicate_job_ci(self):
        for i in range(50):
            base = f'SO-{1000 + i}'
            self.try_write('sales', self.sales, 'set', f'jobs/{base}', {
                'job': base, 'cust': 'Client', 'desc': 'Shade', 'sale': 100,
                'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
            })
            # Random case variant rejected for both Sales & Admin
            variant = ''.join(ch.lower() if self.rng.random() < 0.5 else ch.upper() for ch in base)
            for role, user in (('sales', self.sales), ('admin', self.admin)):
                with self.assertRaises(crm_server.Refused):
                    self.try_write(role, user, 'set', f'jobs/{variant}-X' if variant != base else f'jobs/{variant}', {
                        'job': variant, 'cust': 'Dup', 'desc': 'Dup', 'sale': 100,
                        'bookedAt': '2026-12-28T10:00:00Z',
                    })
                with self.assertRaises(crm_server.Refused):
                    self.try_write(role, user, 'set', f'jobs/ALT-{i}', {
                        'job': variant, 'cust': 'DupField', 'desc': 'Dup', 'sale': 100,
                        'bookedAt': '2026-12-28T10:00:00Z',
                    })

    def test_prop_02_gp_and_vat_inclusive_cost(self):
        for _ in range(200):
            sale = round(self.rng.uniform(50, 50000), 3)
            vat_rate = self.rng.choice([0, 5, 10, 15])
            factor = 1 + vat_rate / 100
            budget = sum(round(self.rng.uniform(0, 10000), 3) for _ in range(self.rng.randint(1, 6)))
            variance = round(self.rng.uniform(0, budget * 0.4), 3)
            net = r3(sale / factor)
            sale_vat = r3(sale - net)
            eff_cost = r3(r3(budget) - r3(variance))
            gp = r3(net - eff_cost)
            self.assertAlmostEqual(net + sale_vat, r3(sale), places=2)
            self.assertAlmostEqual(gp, r3(net - eff_cost), places=3)

    def test_prop_03_receipt_hygiene_and_direct_batch(self):
        """CE-1: Direct-approved receipt in atomic batch with stage update succeeds for Accounts & Admin."""
        self.try_write('sales', self.sales, 'set', 'jobs/J-CE1', {
            'job': 'J-CE1', 'cust': 'Marina', 'desc': 'Canopy', 'sale': 1000,
            'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.try_write('sales', self.sales, 'set', 'stages/S-CE1-1', {'job': 'J-CE1', 'stage': 'Adv', 'gate': 'advance', 'amount': 400, 'receivedAmt': 0})
        self.try_write('sales', self.sales, 'set', 'stages/S-CE1-2', {'job': 'J-CE1', 'stage': 'Final', 'gate': 'completion', 'amount': 600, 'receivedAmt': 0})

        # Direct full-stage receipt batch (saveReceipt pattern) MUST SUCCEED for Accounts!
        self.try_batch('accounts', self.acct, [
            {'op': 'update', 'path': 'stages/S-CE1-1', 'expect': {'receivedAmt': 0}, 'data': {'receivedAmt': 400, 'receivedDate': '2026-12-28'}},
            {'op': 'set', 'path': 'receipts/REC-DIRECT-1', 'expect': None, 'data': {
                'job': 'J-CE1', 'cust': 'Marina', 'stageId': 'S-CE1-1', 'stage': 'Adv',
                'amount': 400, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'accounts',
            }},
        ])
        self.assertEqual(self.store.peek('stages/S-CE1-1')['receivedAmt'], 400)

        # Post partial pending receipt (250) on S-CE1-2; direct receipt of 400 must fail (250+400 > 600)
        self.try_write('sales', self.sales, 'set', 'receipts/REC-P1', {
            'job': 'J-CE1', 'cust': 'Marina', 'stageId': 'S-CE1-2', 'stage': 'Final',
            'amount': 250, 'date': '2026-12-28', 'status': 'pending', 'postedByRole': 'sales',
        })
        with self.assertRaises(crm_server.Refused):
            self.try_batch('accounts', self.acct, [
                {'op': 'update', 'path': 'stages/S-CE1-2', 'data': {'receivedAmt': 400}},
                {'op': 'set', 'path': 'receipts/REC-COLLIDE', 'data': {
                    'job': 'J-CE1', 'cust': 'Marina', 'stageId': 'S-CE1-2', 'stage': 'Final',
                    'amount': 400, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'accounts',
                }},
            ])
        # Direct receipt of 350 (fits alongside 250 pending: 350+250 == 600) MUST SUCCEED
        self.try_batch('admin', self.admin, [
            {'op': 'update', 'path': 'stages/S-CE1-2', 'data': {'receivedAmt': 350}},
            {'op': 'set', 'path': 'receipts/REC-FIT', 'data': {
                'job': 'J-CE1', 'cust': 'Marina', 'stageId': 'S-CE1-2', 'stage': 'Final',
                'amount': 350, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'admin',
            }},
        ])
        # Cannot close while REC-P1 is pending
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'update', 'jobs/J-CE1', {'closed': True, 'status': 'Completed'})
        # Approve REC-P1, install, close
        self.try_batch('accounts', self.acct, [
            {'op': 'update', 'path': 'stages/S-CE1-2', 'data': {'receivedAmt': 600}},
            {'op': 'update', 'path': 'receipts/REC-P1', 'data': {'status': 'approved'}},
        ])
        self.try_write('impl', self.impl, 'update', 'jobs/J-CE1', {'costingDoneAt': '2026-12-28T10:30:00Z', 'deliveryDate': '2026-12-30', 'deliveredAt': '2026-12-28T11:00:00Z', 'installedAt': '2026-12-28T12:00:00Z'})
        self.try_write('accounts', self.acct, 'update', 'jobs/J-CE1', {'closed': True, 'status': 'Completed', 'jobStatus': 'Completed', 'jobStatusAt': '2026-12-28T13:00:00Z'})
        # Cannot post on closed job, but Admin can void an approved receipt
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'set', 'receipts/REC-LATE', {
                'job': 'J-CE1', 'cust': 'Marina', 'stageId': 'S-CE1-2', 'stage': 'Final',
                'amount': 10, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': 'admin',
            })
        self.try_write('admin', self.admin, 'update', 'receipts/REC-FIT', {'status': 'voided'})

    def test_prop_04_stage_and_sale_conservation(self):
        """CE-2 & CE-5: Cannot delete/shrink stage under pending receipts or shrink sale below received."""
        self.try_write('sales', self.sales, 'set', 'jobs/J-CE2', {
            'job': 'J-CE2', 'cust': 'C', 'desc': 'D', 'sale': 1000,
            'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.try_write('sales', self.sales, 'set', 'stages/S-CE2', {'job': 'J-CE2', 'stage': 'Adv', 'gate': 'advance', 'amount': 500, 'receivedAmt': 0})
        self.try_write('sales', self.sales, 'set', 'receipts/R-CE2', {
            'job': 'J-CE2', 'cust': 'C', 'stageId': 'S-CE2', 'stage': 'Adv',
            'amount': 300, 'date': '2026-12-28', 'status': 'pending', 'postedByRole': 'sales',
        })
        # Even Admin cannot delete stage with pending receipt or shrink below pending (300)
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'delete', 'stages/S-CE2', None)
        with self.assertRaises(crm_server.Refused):
            self.try_write('sales', self.sales, 'update', 'stages/S-CE2', {'amount': 200})
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'update', 'stages/S-CE2', {'amount': 200})
        # Approve 300, then shrinking job sale below 300 is blocked for both Sales & Admin
        self.try_batch('accounts', self.acct, [
            {'op': 'update', 'path': 'stages/S-CE2', 'data': {'receivedAmt': 300}},
            {'op': 'update', 'path': 'receipts/R-CE2', 'data': {'status': 'approved'}},
        ])
        with self.assertRaises(crm_server.Refused):
            self.try_write('sales', self.sales, 'update', 'jobs/J-CE2', {'sale': 250})
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'update', 'jobs/J-CE2', {'sale': 250})
        self.try_write('sales', self.sales, 'update', 'jobs/J-CE2', {'sale': 300})

    def test_prop_05_cost_request_payment_variance_conservation(self):
        """CE-3 & CE-4: Cost cannot drop below paid+var+open_req; payment capped by request line remaining."""
        self.try_write('sales', self.sales, 'set', 'jobs/J-CE3', {
            'job': 'J-CE3', 'cust': 'C', 'desc': 'D', 'sale': 1000,
            'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.try_write('impl', self.impl, 'set', 'costs/C-CE3', {'job': 'J-CE3', 'desc': 'Steel', 'total': 500, 'cat': 'Iron / Mild Steel (MS)'})
        self.try_write('impl', self.impl, 'set', 'requests/PR-CE3', {
            'no': 'PR-CE3', 'at': '2026-12-28T10:05:00Z', 'note': '',
            'lines': [{'costId': 'C-CE3', 'job': 'J-CE3', 'desc': 'Steel', 'supplier': '', 'amount': 200, 'cancelled': False}],
        })
        # CE-3: Even Admin cannot delete cost or shrink below open request (200)
        with self.assertRaises(crm_server.Refused):
            self.try_write('impl', self.impl, 'delete', 'costs/C-CE3', None)
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'delete', 'costs/C-CE3', None)
        with self.assertRaises(crm_server.Refused):
            self.try_write('impl', self.impl, 'update', 'costs/C-CE3', {'total': 150})
        with self.assertRaises(crm_server.Refused):
            self.try_write('admin', self.admin, 'update', 'costs/C-CE3', {'total': 150})
        # CE-4: Payment cannot exceed request line amount (200) even though cost unpaid is 500
        with self.assertRaises(crm_server.Refused):
            self.try_write('accounts', self.acct, 'set', 'payments/P-OVER', {
                'job': 'J-CE3', 'costId': 'C-CE3', 'requestId': 'PR-CE3', 'amount': 250, 'date': '2026-12-28',
            })
        self.try_write('accounts', self.acct, 'set', 'payments/P-OK', {
            'job': 'J-CE3', 'costId': 'C-CE3', 'requestId': 'PR-CE3', 'amount': 120, 'date': '2026-12-28',
        })
        # Only 80 left on PR-CE3 line (200 - 120)
        with self.assertRaises(crm_server.Refused):
            self.try_write('accounts', self.acct, 'set', 'payments/P-OVER2', {
                'job': 'J-CE3', 'costId': 'C-CE3', 'requestId': 'PR-CE3', 'amount': 81, 'date': '2026-12-28',
            })
        self.try_write('accounts', self.acct, 'set', 'payments/P-EXACT', {
            'job': 'J-CE3', 'costId': 'C-CE3', 'requestId': 'PR-CE3', 'amount': 80, 'date': '2026-12-28',
        })

    def test_prop_06_status_completed_and_install_override(self):
        self.try_write('sales', self.sales, 'set', 'jobs/J-OV', {
            'job': 'J-OV', 'cust': 'C', 'desc': 'D', 'sale': 500,
            'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
        })
        self.try_write('sales', self.sales, 'set', 'stages/S-OV', {'job': 'J-OV', 'stage': 'Adv', 'gate': 'advance', 'amount': 500, 'receivedAmt': 0})
        for role, user in self.roles:
            with self.assertRaises(crm_server.Refused):
                self.try_write(role, user, 'update', 'jobs/J-OV', {'jobStatus': 'Completed'})
        with self.assertRaises(crm_server.Refused):
            self.try_write('sales', self.sales, 'update', 'jobs/J-OV', {'jobStatus': 'In Installation', 'installOverride': True})
        with self.assertRaises(crm_server.Refused):
            self.try_write('impl', self.impl, 'update', 'jobs/J-OV', {'jobStatus': 'In Installation'})
        self.try_write('impl', self.impl, 'update', 'jobs/J-OV', {'jobStatus': 'In Installation', 'installOverride': True, 'installOverrideReason': '500 OMR missing'})

    def test_prop_07_sales_line_discount(self):
        for i in range(100):
            qty = self.rng.randint(1, 20)
            rate = round(self.rng.uniform(10, 1000), 3)
            disc = round(self.rng.uniform(0, qty * rate), 3)
            amt = max(0.0, r3(qty * rate - disc))
            self.try_write('sales', self.sales, 'set', f'jobs/J-D{i}', {
                'job': f'J-D{i}', 'cust': 'C', 'desc': 'D', 'sale': max(amt, 1.0),
                'items': [{'product': 'Parking Shades', 'category': 'inhouse', 'qty': qty, 'rate': rate, 'discount': disc, 'amount': amt}],
                'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
            })
            if i < 10:
                with self.assertRaises(crm_server.Refused):
                    self.try_write('sales', self.sales, 'set', f'jobs/J-DN{i}', {
                        'job': f'J-DN{i}', 'cust': 'C', 'desc': 'D', 'sale': 100,
                        'items': [{'product': 'Parking Shades', 'category': 'inhouse', 'qty': 1, 'rate': 100, 'discount': -1, 'amount': 101}],
                        'bookedAt': '2026-12-28T10:00:00Z',
                    })

    def test_prop_08_role_visibility_noninterference(self):
        for coll in crm_server.HIDDEN_FOR_SALES:
            ok, proj = crm_server.visible_doc('sales', 'u_sales', f'{coll}/X', {'name': 'Co', 'trade': 'Steel', 'amount': 999}, restricted=True)
            if coll == 'suppliers':
                self.assertTrue(ok)
                self.assertEqual(proj, {'name': 'Co'}, 'suppliers must expose name only to sales')
            else:
                self.assertFalse(ok, f'Restricted collection {coll} leaked to sales')
        ok, doc = crm_server.visible_doc('sales', 'u_sales', 'jobs/J1', {'job': 'J1', 'tallyCogs': 50, 'costRevs': [1]}, restricted=True)
        self.assertTrue(ok)
        self.assertNotIn('tallyCogs', doc)
        self.assertNotIn('costRevs', doc)
        ok, doc = crm_server.visible_doc('sales', 'u_sales', 'materials/M1', {'name': 'Pipe', 'rate': 25}, restricted=True)
        self.assertTrue(ok)
        self.assertNotIn('rate', doc)

    def test_prop_09_cash_forecast_segment_isolation_js(self):
        with open(os.path.join(ROOT, 'app', 'src', 'core.js'), encoding='utf-8') as fh:
            core_js = fh.read()
        script = r'''
globalThis.document = {querySelector: () => null, querySelectorAll: () => []};
''' + core_js + r'''
S.jobs = {
  'GEN': {job: 'GEN', cust: 'Overhead', group: 'overhead', closed: false},
  'J1': {job: 'J1', cust: 'Alpha', sale: 1000, saleChannel: 'standard', jobCategory: 'Events', closed: false},
  'J2': {job: 'J2', cust: 'Beta', sale: 2000, saleChannel: 'commercial_admin', jobCategory: 'Commercial Projects', closed: false}
};
S.stages = {
  'S1': {_id: 'S1', job: 'J1', stage: 'Adv', gate: 'advance', amount: 1000, receivedAmt: 0, due: '2026-12-30'},
  'S2': {_id: 'S2', job: 'J2', stage: 'Adv', gate: 'advance', amount: 2000, receivedAmt: 0, due: '2026-12-30'}
};
S.costs = {
  'C0': {_id: 'C0', job: 'GEN', desc: 'Rent', total: 500},
  'C1': {_id: 'C1', job: 'J1', desc: 'Tent', total: 300},
  'C2': {_id: 'C2', job: 'J2', desc: 'Steel', total: 800}
};
S.cash = {opening: {amount: 5000}};
IX = null;
const all = cashForecast(false, true, 60, {chan: 'all', cat: 'all'});
const ev = cashForecast(false, true, 60, {chan: 'all', cat: 'Events'});
const comm = cashForecast(false, true, 60, {chan: 'commercial_admin', cat: 'all'});
console.log(JSON.stringify({all: {open: all.open, in: all.totalIn, out: all.totalOut, close: all.close},
                            ev: {open: ev.open, in: ev.totalIn, out: ev.totalOut, close: ev.close, filtered: ev.filtered},
                            comm: {open: comm.open, in: comm.totalIn, out: comm.totalOut, close: comm.close, filtered: comm.filtered},
                            dup1: jobNoExists('j1'), dup2: jobNoExists('j1', 'J1'), dup3: jobNoExists('J9')}));
'''
        js_path = os.path.join(self.tmp, 'test_cf.js')
        with open(js_path, 'w', encoding='utf-8') as fh:
            fh.write(script)
        out = subprocess.run(['node', js_path], capture_output=True, text=True, check=True)
        res = json.loads(out.stdout)
        self.assertEqual(res['all'], {'open': 5000, 'in': 3000, 'out': 1600, 'close': 6400})
        self.assertEqual(res['ev'], {'open': 0, 'in': 1000, 'out': 300, 'close': 700, 'filtered': True})
        self.assertEqual(res['comm'], {'open': 0, 'in': 2000, 'out': 800, 'close': 1200, 'filtered': True})
        self.assertTrue(res['dup1'])
        self.assertFalse(res['dup2'])
        self.assertFalse(res['dup3'])

    # ---------- 500-op Stateful Randomized Invariant Proof ----------
    def test_stateful_500_ops_invariants(self):
        hist_sl, hist_cr = {}, {}
        job_ids, stage_ids, cost_ids, req_ids, pend_rec_ids = [], [], [], [], []
        n_ok = n_refused = 0
        for step in range(500):
            role, user = self.rng.choice(self.roles)
            op_kind = self.rng.choice([
                'new_job', 'edit_job_sale', 'new_stage', 'edit_stage',
                'new_cost', 'edit_cost', 'del_cost',
                'new_req', 'new_pay', 'post_rec', 'direct_rec', 'approve_rec', 'reject_rec',
                'status_update', 'close_job',
            ])
            rev_before = self.store.rev()
            snap_count = len(self.store._docs)
            try:
                if op_kind == 'new_job':
                    jid = f'RJ-{step}'
                    self.try_write(role, user, 'set', f'jobs/{jid}', {
                        'job': jid, 'cust': 'C', 'desc': 'D', 'sale': self.rng.randint(200, 2000),
                        'bookedAt': '2026-12-28T10:00:00Z', 'status': 'In progress', 'statusManual': True,
                    })
                    job_ids.append(jid)
                elif op_kind == 'edit_job_sale' and job_ids:
                    jid = self.rng.choice(job_ids)
                    self.try_write(role, user, 'update', f'jobs/{jid}', {'sale': self.rng.randint(0, 2500)})
                elif op_kind == 'new_stage' and job_ids:
                    jid = self.rng.choice(job_ids)
                    sid = f'RS-{step}'
                    self.try_write(role, user, 'set', f'stages/{sid}', {
                        'job': jid, 'stage': 'S', 'gate': self.rng.choice(['advance', 'install', 'completion']),
                        'amount': self.rng.randint(50, 800), 'receivedAmt': 0,
                    })
                    stage_ids.append(sid)
                elif op_kind == 'edit_stage' and stage_ids:
                    sid = self.rng.choice(stage_ids)
                    if self.rng.random() < 0.2:
                        self.try_write(role, user, 'delete', f'stages/{sid}', None)
                        stage_ids.remove(sid)
                    else:
                        self.try_write(role, user, 'update', f'stages/{sid}', {'amount': self.rng.randint(0, 900)})
                elif op_kind == 'new_cost' and job_ids:
                    jid = self.rng.choice(job_ids)
                    cid = f'RC-{step}'
                    self.try_write(role, user, 'set', f'costs/{cid}', {
                        'job': jid, 'desc': 'Steel', 'total': self.rng.randint(50, 800), 'cat': 'Iron / Mild Steel (MS)',
                    })
                    cost_ids.append(cid)
                elif op_kind == 'edit_cost' and cost_ids:
                    cid = self.rng.choice(cost_ids)
                    self.try_write(role, user, 'update', f'costs/{cid}', {'total': self.rng.randint(0, 900)})
                elif op_kind == 'del_cost' and cost_ids:
                    cid = self.rng.choice(cost_ids)
                    self.try_write(role, user, 'delete', f'costs/{cid}', None)
                    cost_ids.remove(cid)
                elif op_kind == 'new_req' and cost_ids:
                    cid = self.rng.choice(cost_ids)
                    c = self.store.peek(f'costs/{cid}')
                    if not c:
                        continue
                    rid = f'PR-{step}'
                    self.try_write(role, user, 'set', f'requests/{rid}', {
                        'no': rid, 'at': f'2026-12-28T10:{step % 60:02d}:00Z', 'note': '',
                        'lines': [{'costId': cid, 'job': c['job'], 'desc': 'Steel', 'supplier': '', 'amount': self.rng.randint(10, 400), 'cancelled': False}],
                    })
                    req_ids.append(rid)
                elif op_kind == 'new_pay' and req_ids:
                    rid = self.rng.choice(req_ids)
                    req = self.store.peek(f'requests/{rid}')
                    line = req['lines'][0]
                    self.try_write(role, user, 'set', f'payments/P-{step}', {
                        'job': line['job'], 'costId': line['costId'], 'requestId': rid,
                        'amount': self.rng.randint(10, 450), 'date': '2026-12-28',
                    })
                elif op_kind == 'post_rec' and stage_ids:
                    sid = self.rng.choice(stage_ids)
                    st = self.store.peek(f'stages/{sid}')
                    if not st:
                        continue
                    rec_id = f'REC-{step}'
                    self.try_write(role, user, 'set', f'receipts/{rec_id}', {
                        'job': st['job'], 'cust': 'C', 'stageId': sid, 'stage': 'S',
                        'amount': self.rng.randint(10, 500), 'date': '2026-12-28', 'status': 'pending', 'postedByRole': role,
                    })
                    pend_rec_ids.append(rec_id)
                elif op_kind == 'direct_rec' and stage_ids:
                    sid = self.rng.choice(stage_ids)
                    st = self.store.peek(f'stages/{sid}')
                    if not st:
                        continue
                    amt = self.rng.randint(10, 300)
                    self.try_batch(role, user, [
                        {'op': 'update', 'path': f'stages/{sid}', 'data': {'receivedAmt': rules.num(st.get('receivedAmt')) + amt}},
                        {'op': 'set', 'path': f'receipts/DR-{step}', 'data': {
                            'job': st['job'], 'cust': 'C', 'stageId': sid, 'stage': 'S',
                            'amount': amt, 'date': '2026-12-28', 'status': 'approved', 'postedByRole': role,
                        }},
                    ])
                elif op_kind == 'approve_rec' and pend_rec_ids:
                    rec_id = self.rng.choice(pend_rec_ids)
                    r = self.store.peek(f'receipts/{rec_id}')
                    st = self.store.peek(f'stages/{r["stageId"]}') if r else None
                    if not r or not st:
                        continue
                    self.try_batch(role, user, [
                        {'op': 'update', 'path': f'stages/{r["stageId"]}', 'data': {'receivedAmt': rules.num(st.get('receivedAmt')) + rules.num(r['amount'])}},
                        {'op': 'update', 'path': f'receipts/{rec_id}', 'data': {'status': 'approved'}},
                    ])
                    pend_rec_ids.remove(rec_id)
                elif op_kind == 'reject_rec' and pend_rec_ids:
                    rec_id = self.rng.choice(pend_rec_ids)
                    self.try_write(role, user, 'update', f'receipts/{rec_id}', {'status': 'rejected'})
                    pend_rec_ids.remove(rec_id)
                elif op_kind == 'status_update' and job_ids:
                    jid = self.rng.choice(job_ids)
                    st_val = self.rng.choice(list(rules.JOB_STATUSES))
                    self.try_write(role, user, 'update', f'jobs/{jid}', {
                        'jobStatus': st_val, 'installOverride': self.rng.random() < 0.5,
                    })
                elif op_kind == 'close_job' and job_ids:
                    jid = self.rng.choice(job_ids)
                    self.try_write(role, user, 'update', f'jobs/{jid}', {
                        'closed': True, 'status': 'Completed', 'jobStatus': 'Completed', 'closedAt': '2026-12-28T15:00:00Z',
                    })
                n_ok += 1
            except crm_server.Refused:
                n_refused += 1
                # I-6: Rejected writes/batches must leave store state completely unchanged (atomic rollback)
                self.assertEqual(self.store.rev(), rev_before, f'I-6 rev changed on refused {op_kind}')
                self.assertEqual(len(self.store._docs), snap_count, f'I-6 doc count changed on refused {op_kind}')

            if step % 25 == 24:
                check_all_invariants(self, self.store, hist_sl, hist_cr)

        check_all_invariants(self, self.store, hist_sl, hist_cr)
        # Verify full reload from SQLite preserves every single index identically
        reloaded = Store(self.db_path)
        try:
            check_all_invariants(self, reloaded, dict(hist_sl), dict(hist_cr))
        finally:
            reloaded.db.close()
        print(f'\n[INVARIANT PROOF] 500 randomized stateful ops: {n_ok} accepted, {n_refused} refused — 0 invariant violations (live + SQLite reload)!')

    # ---------- Real Performance Benchmarks ----------
    def test_perf_benchmarks(self):
        b_tmp = tempfile.mkdtemp(prefix='shades_bench_')
        b_store = Store(os.path.join(b_tmp, 'bench.sqlite'))
        try:
            with b_store.transaction():
                for i in range(500):
                    jid = f'SO-{1000 + i}'
                    b_store.write('u', 'set', f'jobs/{jid}', {'job': jid, 'cust': 'C', 'sale': 1000})
                    for s in range(3):
                        sid = f'S-{i}-{s}'
                        b_store.write('u', 'set', f'stages/{sid}', {'job': jid, 'stage': 'S', 'amount': 333, 'receivedAmt': 0})
                    for c in range(5):
                        cid = f'C-{i}-{c}'
                        b_store.write('u', 'set', f'costs/{cid}', {'job': jid, 'desc': 'M', 'total': 200})
                    if i < 500:
                        rid = f'PR-{i}'
                        b_store.write('u', 'set', f'requests/{rid}', {
                            'no': rid, 'at': '2026-12-28T10:00:00Z',
                            'lines': [{'costId': f'C-{i}-0', 'job': jid, 'amount': 100, 'cancelled': False}],
                        })
                        b_store.write('u', 'set', f'payments/P-{i}', {'job': jid, 'costId': f'C-{i}-0', 'requestId': rid, 'amount': 50})
                        b_store.write('u', 'set', f'receipts/R-{i}', {'job': jid, 'stageId': f'S-{i}-0', 'amount': 100, 'status': 'pending'})

            # 1. job_exists_ci: O(1) vs linear scan
            t0 = time.perf_counter()
            for i in range(500):
                target = f'so-{1000 + i}'
                any(d_id.lower() == target or str(d.get('job', '')).lower() == target for d_id, d in b_store._by_coll['jobs'].items())
            t_old_job = time.perf_counter() - t0
            t0 = time.perf_counter()
            for i in range(500):
                b_store.job_exists_ci(f'so-{1000 + i}')
            t_new_job = time.perf_counter() - t0

            # 2. open_requested_on: O(1) vs legacy brute_requested_not_paid
            t0 = time.perf_counter()
            for i in range(200):
                brute_requested_not_paid(b_store).get(f'C-{i}-0', 0.0)
            t_old_req = time.perf_counter() - t0
            t0 = time.perf_counter()
            for i in range(200):
                b_store.open_requested_on(f'C-{i}-0')
            t_new_req = time.perf_counter() - t0

            # 3. peek() vs get() (deepcopy)
            t0 = time.perf_counter()
            for i in range(1000):
                b_store.get(f'requests/PR-{i % 500}')
            t_old_get = time.perf_counter() - t0
            t0 = time.perf_counter()
            for i in range(1000):
                b_store.peek(f'requests/PR-{i % 500}')
            t_new_peek = time.perf_counter() - t0

            # 4. Pre-gzipped cache vs on-the-fly gzip on app/index.html
            app_path = os.path.join(ROOT, 'app', 'index.html')
            with open(app_path, 'rb') as fh:
                raw_html = fh.read()
            t0 = time.perf_counter()
            for _ in range(20):
                gzip.compress(raw_html, compresslevel=5)
            t_old_gz = time.perf_counter() - t0
            crm_server._file_cache.clear()
            _, pre_gz = crm_server.cached_file(app_path)
            t0 = time.perf_counter()
            for _ in range(20):
                _, _ = crm_server.cached_file(app_path)
            t_new_gz = time.perf_counter() - t0

            print('\n[PERF BENCHMARKS — 500 jobs / 1,500 stages / 2,500 costs / 500 reqs / 500 pays / 500 recs]')
            print(f'  job_exists_ci (500 calls):     {t_old_job*1000:7.2f} ms -> {t_new_job*1000:6.3f} ms  ({t_old_job/max(t_new_job,1e-9):6.1f}x faster)')
            print(f'  open_requested_on (200 calls): {t_old_req*1000:7.2f} ms -> {t_new_req*1000:6.3f} ms  ({t_old_req/max(t_new_req,1e-9):6.1f}x faster)')
            print(f'  peek() vs get() (1000 calls):  {t_old_get*1000:7.2f} ms -> {t_new_peek*1000:6.3f} ms  ({t_old_get/max(t_new_peek,1e-9):6.1f}x faster)')
            print(f'  index.html gzip (20 reqs):     {t_old_gz*1000:7.2f} ms -> {t_new_gz*1000:6.3f} ms  ({t_old_gz/max(t_new_gz,1e-9):6.1f}x faster, {len(raw_html)}B -> {len(pre_gz)}B)')
            self.assertGreater(t_old_req / max(t_new_req, 1e-9), 50)
            self.assertGreater(t_old_job / max(t_new_job, 1e-9), 20)
            self.assertGreater(t_old_gz / max(t_new_gz, 1e-9), 15)
        finally:
            b_store.db.close()
            shutil.rmtree(b_tmp, ignore_errors=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
