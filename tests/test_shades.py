#!/usr/bin/env python3
"""What Shades CRM does its own way: VAT, fabrication and painting, the Customer Cost Sheet refresh,
and loading a backup of the earlier Shades CRM. All names and amounts here are made up.
    python tests/test_shades.py
"""
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_properties import ROOT  # noqa: E402  (also puts server/ on sys.path)
from test_regressions import APP_SRC, VM_PRELUDE, node_json  # noqa: E402
import rules  # noqa: E402
import server as srv  # noqa: E402
from store import COLLECTIONS, Store  # noqa: E402

XLSX_PATH = os.path.join(ROOT, 'server', 'web', 'vendor', 'xlsx.full.min.js')

# A backup as the earlier Shades CRM writes it: no bookedAt, no element, "Import" stamps.
OLD_BACKUP = {'app': 'shades-job-costs', 'version': 2, 'collections': {
    'jobs': {
        '9001': {'job': '9001', 'cust': 'Old Client', 'loc': 'Barka', 'sale': 1050, 'status': 'In progress', 'group': 'running',
                 'plannedEnd': '2026-04-10', 'costingPending': False, 'byName': 'Import'},
        'GEN': {'job': 'GEN', 'cust': 'General', 'sale': 0, 'status': 'In progress', 'group': 'running', 'byName': 'Import'}},
    'stages': {'S9001-3': {'job': '9001', 'stage': 'Advance', 'amount': 525, 'receivedAmt': 525, 'receivedDate': '2026-03-01', 'byName': 'Import'},
               'S9001-4': {'job': '9001', 'stage': 'Final', 'amount': 525, 'receivedAmt': 0, 'byName': 'Import'}},
    'costs': {'9001-10': {'job': '9001', 'cat': 'Iron / MS', 'desc': 'Box section', 'supplier': '', 'ex': 200, 'vat': 10, 'total': 210, 'remark': 'paid', 'requested': False, 'byName': 'Import'},
              '9001-11': {'job': '9001', 'cat': 'Powder coating / painting', 'desc': 'Powder coating', 'supplier': 'Colour Co', 'ex': 100, 'vat': 0, 'total': 100, 'requested': False, 'byName': 'Import'},
              '9001-12': {'job': '9001', 'cat': 'Transport / crane', 'desc': 'Crane', 'supplier': '', 'ex': 50, 'vat': 2.5, 'total': 52.5, 'requested': False, 'byName': 'Import'}},
    'payments': {'P-9001-10': {'job': '9001', 'costId': '9001-10', 'desc': 'Box section', 'amount': 210, 'date': '2026-03-02', 'byName': 'Import'}},
    'suppliers': {'s1': {'name': 'Colour Co'}, 's2': {'name': 'Metal Works'}},
    'requests': {}, 'meta': {'settings': {'fabDays': 12, 'paintDays': 4}}}}

LOAD = VM_PRELUDE + r"""
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(r => setImmediate(r)); };
async function load(backup) {
  const seed = {'roles/uAdm': {role: 'admin'}};
  for (const [c, g] of Object.entries(backup.collections)) for (const [id, d] of Object.entries(g)) seed[c + '/' + id] = d;
  const app = makeApp({seed}); app.ctx.XLSX = app.ctx.window.XLSX = require(__XLSX__); await settle(); return app;
}
const fail = e => console.log(JSON.stringify({error: String(e.stack || e)}));
"""

OLD_DATA_JS = LOAD + r"""
(async () => {
  const {run} = await load(__BACKUP__);
  console.log(run(`JSON.stringify({job: jobCalc(S.jobs['9001']), els: list('costs').map(c => [c._id, elementOf(c)]).sort(),
    costed: costingState(S.jobs['9001']).done, vat: [vatOn(200, ''), vatOn(200, '0'), vatOn(200, '3.5'), vatOn(200, 'x'), vatOn(200, '-1')],
    roles: Object.keys(ROLES), views: Object.keys(VIEWS)})`));
})().catch(fail);
"""

REFRESH_JS = LOAD + r"""
(async () => {
  const app = await load(__BACKUP__), {run, docs} = app;
  // One job tab, laid out like the Customer Cost Sheet: column F says what the row is.
  run(`globalThis.book = (rows, value) => {
    const ws = {}, put = (a, v, s) => { if (v !== undefined && v !== null) ws[a] = {v, t: typeof v === 'number' ? 'n' : v instanceof Date ? 'd' : 's', ...(s ? {s} : {})}; };
    put('C2', 'OMR ' + value);
    rows.forEach((r, i) => { const n = r.row || i + 3, orange = {patternType: 'solid', fgColor: {rgb: 'FFC000'}};
      put('A' + n, r.date); put('C' + n, r.desc, r.received ? orange : null); put('F' + n, r.src); put('E' + n, r.amount); put('I' + n, r.ex); put('K' + n, r.total); put('M' + n, r.paidOn); put('O' + n, r.remark); });
    ws['!ref'] = 'A1:P40';
    return {SheetNames: ['Summary', 'New Client Barka 9002', 'Old Client Barka 9001'], Sheets: {Summary: {'!ref': 'A1'}, 'Old Client Barka 9001': ws,
      'New Client Barka 9002': {C2: {v: 'OMR 2,100', t: 's'}, C3: {v: 'Advance', t: 's'}, F3: {v: 'Payment', t: 's'}, E3: {v: 2100, t: 'n'}, '!ref': 'A1:P5'}}};
  };
  globalThis.rows = [
    {row: 3, desc: 'Advance', src: 'Payment', amount: 525, received: true, paidOn: new Date(2026, 2, 1)},
    {row: 4, desc: 'Final', src: 'Payment', amount: 525},
    {row: 10, desc: 'Box section', src: 'Material', ex: 200, total: 210, remark: 'paid', paidOn: new Date(2026, 2, 2)},
    {row: 11, desc: 'Powder coating', src: 'Outsource', ex: 120, total: 126},
    {row: 13, desc: 'Advance to Metal Works 50%', src: 'Outsource', ex: 400, total: 420, remark: 'paid', paidOn: new Date(2026, 2, 5)}];
  globalThis.plan = () => buildPlan(SP.parse(XLSX, book(rows, '1,155'), list('suppliers').map(s => s.name)), null);`);
  const first = run(`(() => { const p = plan(); RF.plan = p; return JSON.stringify({ops: p.ops.map(o => [o.kind, o.path]), notes: p.notes, preview: simulate(p.ops)}); })()`);
  await run('applyPlan()'); await settle();
  const totals = run('JSON.stringify(totals(activeJobs()))'), again = run('JSON.stringify(plan().ops)');
  // A job booked in the CRM belongs to the CRM: the sheet no longer changes it.
  await app.db.doc('jobs/9001').update({bookedAt: '2026-03-01T00:00:00Z'}); await settle();
  const booked = run(`(() => { rows[4].ex = 999; rows[4].total = 1048.95; const p = plan(); return JSON.stringify({ops: p.ops, notes: p.notes}); })()`);
  // Back to a sheet job: a line that dropped out of the sheet goes, unless a payment request points at it.
  await app.db.doc('jobs/9001').update({bookedAt: null});
  await app.db.doc('requests/PR-1').set({no: 'PR-1', at: '2026-03-06T00:00:00Z', lines: [{job: '9001', costId: '9001-11', amount: 126}]}); await settle();
  const dropped = run(`(() => { rows.length = 2; const p = plan(); return JSON.stringify({ops: p.ops.map(o => [o.kind, o.path]), notes: p.notes}); })()`);
  console.log(JSON.stringify({first: JSON.parse(first), totals: JSON.parse(totals), again: JSON.parse(again), booked: JSON.parse(booked), dropped: JSON.parse(dropped),
    docs: Object.fromEntries([...docs].filter(([p]) => /^(jobs|costs|payments|meta|log)\//.test(p)))}));
})().catch(fail);
"""


class ShadesTests(unittest.TestCase):
    def run_js(self, js):
        out = node_json(js, __SRC__=json.dumps(APP_SRC), __BACKUP__=json.dumps(OLD_BACKUP), __XLSX__=json.dumps(XLSX_PATH))
        self.assertNotIn('error', out, out.get('error'))
        return out

    def test_old_backup_shows_the_same_money(self):
        out = self.run_js(OLD_DATA_JS)
        j = out['job']
        self.assertAlmostEqual(j['net'], 1000)            # 1050 with 5% VAT inside
        self.assertAlmostEqual(j['ex'], 350)
        self.assertAlmostEqual(j['total'], 362.5)
        self.assertAlmostEqual(j['gp'], 650)              # before VAT on both sides
        self.assertAlmostEqual(j['receivable'], 525)
        self.assertAlmostEqual(j['payable'], 152.5)       # suppliers are owed the VAT too
        self.assertTrue(out['costed'])
        self.assertEqual(dict(out['els']), {'9001-10': 'fab', '9001-11': 'paint', '9001-12': 'other'})
        self.assertEqual(out['vat'], [10, 0, 3.5, None, None])

    def test_no_carpentry_role_screen_or_record(self):
        out = self.run_js(OLD_DATA_JS)
        self.assertEqual(sorted(out['roles']), ['accounts', 'admin', 'impl', 'sales'])
        self.assertFalse({'carpentry', 'factory'} & set(out['views']))
        self.assertNotIn('matreqs', COLLECTIONS)
        tmp = tempfile.mkdtemp()
        try:
            st = Store(os.path.join(tmp, 'a.sqlite'))
            owner = st.add_user('owner', 'Owner', 'password-123', True)
            uid = st.add_user('shop', 'Shop', 'password-123')
            st.write(owner, 'set', f'roles/{uid}', {'role': 'carpentry'})
            self.assertIsNone(st.role_of(st.user(user_id=uid)))
            self.assertIsNotNone(rules.check(st, uid, None, 'jobs', 'J', None, {'job': 'J'}))
            self.assertEqual(srv.visible_doc(None, uid, 'jobs/J', {'sale': 5})[0], False)
            st.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_server_import_takes_an_old_backup(self):
        tmp = tempfile.mkdtemp()
        try:
            st = Store(os.path.join(tmp, 'a.sqlite'))
            self.assertEqual(st.import_backup(OLD_BACKUP), 11)
            self.assertEqual(st.get('costs/9001-11')['ex'], 100)
            self.assertAlmostEqual(rules.client_balance(st, '9001', st.get('jobs/9001')), 525)
            self.assertFalse(rules.delivery_unlocked(st, '9001', st.get('jobs/9001')))  # painting is not paid yet
            st.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_refresh_from_the_cost_sheet(self):
        out = self.run_js(REFRESH_JS)
        docs, first = out['docs'], out['first']
        ops = {p: k for k, p in first['ops']}
        self.assertEqual(ops, {'jobs/9002': 'set', 'stages/S9002-3': 'set', 'jobs/9001': 'update', 'costs/9001-11': 'update',
                               'costs/9001-13': 'set', 'payments/P-9001-13': 'set', 'costs/9001-12': 'delete'})
        self.assertEqual((docs['jobs/9001']['sale'], docs['jobs/9002']['sale']), (1155, 2100))
        self.assertEqual((docs['costs/9001-11']['ex'], docs['costs/9001-11']['vat'], docs['costs/9001-11']['supplier']), (120, 6, 'Colour Co'))
        self.assertEqual(docs['costs/9001-13']['supplier'], 'Metal Works')
        self.assertEqual(docs['payments/P-9001-13']['amount'], 420)
        self.assertNotIn('costs/9001-12', docs)
        for k in ('receivable', 'payable', 'paid', 'received'):  # the preview promised what was then saved
            self.assertAlmostEqual(first['preview'][k], out['totals'][k], msg=k)
        self.assertEqual(out['again'], [], 'a second refresh with the same sheet changes nothing')
        self.assertEqual(docs['meta/settings']['fabDays'], 12)
        self.assertEqual(docs['meta/settings']['lastRefresh']['updates'], 7)
        self.assertTrue(any(d.get('action') == 'Refreshed from cost sheet' for p, d in docs.items() if p.startswith('log/')))
        self.assertEqual(out['booked']['ops'], [])
        self.assertTrue(any('booked in the CRM' in n for n in out['booked']['notes']))
        dropped = [p for k, p in out['dropped']['ops'] if k == 'delete']
        self.assertIn('costs/9001-13', dropped)
        self.assertNotIn('costs/9001-11', dropped)
        self.assertTrue(any('payment request' in n for n in out['dropped']['notes']))


if __name__ == '__main__':
    unittest.main(verbosity=2)
