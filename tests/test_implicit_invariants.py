#!/usr/bin/env python3
"""The implicit invariants of Shades-CRM's write rules, stated explicitly and checked.

Finite-domain invariants are proved by exhaustive enumeration; the rest are property-tested with an
adversarial fuzzer that sends random non-admin writes (any collection, any field, odd values) through
rules.check and the real Store, and checks every invariant after every accepted write.
    python tests/test_implicit_invariants.py
"""
import itertools
import json
import math
import os
import random
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'server'))
import rules  # noqa: E402
from store import Store  # noqa: E402

NON_ADMIN = ('sales', 'impl', 'accounts')
ALL_ROLES = NON_ADMIN + ('admin', None)
WORKFLOW = ('costingDoneAt', 'recostAt', 'deliveredAt', 'installedAt', 'fabDoneAt', 'paintDoneAt',
            'closed', 'closedAt', 'tallyCogs')
JOB_FIELDS = sorted(rules.SALES_BOOKING | rules.IMPL_JOB | rules.ACCOUNTS_JOB
                    | {'deliveredManual', 'installedAt', 'crmOnly', 'bogus'})


class FakeStore:
    """Just enough of Store for the rules: one job with its stages and costs."""
    def __init__(self, docs=None, paid=None):
        self.docs, self.paid = docs or {}, paid or {}

    def get(self, path):
        return self.docs.get(path)

    def by_job(self, coll, job_id):
        return {p.split('/', 1)[1]: d for p, d in self.docs.items() if p.startswith(coll + '/') and d.get('job') == job_id}

    def paid_on(self, cost_id):
        return self.paid.get(cost_id, 0.0)


class ExhaustiveProofs(unittest.TestCase):
    """Each test enumerates its whole (finite) input domain, so passing is a proof for that domain."""

    def test_p1_activity_log_is_append_only(self):
        doc = {'action': 'x'}
        for role, old, new in itertools.product(ALL_ROLES, (None, doc), (None, doc, {'action': 'y'})):
            ok = rules.check(FakeStore(), 'u', role, 'log', 'L1', old, new) is None
            if role not in ('admin',) and ok:
                self.assertTrue(old is None and new is not None, (role, old, new))

    def test_p3_request_lines_are_frozen_and_cancel_is_one_way(self):
        line = {'costId': 'C', 'job': 'J', 'amount': 5}
        variants = [line, {**line, 'cancelled': True}, {**line, 'cancelled': False}, {**line, 'amount': 6}]
        seqs = [list(p) for n in (1, 2) for p in itertools.product(variants, repeat=n)]
        for role, a, b in itertools.product(NON_ADMIN, seqs, seqs + [[]]):
            old, new = {'no': 'R', 'lines': a}, {'no': 'R', 'lines': b}
            if rules.check(FakeStore(), 'u', role, 'requests', 'R', old, new) is None:
                self.assertEqual(len(a), len(b))
                for x, y in zip(a, b):
                    self.assertEqual({k: v for k, v in x.items() if k != 'cancelled'}, {k: v for k, v in y.items() if k != 'cancelled'})
                    self.assertFalse(x.get('cancelled') and not y.get('cancelled'), (role, a, b))
            self.assertIsNotNone(rules.check(FakeStore(), 'u', role, 'requests', 'R', old, None), 'requests are never deleted')

    def test_p4_confirmed_payments_are_immutable(self):
        p = {'job': 'J', 'costId': 'C', 'requestId': 'R', 'amount': 5}
        for role, new in itertools.product(NON_ADMIN, (None, p, {**p, 'amount': 1})):
            self.assertIsNotNone(rules.check(FakeStore(), 'u', role, 'payments', 'P', p, new), (role, new))

    def test_p5_only_admin_reopens_or_unsets_completed_steps(self):
        stamps = ('installedAt', 'fabDoneAt', 'paintDoneAt', 'costingDoneAt')
        values = (None, '', 't1', 't2', True, False)
        base = {'job': 'J', 'bookedAt': 't0', 'deliveredAt': 't', 'installedAt': 't', 'fabDoneAt': 't',
                'paintDoneAt': 't', 'costingDoneAt': 't', 'closed': True}
        for role, field, val, closed in itertools.product(NON_ADMIN, stamps + ('closed', 'deliveredAt'), values, (False, True)):
            old = {**base, 'closed': closed}
            new = {**old, field: val}
            if old.get(field) == val:
                continue
            ok = rules.check_job(FakeStore(), role, 'J', old, new) is None
            if field == 'costingDoneAt' and old['costingDoneAt'] and val:
                continue  # re-submitting a cost sheet moves the timestamp; only unsetting it is guarded
            if field == 'closed' and closed:
                self.assertFalse(ok, f'{role} reopened a closed job')
            elif field in stamps:
                self.assertFalse(ok, f'{role} changed completed {field} {old.get(field)!r} -> {val!r}')
            elif field == 'deliveredAt':
                self.assertFalse(ok, f'{role} changed a recorded (non-manual) delivery')

    def test_p5b_cost_sheet_reopens_only_with_a_revision_record(self):
        """Found broken: Implementation could clear costingDoneAt directly, unlocking the cost sheet with no reason or revision."""
        old = {'job': 'J', 'bookedAt': 't0', 'costingDoneAt': 't1', 'costRevs': [{'no': 1}]}
        for recost, revs in itertools.product((None, 't2'), ([{'no': 1}], [{'no': 1}, {'no': 2}], [])):
            new = {**old, 'costingDoneAt': None, 'recostAt': recost, 'costRevs': revs}
            ok = rules.check_job(FakeStore(), 'impl', 'J', old, new) is None
            self.assertEqual(ok, bool(recost) and len(revs) == 2, (recost, revs))

    def test_p6_new_bookings_start_clean(self):
        """Every new job written by a non-admin has no workflow progress (found broken: Sales could book a job
        already delivered, installed, closed)."""
        base = {'job': 'J', 'cust': 'c', 'sale': 100, 'bookedAt': 't', 'costingPending': True}
        for role, field, val in itertools.product(NON_ADMIN, JOB_FIELDS, (None, 't', True, 5, [], [{'stage': 'x'}])):
            new = {**base, field: val}
            if rules.check_job(FakeStore(), role, 'J', None, new) is None:
                self.assertEqual(role, 'sales')
                self.assertLessEqual(set(new), rules.SALES_BOOKING, field)
                self.assertFalse(any(new.get(w) not in (None, False) for w in WORKFLOW), (field, val))
        self.assertIsNotNone(rules.check_job(FakeStore(), 'sales', 'J', None, {**base, 'job': 'OTHER'}), 'job id must match the path')

    def test_p7_money_checks_accept_only_finite_non_negative_numbers(self):
        pool = [0, 1, 2.5, -0.0, -1, -1e-9, 10**30, float('inf'), float('-inf'), float('nan'), True, False, None, '', '5', [], {}]
        for v in pool:
            if rules.is_nonneg(v):
                self.assertTrue(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0, v)
                json.dumps(v, allow_nan=False)
        for role, field, v in itertools.product(NON_ADMIN, rules.MONEY, pool):
            new = {'job': 'J', field: v}
            err = rules.check(FakeStore({'jobs/J': {'job': 'J'}}), 'u', role, 'stages', 'S', {'job': 'J'}, new)
            if isinstance(v, float) and not math.isfinite(v):
                self.assertIsNotNone(err, (role, field, v))

    def test_p8_store_rejects_non_json_values_atomically(self):
        tmp = tempfile.mkdtemp()
        try:
            st = Store(os.path.join(tmp, 's.sqlite'))
            st.write('u', 'set', 'jobs/A', {'job': 'A'})
            for bad in (float('nan'), float('inf'), float('-inf')):
                for shape in (lambda b: {'x': b}, lambda b: {'a': [1, {'b': b}]}, lambda b: {'items': [{'qty': b}]}):
                    rev = st.rev()
                    with self.assertRaises(ValueError):
                        st.write('u', 'set', 'jobs/A', shape(bad))
                    self.assertEqual((st.rev(), st.get('jobs/A')), (rev, {'job': 'A'}))
            st.db.close()
            self.assertEqual(Store(os.path.join(tmp, 's.sqlite')).get('jobs/A'), {'job': 'A'})
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class AdversarialStateMachine(unittest.TestCase):
    """Random non-admin writes against the real rules + Store; invariants are checked after every accepted write."""

    def _world(self, path):
        st = Store(path)
        for j in ('J1', 'J2'):
            st.write('admin', 'set', f'jobs/{j}', {'job': j, 'cust': 'C', 'sale': 1000, 'bookedAt': 't0', 'costingPending': True})
            st.write('admin', 'set', f'stages/S{j}a', {'job': j, 'stage': 'Advance', 'amount': 600, 'gate': 'advance', 'due': '2026-01-01'})
            st.write('admin', 'set', f'stages/S{j}b', {'job': j, 'stage': 'Final', 'amount': 400, 'gate': 'completion', 'due': '2026-02-01'})
        return st

    def _random_write(self, rng, st, step):
        role = rng.choice(NON_ADMIN)
        jid = rng.choice(['J1', 'J2', 'J3'])
        num = lambda: rng.choice([0, 1, 100, 250, 400, 600, 1000, 5000, -5, '7', None])
        ts = lambda: rng.choice([None, '', 't1', 't2'])
        coll = rng.choice(['jobs', 'jobs', 'jobs', 'stages', 'costs', 'requests', 'payments', 'receipts', 'log'])
        if coll == 'jobs':
            path, old = f'jobs/{jid}', st.get(f'jobs/{jid}')
            if old is None or rng.random() < .1:
                new = {'job': rng.choice([jid, 'X']), 'cust': 'C', 'sale': num(), 'bookedAt': rng.choice(['t0', None]), 'costingPending': True}
                for f in rng.sample(JOB_FIELDS, rng.randint(0, 2)):
                    new[f] = rng.choice([ts(), num(), True])
                old_for_rule = None if old is None else old
            else:
                new, old_for_rule = dict(old), old
                for f in rng.sample(JOB_FIELDS, rng.randint(1, 3)):
                    if f == 'costRevs':
                        cur = list(old.get(f) or [])
                        new[f] = rng.choice([cur + [{'no': len(cur) + 1}], cur[1:], []])
                    elif f in ('closed', 'deliveredManual', 'crmOnly', 'costingPending', 'statusManual'):
                        new[f] = rng.choice([True, False, None])
                    elif f in rules.MONEY or f == 'tally':
                        new[f] = num()
                    else:
                        new[f] = ts()
            return role, path, old_for_rule, new
        if coll == 'stages':
            sid = rng.choice([f'S{jid}a', f'S{jid}b', f'N{step}'])
            path, old = f'stages/{sid}', st.get(f'stages/{sid}')
            if rng.random() < .1:
                return role, path, old, None
            new = dict(old or {'job': jid, 'stage': 'New', 'gate': 'advance'})
            for f in rng.sample(['amount', 'receivedAmt', 'gate', 'job', 'tallyMiss'], rng.randint(1, 2)):
                new[f] = rng.choice(['completion', 'advance', '']) if f == 'gate' else rng.choice(['J1', 'J2']) if f == 'job' else num()
            return role, path, old, new
        if coll == 'costs':
            cid = rng.choice([f'C{jid}1', f'C{jid}2'])
            path, old = f'costs/{cid}', st.get(f'costs/{cid}')
            if old and rng.random() < .2:
                return role, path, old, None
            total = num()
            return role, path, old, {'job': rng.choice([jid, jid, 'J1']), 'cat': rng.choice(['Iron / MS', 'Transport / crane']), 'total': total, 'ex': total}
        if coll == 'requests':
            reqs = list(st.collection('requests').items())
            if reqs and rng.random() < .4:
                rid, old = rng.choice(reqs)
                lines = [dict(l) for l in old['lines']]
                k = rng.randrange(len(lines))
                lines[k][rng.choice(['cancelled', 'cancelled', 'amount'])] = rng.choice([True, False, 1])
                return role, f'requests/{rid}', old, {**old, 'lines': lines}
            rid = f'PR{step}'
            return role, f'requests/{rid}', None, {'no': rid, 'lines': [{'job': jid, 'costId': rng.choice([f'C{jid}1', f'C{jid}2']), 'amount': num()}]}
        if coll == 'payments':
            reqs = list(st.collection('requests').values())
            if not reqs:
                return None
            r = rng.choice(reqs)
            ln = rng.choice(r['lines'])
            return role, f'payments/P{step}', None, {'job': ln['job'], 'costId': ln['costId'], 'requestId': r['no'], 'amount': num()}
        if coll == 'receipts':
            sid = rng.choice([f'S{jid}a', f'S{jid}b'])
            return role, f'receipts/R{step}', None, {'job': jid, 'stageId': sid, 'amount': num(), 'status': rng.choice(['pending', 'approved']), 'postedByRole': role}
        old = st.get('log/L1')
        return role, 'log/L1', old, rng.choice([None, {'action': f'a{step}'}])

    def _violations(self, st, before, path, new):
        bad = []
        for cid, c in st.collection('costs').items():
            if st.paid_on(cid) > rules.num(c.get('total')) + rules.EPS:
                bad.append(('paid more than the cost line', cid))
        for sid, s in st.collection('stages').items():
            if rules.num(s.get('receivedAmt')) > rules.num(s.get('amount')) + rules.EPS:
                bad.append(('received more than the stage', sid))
        for jid, j in st.collection('jobs').items():
            if j.get('installedAt') and not j.get('deliveredAt'):
                bad.append(('installed before delivered', jid))
            if j.get('closed') and not j.get('installedAt'):
                bad.append(('closed before installed', jid))
        old = before.get(path)
        if path.startswith('jobs/') and old:
            if old.get('closed') and not (new or {}).get('closed'):
                bad.append(('closed job reopened', path))
        if path.startswith(('payments/', 'log/')) and old is not None:
            bad.append(('immutable document changed', path))
        return bad

    def test_s1_adversarial_writes_never_break_invariants(self):
        tmp = tempfile.mkdtemp()
        found = {}
        accepted = 0
        try:
            for seed in range(12):
                rng = random.Random(seed)
                st = self._world(os.path.join(tmp, f'w{seed}.sqlite'))
                for step in range(700):
                    w = self._random_write(rng, st, step)
                    if not w:
                        continue
                    role, path, old, new = w
                    coll, doc_id = path.split('/', 1)
                    if st.get(path) != old:
                        old = st.get(path)
                    if rules.check(st, 'u-' + str(role), role, coll, doc_id, old, new) is not None:
                        continue
                    before = {path: old}
                    st.write('u', 'delete' if new is None else 'set', path, new)
                    accepted += 1
                    for v in self._violations(st, before, path, new):
                        found.setdefault(v[0], (seed, step, role, path, old, new))
                st.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        self.assertGreater(accepted, 500, 'the fuzzer must get writes past the rules to be meaningful')
        self.assertEqual(found, {}, json.dumps(found, indent=1, default=str)[:3000])


if __name__ == '__main__':
    unittest.main(verbosity=2)
