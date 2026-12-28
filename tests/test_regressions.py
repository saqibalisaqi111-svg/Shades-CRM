#!/usr/bin/env python3
"""Property tests for the bugs fixed and the invariants introduced in the Dec 2026 work:
render cache soundness, item-type routing, hidden-tab validation,
linear backup import, UTF-8 test harness.
    python tests/test_regressions.py
"""
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
if TESTS_DIR not in sys.path:
    sys.path.insert(0, TESTS_DIR)
from test_properties import CHROME, ROOT, SERVER_DIR, _CDP, run_node  # noqa: E402  (also puts server/ on sys.path)
from store import Store  # noqa: E402
import rules  # noqa: E402

APP_SRC = ''.join(open(os.path.join(ROOT, 'app', 'src', n), encoding='utf-8').read() + '\n'
                  for n in ('core.js', 'views.js', 'refresh.js', 'actions.js'))

# Loads the real app into a Node VM with a fake clock, a persistent fake DOM and an in-memory db
# that behaves like server/web/hosted.js (synchronous snapshot emits on every write).
VM_PRELUDE = r"""
const vm = require('vm');
function makeApp(opts) {
  const st = {now: Date.parse('2026-03-20T10:00:00Z')};
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(st.now); } static now() { return st.now; } }
  const els = new Map();
  const mkEl = () => ({innerHTML: '', textContent: '', hidden: false, className: '', dataset: {}, style: {}, value: '',
    classList: {toggle() {}, add() {}, remove() {}, contains() { return false; }},
    querySelector() { return null; }, querySelectorAll() { return []; }, appendChild() {}, remove() {}, contains() { return false; },
    matches() { return false; }, focus() {}, blur() {}, addEventListener() {}, after() {}, setAttribute() {}, removeAttribute() {}});
  const el = s => { if (!els.has(s)) els.set(s, mkEl()); return els.get(s); };
  const docs = new Map(), subs = [], collOf = p => p.split('/')[0];
  const snapDoc = p => ({id: p.split('/')[1], exists: docs.has(p), data: () => JSON.parse(JSON.stringify(docs.get(p))), metadata: {fromCache: false}});
  const snapColl = c => ({docs: [...docs.keys()].filter(p => collOf(p) === c).sort().map(snapDoc), metadata: {fromCache: false}});
  const write = (op, p, d) => {
    if (op === 'delete') docs.delete(p); else if (op === 'update') docs.set(p, {...(docs.get(p) || {}), ...d}); else docs.set(p, d);
    for (const s of subs) if (s.path === p || s.path === collOf(p)) s.cb(s.isDoc ? snapDoc(s.path) : snapColl(s.path));
  };
  const db = {
    doc: p => ({get: async () => snapDoc(p), set: async d => write('set', p, d), update: async d => write('update', p, d),
                delete: async () => write('delete', p), onSnapshot: cb => { subs.push({path: p, isDoc: true, cb}); cb(snapDoc(p)); }}),
    collection: c => ({onSnapshot: cb => { subs.push({path: c, isDoc: false, cb}); cb(snapColl(c)); }}),
  };
  for (const [p, d] of Object.entries(opts.seed || {})) docs.set(p, d);
  const location = {hash: '#home'};
  const ctx = vm.createContext({
    console, Date: FakeDate, Math, Object, Array, Map, Set, WeakMap, String, Number, Boolean, JSON, Intl, Promise, Error,
    TypeError, RegExp, Symbol, parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent, structuredClone,
    document: {querySelector: s => el(s), querySelectorAll: () => [], getElementById: id => el('#' + id), activeElement: null,
               body: el('body'), documentElement: el('html'), head: el('head'), addEventListener() {}, createElement: mkEl},
    window: {addEventListener() {}, location}, location, localStorage: {getItem: () => null, setItem() {}},
    matchMedia: () => ({matches: false}), requestAnimationFrame: () => 0, cancelAnimationFrame() {}, setInterval: () => 0,
    clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, scrollTo() {}, navigator: {},
    claude: {use: async n => n === 'db' ? db : n === 'user' ? {me: async () => ({id: 'uAdm', name: 'Admin', isOwner: true}),
             can: async () => true, profiles: async () => ({})} : null},
    __now: () => st.now, __setNow: v => { st.now = v; },
  });
  vm.runInContext(SRC, ctx);
  return {ctx, db, st, el, docs, run: code => vm.runInContext(code, ctx)};
}
const SRC = __SRC__;
"""

RENDER_CACHE_JS = VM_PRELUDE + r"""
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PRODS = ['Pergola', 'Shade', 'Decking', 'Old product', '3rd Party'];
const CATS = ['Iron / MS', 'Powder coating / painting', 'Transport / crane', 'Outsourced fabrication', 'Fabric / shade cloth'];

async function runSeed(seed, steps) {
  const R = rng(seed), pick = a => a[Math.floor(R() * a.length)], int = (a, b) => a + Math.floor(R() * (b - a + 1));
  const base = Date.parse('2026-03-20T10:00:00Z'), iso = h => new Date(base - h * 3600000).toISOString();
  let n = 0; const id = p => p + (++n);
  const items = () => Array.from({length: int(0, 3)}, () => { const it = {product: pick(PRODS), variation: 'Standard', qty: int(1, 3), rate: 100, amount: 100};
    const t = pick([null, 'fab', 'thirdparty', 'svc_in', 'svc_out']); if (t) it.category = t; return it; });
  const job = j => ({job: j, cust: 'C' + j, sale: pick([0, 525, 1050, 4200]), bookedAt: iso(int(0, 200)), items: items(),
    jobCategory: pick(['Residential', 'Commercial Projects', 'Events']), saleChannel: pick(['standard', 'sales_admin', 'commercial_admin']),
    ...(R() < .5 ? {costingDoneAt: iso(int(0, 100))} : {}), ...(R() < .3 ? {fabDoneAt: iso(int(0, 50))} : {}), ...(R() < .15 ? {closed: true} : {})});
  const seed0 = {'meta/settings': {currency: 'OMR', deliverDays: 25, countStart: 'first'}, 'roles/uAdm': {role: 'admin'}};
  const jobIds = [];
  for (let i = 0; i < 6; i++) { const j = String(500 + i); jobIds.push(j); seed0['jobs/' + j] = job(j); }
  const app = makeApp({seed: seed0}), {db, run, st} = app;
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
  const views = run('Object.keys(VIEWS)');
  const costIds = [], reqLines = [];
  const ops = [
    () => { const j = pick(jobIds); db.doc('jobs/' + j).update(pick([{sale: int(0, 9000)}, {fabDoneAt: R() < .5 ? iso(int(0, 50)) : null}, {closed: R() < .3},
      {costingDoneAt: R() < .5 ? iso(int(0, 90)) : null}, {deliveryDate: R() < .5 ? iso(-int(0, 480)).slice(0, 10) : null},
      {recostAt: R() < .3 ? iso(int(0, 80)) : null}, {items: items()}, {jobCategory: pick(['Residential', 'Events'])},
      {paintDoneAt: R() < .5 ? iso(1) : null}, {materialOrderedAt: R() < .5 ? iso(2) : null}])); return 'job ' + j; },
    () => { const j = String(600 + (++n)); jobIds.push(j); db.doc('jobs/' + j).set(job(j)); return 'new job ' + j; },
    () => { const j = pick(jobIds); const c = id('c'); costIds.push([c, j]); const ex = int(10, 900);
      db.doc('costs/' + c).set({job: j, desc: 'Line ' + c, ex, vat: ex * .05, total: ex * 1.05, cat: pick(CATS), qty: 1, rate: ex, at: iso(int(0, 50))}); return 'cost ' + c; },
    () => { if (!costIds.length) return 'noop'; const [c] = pick(costIds); db.doc('costs/' + c).delete(); return 'del cost ' + c; },
    () => { const j = pick(jobIds); const s = id('s'); const amt = pick([100, 525, 1050]);
      db.doc('stages/' + s).set({job: j, stage: 'Advance', amount: amt, gate: pick(['advance', 'install', 'completion', '']),
        due: iso(int(-200, 200)).slice(0, 10), receivedAmt: R() < .5 ? amt : 0}); return 'stage ' + s; },
    () => { if (!costIds.length) return 'noop'; const [c, j] = pick(costIds); const p = id('p');
      db.doc('payments/' + p).set({job: j, costId: c, amount: int(1, 500), at: iso(int(0, 120)), date: iso(1).slice(0, 10)}); return 'pay ' + p; },
    () => { if (!costIds.length) return 'noop'; const [c, j] = pick(costIds); const r = id('PR');
      db.doc('requests/' + r).set({no: r, at: iso(int(0, 100)), lines: [{job: j, costId: c, desc: 'x', amount: int(1, 900), cancelled: R() < .2}]}); return 'req ' + r; },
    () => { const l = id('L'); db.doc('log/' + l).set({action: 'x', detail: 'y', at: iso(0)}); return 'log ' + l; },
    () => { const m = id('u'); db.doc('members/' + m).set({firstAt: iso(0)}); return 'member ' + m; },
    () => { db.doc('meta/settings').update(pick([{deliverDays: int(1, 60)}, {salesSeesCost: R() < .5}, {currency: pick(['OMR', 'AED'])},
      {countStart: pick(['first', 'all'])}, {fabDays: int(1, 30)}, {vatPct: pick([0, 5, 10])}])); return 'settings'; },
    () => { db.doc('cash/opening').set({amount: int(0, 5000), date: '2026-01-01'}); return 'cash'; },
    () => { const v = pick(['', 'sales', 'impl', 'accounts']); run(`viewAs=${JSON.stringify(v)}`); return 'viewAs ' + v; },
    () => { const d = pick([0, 5, 29, 31, 61, 3600, 86400]) * 1000; st.now += d; return 'clock +' + d / 1000 + 's'; },
    () => { const h = R() < .25 ? 'job-' + pick(jobIds) : pick(views); run(`location.hash=${JSON.stringify('#' + h)};route()`); return 'route ' + h; },
  ];
  const hist = [];
  run('forced=true;draw()');
  for (let i = 0; i < steps; i++) {
    hist.push(pick(ops)());
    let got, want, age;
    try {
      run('draw()');
      got = app.el('#main').innerHTML; age = st.now - run('IX.now');
      const keep = st.now; st.now = run('IX.now');
      run('IX=null;forced=true;draw()'); want = app.el('#main').innerHTML; st.now = keep;
    } catch (e) { return {seed, ok: false, step: i, ops: hist.slice(-10), error: String(e && e.stack || e)}; }
    if (age < 0 || age > 30000) return {seed, ok: false, step: i, ops: hist.slice(-10), error: 'render index older than 30s: ' + age};
    if (got !== want) {
      let k = 0; while (k < got.length && got[k] === want[k]) k++;
      return {seed, ok: false, step: i, ops: hist.slice(-10), view: run('view'), role: run('role()'),
              got: got.slice(Math.max(0, k - 80), k + 120), want: want.slice(Math.max(0, k - 80), k + 120)};
    }
  }
  return {seed, ok: true, steps};
}
(async () => {
  const out = [];
  for (const s of __SEEDS__) out.push(await runSeed(s, __STEPS__));
  console.log(JSON.stringify(out));
})().catch(e => { console.log(JSON.stringify([{ok: false, error: String(e.stack || e)}])); });
"""

ITEM_TYPE_JS = VM_PRELUDE + r"""
(async () => {
  const app = makeApp({seed: {'roles/uAdm': {role: 'admin'}}}), {run} = app;
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
  // Every product (catalog, unknown) × category (missing, blank, each valid, junk) × supplier.
  const cases = run(`(() => {
    const out = [], prods = [...catalog().map(p => p.name), 'Custom product'];
    for (const p of prods) for (const c of [undefined, '', ...Object.keys(ITEM_CATS), 'junk'])
      for (const sup of [undefined, 'Acme']) {
        const raw = {product: p, itemName: 'Thing', variation: 'Standard', qty: 1, rate: 10};
        if (c !== undefined) raw.category = c; if (sup) raw.supplier = sup;
        const u = unpackItem(raw), k = packItem(u), k2 = packItem(unpackItem(k));
        out.push({p, c: c ?? '<missing>', sup: !!sup, lineCat: lineCat(raw),
                  packed: k, idempotent: JSON.stringify(k) === JSON.stringify(k2), packedCat: lineCat(k)});
      }
    const defs = catalog().map(p => ({name: p.name, cat: p.cat, def: makeDefaultItem(p.name).category}));
    return {out, defs, cats: Object.keys(ITEM_CATS), supCats: SUPPLIER_CATS};
  })()`);
  console.log(JSON.stringify({cases}));
})().catch(e => console.log(JSON.stringify({error: String(e.stack || e)})));
"""


PAGING_JS = VM_PRELUDE + r"""
(async () => {
  const out = []; let did9 = false;
  for (const seed of [3, 17, 29]) {
    let a = seed; const R = () => (a = (a * 1103515245 + 12345) % 2147483648) / 2147483648, int = (x, y) => x + Math.floor(R() * (y - x + 1));
    const docs = {'meta/settings': {currency: 'OMR', deliverDays: 25}, 'roles/uAdm': {role: 'admin'}};
    const n = int(0, 180);
    for (let i = 0; i < n; i++) {
      const j = String(int(1, 400)), day = `2026-0${int(1, 3)}-${String(int(1, 28)).padStart(2, '0')}`;
      docs['jobs/' + j] = {job: j, cust: 'C' + int(1, 30), sale: int(0, 3) * 350, bookedAt: day + 'T08:00:00Z', closed: R() < .2,
        ...(R() < .5 ? {costingDoneAt: day + 'T12:00:00Z'} : {}), ...(R() < .4 ? {fabDoneAt: day + 'T14:00:00Z'} : {}),
        ...(R() < .3 ? {deliveryDate: `2026-04-${String(int(1, 28)).padStart(2, '0')}`} : {})};
      if (R() < .6) docs['stages/S' + i] = {job: j, stage: 'Advance', amount: 350, gate: R() < .5 ? 'advance' : 'completion', receivedAmt: R() < .2 ? 350 : 0, due: day};
    }
    const app = makeApp({seed: docs}), {run} = app;
    for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
    app.ctx.__skip9 = did9;
    const res = run(`(() => {
      const n0 = Object.keys(S.jobs).length;
      const ids = h => [...h.matchAll(/<tr class="click" data-job="([^"]+)"/g)].map(m => m[1]);
      const bad = [], walk = (key, html, keysOf, all) => {
        const seen = [], pg = () => pages[key];
        for (let p = 0; ; p++) {
          if (pg()) pg().p = p;
          const h = html(), got = ids(h);
          if (got.length > PAGE_SIZE) bad.push([key, 'page too long', got.length]);
          if (!pg() || pg().p !== p) break;
          seen.push(...got);
          if (!/Next →<\\/button>/.test(h) || / disabled>Next/.test(h)) break;
        }
        return seen;
      };
      const tables = [['crm', '#crmlog', () => crmTable(), () => crmRows().map(j => j.job), j => crmKeys(S.jobs[j])],
                      ['cash', '#cash', () => vCash(), () => cashJobRows().map(r => r.j.job), j => { const r = cashJobRows().find(x => x.j.job === j);
                        return [r.j.job, r.j.cust || '', r.oh ? 'Overhead' : stageName(r.j), r.c.sale, r.c.received, r.c.receivable, r.c.paid, r.c.payable, r.netCash]; }]];
      for (const [key, hash, html, all, keysOf] of tables) {
        location.hash = hash; route(); IX = null;
        F.crmStat = 'all'; F.cashStat = 'all'; F.cashTab = 'jobs';
        const want = all();
        for (const col of [null, 0, 1, 2, 3, 4, 5, 6, 7, 8]) for (const dir of col === null ? ['none'] : ['asc', 'desc']) {
          const sk = sortKey(0); if (col === null) delete sortState[sk]; else sortState[sk] = {col, dir};
          const seen = walk(key, html, keysOf, want);
          if (seen.length !== want.length || new Set(seen).size !== seen.length || want.some(j => !seen.includes(j)))
            { bad.push([key, col, dir, 'pages do not partition the rows', seen.length, want.length]); continue; }
          if (col === null) { if (seen.join() !== want.join()) bad.push([key, 'unsorted order changed']); continue; }
          const ks = seen.map(j => { const v = keysOf(j)[col]; return v === undefined || v === '' ? null : typeof v === 'string' ? v.toLowerCase() : v; });
          for (let i = 1; i < ks.length; i++) if (sortCmp(ks[i - 1], ks[i], dir) > 0) { bad.push([key, col, dir, 'out of order at', i, ks[i - 1], ks[i]]); break; }
        }
        delete sortState[sortKey(0)];
        if (want.length > PAGE_SIZE) {
          // A filter change resets to page 1.
          html(); pages[key].p = 1; F.crmStat = F.cashStat = 'open'; html();
          if (pages[key].p !== 0) bad.push([key, 'filter change kept page']);
          F.crmStat = F.cashStat = 'all';
          // Last page, then the data shrinks: the page clamps instead of showing an empty table.
          html(); pages[key].p = 99; const h = html();
          if (ids(h).length !== (want.length % PAGE_SIZE || PAGE_SIZE)) bad.push([key, 'clamp to last page failed']);
        }
      }
      // Every paged table, every column, both directions: pages of 20 rows, joined, equal the one-page table.
      const rowsOf = h => [...h.matchAll(/<tr( class="click[^"]*" data-job="[^"]+")?>[\\s\\S]*?<\\/tr>/g)].map(m => m[0]).filter(r => !r.startsWith('<tr><td colspan') && !r.startsWith('<tr><th'));
      const cover = {};
      const all9 = [['#home', () => { F.dash = 'sales'; }, 'dSales'], ['#home', () => { F.dash = 'jobs'; }, 'dJobs'], ['#home', () => { F.dash = 'late'; }, 'dLate'],
        ['#home', () => { F.dash = 'deps'; }, 'dDeps'], ['#jobs', () => { F.jobs = 'open'; }, 'jobs'], ['#jobs', () => { F.jobs = 'closed'; }, 'closed'],
        ['#summary', () => { F.sum = 'all'; }, 'summary'], ['#notices', () => {}, 'notices'], ['#crmlog', () => { F.crmStat = 'all'; }, 'crm'], ['#cash', () => { F.cashStat = 'all'; F.cashTab = 'jobs'; }, 'cash']];
      for (const [hash, setup, key] of (__skip9 || n0 < 100 ? [] : all9)) {
        location.hash = hash; route(); IX = null; setup();
        const html = () => VIEWS[hash.slice(1)]();
        for (const col of [null, ...Array.from({length: 12}, (_, i) => i)]) for (const dir of col === null ? ['none'] : ['asc', 'desc']) {
          const sk = sortKey(0); if (col === null) delete sortState[sk]; else sortState[sk] = {col, dir};
          PAGE_SIZE = 1e9; const full = rowsOf(html());
          PAGE_SIZE = 20; html(); const joined = [];
          for (let p = 0; p < 1000; p++) {
            pages[key].p = p; const h = html(), got = rowsOf(h);
            if (got.length > 20) bad.push([key, 'page too long', got.length]);
            if (pages[key].p !== p) break;
            joined.push(...got);
            if (!h.includes('Next →') || h.includes('disabled>Next')) break;
          }
          if (joined.join('\\n') !== full.join('\\n')) bad.push([key, col, dir, 'pages differ from the one-page table', joined.length, full.length]);
          cover[key] = Math.max(cover[key] || 0, full.length);
        }
        delete sortState[sortKey(0)]; PAGE_SIZE = 50;
      }
      const want = crmRows().map(j => j.job);
      if (want.length > PAGE_SIZE) {
        location.hash = '#crmlog'; route(); crmTable(); pages.crm.p = 99; crmTable();
        const keep = new Set(want.slice(0, 10)); for (const j of Object.keys(S.jobs)) if (!keep.has(j)) delete S.jobs[j]; IX = null;
        const h2 = crmTable(); if (ids(h2).length !== 10 || pages.crm.p !== 0) bad.push(['crm', 'clamp after shrink failed', ids(h2).length]);
      }
      return {n: n0, bad, cover};
    })()`);
    if (Object.keys(res.cover || {}).length) did9 = true;
    out.push({seed, ...res});
  }
  console.log(JSON.stringify(out));
})().catch(e => console.log(JSON.stringify([{bad: [String(e.stack || e)]}])));
"""


def node_json(js, **subs):
    for k, v in subs.items():
        js = js.replace(k, v)
    return json.loads(run_node(js))


class RegressionTests(unittest.TestCase):
    def test_01_render_cache_matches_fresh_render(self):
        """Background redraws (skip-unchanged DOM, kept render index) always show what a from-scratch
        redraw would, as of a clock at most 30s old, across random writes, role switches, clock jumps and routes."""
        seeds = list(range(1, 41))
        res = node_json(RENDER_CACHE_JS, __SRC__=json.dumps(APP_SRC), __SEEDS__=json.dumps(seeds), __STEPS__='60')
        bad = [r for r in res if not r.get('ok')]
        self.assertFalse(bad, json.dumps(bad[:1], indent=1))
        self.assertEqual(len(res), len(seeds))

    def test_02_item_category_routing_exhaustive(self):
        """Finite domain, so exhaustive enumeration proves it. A valid line category always wins; a line without one
        counts as fabrication until someone edits it; editing never changes a chosen category; a supplier is kept only
        on 3rd Party / Services Outsource lines; the server accepts exactly what the client lets Sales save."""
        res = node_json(ITEM_TYPE_JS, __SRC__=json.dumps(APP_SRC))
        self.assertNotIn('error', res, res.get('error'))
        out = res['cases']
        cats, sup_cats = set(out['cats']), set(out['supCats'])
        self.assertEqual(cats, set(rules.ITEM_CATS))
        for c in out['out']:
            self.assertEqual(c['lineCat'], c['c'] if c['c'] in cats else 'fab', c)
            self.assertTrue(c['idempotent'], c)
            k = c['packed']
            self.assertEqual(k['category'], c['c'] if c['c'] in cats else '', c)
            self.assertEqual('supplier' in k, c['sup'] and k['category'] in sup_cats, c)
            self.assertEqual(rules.validate_job({'items': [k]}) is None, k['category'] in cats, (c, rules.validate_job({'items': [k]})))
        for d in out['defs']:
            self.assertEqual(d['def'], d['cat'] if d['cat'] in cats else '', d)
        self.assertEqual({d['name']: d['cat'] for d in out['defs']},
                         {'Pergola': 'fab', 'Shade': 'fab', 'Roof': 'fab', 'Gates, doors & handrails': 'fab', 'Decking': 'fab',
                          '3rd Party': 'thirdparty', 'Services': ''})
        self.assertEqual(len(out['out']), (len(out['defs']) + 1) * (len(cats) + 3) * 2)

    def test_02b_paged_tables_partition_and_sort_every_row(self):
        """For random data, every column and both directions, on all ten paged tables (CRM Log, Cash, the four Dashboard
        tabs, open and closed Jobs, Job summary with its sections, Notices): the pages joined equal the one-page table,
        rows are in sorted order across page boundaries, pages clamp when data shrinks and reset when filters change."""
        res = node_json(PAGING_JS, __SRC__=json.dumps(APP_SRC))
        for r in res:
            self.assertEqual(r['bad'], [], r)
        self.assertTrue(any(r.get('n', 0) > 100 for r in res), res)
        for key in ('dSales', 'dJobs', 'dLate', 'dDeps', 'jobs', 'closed', 'summary', 'notices', 'crm', 'cash'):
            self.assertTrue(any(r['cover'].get(key, 0) > 20 for r in res), f'{key} never had 2+ pages: {[r["cover"] for r in res]}')

    def test_03_server_rejects_bad_item_categories(self):
        for p in ('Pergola', 'Anything new', '', None, 7, 'x' * 101):
            for c in (None, '', 'junk', 1, 'carpentry') + rules.ITEM_CATS:
                for sup in (None, 'Acme', 5):
                    err = rules.validate_job({'items': [{'product': p, 'qty': 1, 'category': c, 'supplier': sup}]})
                    ok = isinstance(p, str) and 0 < len(p) <= 100 and sup != 5 and c in rules.ITEM_CATS
                    self.assertEqual(err is None, ok, (p, c, sup, err))

    def test_05_failed_import_is_atomic(self):
        tmp = tempfile.mkdtemp()
        try:
            st = Store(os.path.join(tmp, 'a.sqlite'))
            st.write('u', 'set', 'requests/R0', {'no': 'R0', 'lines': [{'job': 'J0', 'desc': 'keep'}]})
            before = (st.rev(), st.collection('requests'))
            real, n = st.write, [0]

            def flaky(*a):
                n[0] += 1
                if n[0] == 7:
                    raise RuntimeError('disk full')
                return real(*a)
            st.write = flaky
            with self.assertRaises(RuntimeError):
                st.import_backup({'collections': {'requests': {f'R{i}': {'no': f'R{i}', 'lines': [{'job': 'J0', 'desc': str(i)}]} for i in range(1, 20)}}})
            self.assertEqual((st.rev(), st.collection('requests')), before)
            st.db.close()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_06_run_node_round_trips_unicode(self):
        rng = random.Random(7)
        pools = [(0x20, 0x7e), (0xa0, 0x24f), (0x600, 0x6ff), (0x2190, 0x21ff), (0x4e00, 0x4fff), (0x1f300, 0x1f5ff)]
        for _ in range(20):
            s = ''.join(chr(rng.randint(*rng.choice(pools))) for _ in range(rng.randint(1, 60))) + ' · → OMR'
            self.assertEqual(json.loads(run_node('console.log(JSON.stringify(%s))' % json.dumps(s))), s)

    def test_07_browser_hidden_tab_validation(self):
        if not os.path.exists(CHROME):
            self.skipTest('Chrome not installed')
        run_dir, prof = tempfile.mkdtemp(prefix='shades_reg_'), tempfile.mkdtemp(prefix='shades_reg_prof_')
        port, cdp_port = 8027, 9257
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen([sys.executable, os.path.join(SERVER_DIR, 'server.py')],
                               env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'REGE2E'},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        chrome = subprocess.Popen([CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
                                   f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
                                  env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cdp = None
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
                    pg = next((t for t in json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                               if t.get('type') == 'page'), None)
                    if pg and pg.get('webSocketDebuggerUrl'):
                        ws_url = pg['webSocketDebuggerUrl']
                        break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)
            cdp = _CDP(ws_url)
            for m in ('Page.enable', 'Runtime.enable', 'Network.enable'):
                cdp.call(m)
            cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})
            base = f'http://127.0.0.1:{port}'
            cdp.call('Page.navigate', {'url': base + '/setup'})
            cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
            for k, v in (('code', 'REGE2E'), ('name', 'Reg Admin'), ('username', 'regadmin'), ('password', 'password-123')):
                cdp.set_val(f'input[name={k}]', v)
            cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
            cdp.wait_for("!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())", 15.0)
            # A required field in a hidden tab switches to that tab instead of silently blocking the submit.
            cdp.eval("location.hash='#sales'")
            cdp.wait_for("!!document.querySelector('#saleform .form-tab[data-tab=\"sf-stages\"]')")
            cdp.click('#saleform .form-tab[data-tab="sf-stages"]')
            cdp.wait_for("document.querySelector('#sf-stages').classList.contains('on')")
            cdp.click('#sf-stages button:not([type=button])')
            cdp.wait_for("document.querySelector('#sf-info').classList.contains('on') && !document.querySelector('#sf-stages').classList.contains('on')")
            self.assertEqual(cdp.eval("document.querySelector('#saleform .form-tab.on').dataset.tab"), 'sf-info')
            self.assertEqual(cdp.eval("location.hash"), '#sales')
            self.assertFalse(cdp.page_errors, cdp.page_errors)
        finally:
            if cdp:
                cdp.close()
            chrome.terminate()
            srv.terminate()
            for p in (chrome, srv):
                try:
                    p.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    p.kill()
            shutil.rmtree(run_dir, ignore_errors=True)
            shutil.rmtree(prof, ignore_errors=True)

    def test_08_browser_product_categories_end_to_end(self):
        """Admin edits the product list; a sale takes in-house, outsource and any-category lines; a category is
        required; a new supplier typed on two lines is created once."""
        if not os.path.exists(CHROME):
            self.skipTest('Chrome not installed')
        run_dir, prof = tempfile.mkdtemp(prefix='shades_cat_'), tempfile.mkdtemp(prefix='shades_cat_prof_')
        port, cdp_port = 8028, 9258
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen([sys.executable, os.path.join(SERVER_DIR, 'server.py')],
                               env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'CATE2E'},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        chrome = subprocess.Popen([CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
                                   f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
                                  env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cdp = None
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            ws_url = None
            for _ in range(80):
                try:
                    op.open(f'http://127.0.0.1:{port}/health', timeout=1)
                    pg = next(t for t in json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                              if t.get('type') == 'page')
                    ws_url = pg['webSocketDebuggerUrl']
                    break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)
            cdp = _CDP(ws_url)
            for m in ('Page.enable', 'Runtime.enable', 'Network.enable'):
                cdp.call(m)
            cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})
            base = f'http://127.0.0.1:{port}'
            live = "!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())"
            cdp.call('Page.navigate', {'url': base + '/setup'})
            cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
            for k, v in (('code', 'CATE2E'), ('name', 'Cat Admin'), ('username', 'catadmin'), ('password', 'password-123')):
                cdp.set_val(f'input[name={k}]', v)
            cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
            cdp.wait_for(live, 15.0)
            docs = "(async () => Object.fromEntries((await (await fetch('/api/sync?since=0')).json()).docs.filter(d => d.d).map(d => [d.p, d.d])))()"

            # Admin: add an item under Decking and save; it survives a reload.
            cdp.eval("location.hash='#admin'")
            cdp.wait_for("!!document.querySelector('#catform [data-act=catAddI][data-p=\"4\"]')")
            cdp.click('#catform [data-act=catAddI][data-p="4"]')
            cdp.wait_for("!!document.querySelector('[data-cat-p=\"4\"][data-cat-i=\"1\"][data-cat-f=name]')")
            cdp.set_val('[data-cat-p="4"][data-cat-i="1"][data-cat-f=name]', 'Composite steps')
            cdp.click('#catform button:not([type=button])')
            cdp.wait_for(f"(async () => (await {docs})['meta/settings']?.productCatalog?.[4]?.items?.[1]?.name === 'Composite steps')()")
            cdp.call('Page.navigate', {'url': base + '/#admin'})
            cdp.call('Page.reload')
            cdp.wait_for("document.querySelector('[data-cat-p=\"4\"][data-cat-i=\"1\"][data-cat-f=name]')?.value === 'Composite steps'", 15.0)

            # Sale form: three kinds of line.
            cdp.eval("location.hash='#sales'")
            cdp.wait_for("!!document.querySelector('#saleform [data-act=addSaleItem]')")
            job = cdp.eval("document.querySelector('#saleform [name=job]').value")
            cdp.set_val('#saleform [name=cust]', 'Category Client')
            cdp.set_val('#saleform [name=sale]', '300')
            cdp.set_val('#stbody tr:first-child [name=st_amount]', '300')
            field = lambda i, f: f'[data-item-field="{f}"][data-idx="{i}"]'
            cdp.click('[data-act=addSaleItem][data-prod="3rd Party"]')
            self.assertEqual(cdp.eval("document.querySelector('[data-item-cat=\"0\"]').value"), 'thirdparty')
            cdp.set_val('[data-item-sup="0"]', '__new')
            cdp.set_val(field(0, 'supplier'), 'New Vendor')
            cdp.set_val(field(0, 'itemName'), 'Gate cladding')
            cdp.click('[data-act=addSaleItem][data-prod="Pergola"]')
            self.assertFalse(cdp.eval("!!document.querySelector('[data-item-sup=\"1\"]')"))
            cdp.set_val(field(1, 'itemName'), 'Aluminium pergola')
            cdp.click('[data-act=addSaleItem][data-prod="Services"]')
            self.assertEqual(cdp.eval("document.querySelector('[data-item-cat=\"2\"]').value"), '')
            cdp.set_val(field(2, 'itemName'), 'Stage lighting rental')
            cdp.click('#sf-info button:not([type=button])')
            cdp.wait_for("document.querySelector('#sf-products').classList.contains('on')")
            self.assertNotIn(f'jobs/{job}', cdp.eval(docs), 'a line without a category must block saving')
            cdp.set_val('[data-item-cat="2"]', 'svc_out')
            cdp.set_val('[data-item-sup="2"]', '__new')
            cdp.set_val(field(2, 'supplier'), 'new vendor')
            cdp.click('#sf-info button:not([type=button])')
            cdp.wait_for(f"location.hash === '#job-{job}'", 15.0)
            cdp.wait_for(f"(async () => !!(await {docs})['jobs/{job}'])()")
            saved = cdp.eval(docs)
            items = saved[f'jobs/{job}']['items']
            self.assertEqual([i['category'] for i in items], ['thirdparty', 'fab', 'svc_out'])
            self.assertEqual([i.get('supplier') for i in items], ['New Vendor', None, 'New Vendor'])
            self.assertEqual(items[1]['itemName'], 'Aluminium pergola')
            self.assertEqual([d['name'] for p, d in saved.items() if p.startswith('suppliers/')], ['New Vendor'])
            self.assertFalse(cdp.page_errors, cdp.page_errors)
        finally:
            if cdp:
                cdp.close()
            chrome.terminate()
            srv.terminate()
            for p in (chrome, srv):
                try:
                    p.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    p.kill()
            shutil.rmtree(run_dir, ignore_errors=True)
            shutil.rmtree(prof, ignore_errors=True)

    def test_09_browser_costing_extra_material_and_pay_direct(self):
        """The costing form copies the sale lines and saves them (with a material under one) without duplicating on
        re-save; extra delivery is added after the sheet is locked, shows a notice and lowers GP by exactly its
        cost; each payment-request line is paid from its own Cash Book."""
        if not os.path.exists(CHROME):
            self.skipTest('Chrome not installed')
        run_dir, prof = tempfile.mkdtemp(prefix='shades_cost_'), tempfile.mkdtemp(prefix='shades_cost_prof_')
        port, cdp_port = 8029, 9259
        env = {k: v for k, v in os.environ.items() if 'PROXY' not in k.upper()}
        srv = subprocess.Popen([sys.executable, os.path.join(SERVER_DIR, 'server.py')],
                               env={**env, 'CRM_DB': os.path.join(run_dir, 'crm.sqlite'), 'CRM_PORT': str(port), 'CRM_SETUP_CODE': 'COSTE2E'},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        chrome = subprocess.Popen([CHROME, '--headless=new', '--disable-gpu', '--no-sandbox', f'--remote-debugging-port={cdp_port}',
                                   f'--user-data-dir={prof}', '--window-size=1366,900', '--no-first-run', '--no-default-browser-check', 'about:blank'],
                                  env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cdp = None
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            ws_url = None
            for _ in range(80):
                try:
                    op.open(f'http://127.0.0.1:{port}/health', timeout=1)
                    pg = next(t for t in json.loads(op.open(f'http://127.0.0.1:{cdp_port}/json/list', timeout=1).read().decode())
                              if t.get('type') == 'page')
                    ws_url = pg['webSocketDebuggerUrl']
                    break
                except Exception:
                    time.sleep(0.15)
            self.assertIsNotNone(ws_url)
            cdp = _CDP(ws_url)
            for m in ('Page.enable', 'Runtime.enable', 'Network.enable'):
                cdp.call(m)
            cdp.call('Network.setBlockedURLs', {'urls': ['*fonts.googleapis.com*', '*fonts.gstatic.com*']})
            base = f'http://127.0.0.1:{port}'
            live = "!!document.querySelector('#conn') && /^Live/.test(document.querySelector('#conn').textContent.trim())"
            cdp.call('Page.navigate', {'url': base + '/setup'})
            cdp.wait_for("!!document.querySelector('form[action=\"/setup\"]')")
            for k, v in (('code', 'COSTE2E'), ('name', 'Cost Admin'), ('username', 'costadmin'), ('password', 'password-123')):
                cdp.set_val(f'input[name={k}]', v)
            cdp.eval("document.querySelector('form[action=\"/setup\"]').submit()")
            cdp.wait_for(live, 15.0)
            docs = "(async () => Object.fromEntries((await (await fetch('/api/sync?since=0')).json()).docs.filter(d => d.d).map(d => [d.p, d.d])))()"
            coll = lambda name: {p: d for p, d in cdp.eval(docs).items() if p.startswith(name + '/')}
            cdp.eval("""(async () => {
                const w = (path, data) => fetch('/api/write', {method:'POST', headers:{'Content-Type':'application/json','X-CRM':'1'}, body: JSON.stringify({op:'set', path, data})});
                await w('cashbooks/CB1', {name:'Main Cashbox', type:'Cash', holder:'Amina', opening:1000});
                await w('cashbooks/CB2', {name:'Bank Muscat', type:'Bank', holder:'Tariq', opening:0});
                await w('jobs/7001', {job:'7001', cust:'Costing Client', sale:300, bookedAt:new Date().toISOString(), costingPending:true,
                    items:[{lid:'L1', product:'Pergola', category:'fab', itemName:'Aluminium pergola', variation:'4x3 m', qty:1, rate:300, amount:300}]});
            })()""")

            # Costing form mirrors the sale line.
            cdp.eval("location.hash='#job-7001'")
            cdp.wait_for("!!document.querySelector('[data-act=openCosting]')")
            cdp.click('.jobtabs [data-k=cost]')
            cdp.click('[data-act=openCosting]')
            cdp.wait_for("!!document.querySelector('#costform [data-cc=\"0\"]')")
            self.assertEqual(cdp.eval("[document.querySelector('[data-cccat=\"0\"]').value, document.querySelector('[data-cc=\"0\"][data-ccf=itemName]').value]"),
                             ['fab', 'Aluminium pergola'])
            cdp.set_val('[data-cc="0"][data-ccf=rate]', '50')
            cdp.click('[data-act=ccAddMat][data-i="0"]')
            cdp.set_val('[data-cc="1"][data-ccf=itemName]', 'Box section')
            cdp.set_val('[data-cc="1"][data-ccf=qty]', '2')
            cdp.set_val('[data-cc="1"][data-ccf=rate]', '10')
            cdp.click('#costform button:not([type=button])')
            cdp.wait_for("!document.querySelector('#costform')", 15.0)
            cdp.wait_for(f"(async () => Object.keys(await {docs}).filter(p => p.startsWith('costs/')).length === 2)()")
            lines = sorted(coll('costs').values(), key=lambda c: c['total'])
            self.assertEqual([(c['desc'], c['total'], c['saleLine'], c['vat']) for c in lines],
                             [('Box section', 21, 'L1', 1), ('Aluminium pergola · 4x3 m', 52.5, 'L1', 2.5)])  # 5% VAT added
            # Reopening shows what was saved; saving again adds nothing.
            cdp.wait_for("!!document.querySelector('[data-act=openCosting]') && document.querySelector('#main').innerText.includes('Box section')")
            cdp.click('[data-act=openCosting]')
            cdp.wait_for("document.querySelectorAll('#costform .prod-item').length === 2")
            self.assertEqual(cdp.eval("[...document.querySelectorAll('#costform [data-ccf=amount]')].map(i => +i.value)"), [50, 20])
            cdp.click('#costform button:not([type=button])')
            time.sleep(0.5)
            self.assertEqual(len(coll('costs')), 2)
            cdp.click('#costform [data-act=cancel]')
            cdp.click('[data-act=submitCost]')
            cdp.click('[data-act=submitCost]')
            cdp.wait_for("!!document.querySelector('[data-act=recost]')", 15.0)

            # Extra delivery on the locked sheet.
            cdp.click('[data-act=goExtra][data-job="7001"]')
            cdp.wait_for("document.querySelector('#exform [name=job]')?.value === '7001'")
            cdp.set_val('#exform [name=kind]', 'delivery')
            cdp.set_val('#exform [name=desc]', 'Delivery to Seeb')
            cdp.set_val('#exform [name=amount]', '15')
            cdp.click('#exform button')
            cdp.wait_for("document.querySelector('#main').innerText.includes('Delivery to Seeb')", 15.0)
            cdp.wait_for(f"(async () => Object.keys(await {docs}).filter(p => p.startsWith('extras/')).length === 1)()")
            extra = next(iter(coll('extras').values()))
            self.assertEqual((extra['job'], extra['kind']), ('7001', 'delivery'))
            self.assertTrue(extra['at'])
            cdp.eval("location.hash='#notices'")
            cdp.wait_for("document.querySelector('#main').innerText.includes('delivery added, Delivery to Seeb')")
            cdp.eval("location.hash='#job-7001'")
            cdp.wait_for("!!document.querySelector('.jobtabs [data-k=extra]')")
            cdp.click('.jobtabs [data-k=extra]')
            cdp.wait_for("document.querySelector('#main').innerText.includes('Extra Cost total')")
            # GP = sale 300 / 1.05 - (50 + 20 + 15) before VAT
            self.assertIn('200.714', cdp.eval("[...document.querySelectorAll('.kpi')].find(k => k.innerText.toLowerCase().includes('gross profit')).innerText"))

            # Payment request: pay two lines from two different Cash Books.
            cdp.click('[data-act=reqForJob]')
            cdp.wait_for("document.querySelectorAll('input[data-req]').length === 3")
            cdp.eval("document.querySelectorAll('input[data-req]').forEach(c => c.click())")
            cdp.click('[data-act=sendRequest]')
            cdp.wait_for("location.hash.startsWith('#pr-') && document.querySelectorAll('select[data-linecb]').length === 3", 15.0)
            for n, cb in ((3, 'CB1'), (2, 'CB2')):
                key = cdp.eval("document.querySelector('select[data-linecb]').dataset.linecb")
                cdp.set_val(f'select[data-linecb="{key}"]', cb)
                btn = f'[data-act=payLine][data-key="{key}"]'
                cdp.click(btn)
                cdp.wait_for(f"document.querySelector('{btn}').dataset.sure === '1'")
                cdp.click(btn)
                cdp.wait_for(f"document.querySelectorAll('select[data-linecb]').length === {n - 1}", 15.0)
            pays = coll('payments').values()
            self.assertEqual(sorted((p['cashbookName'], p['method'], p['paidByName']) for p in pays),
                             [('Bank Muscat', 'Bank transfer', 'Tariq'), ('Main Cashbox', 'Cash', 'Amina')])
            page = cdp.eval("document.querySelector('#main').innerText")
            self.assertIn('Main Cashbox', page)
            self.assertIn('Bank Muscat', page)
            self.assertFalse(cdp.page_errors, cdp.page_errors)
        finally:
            if cdp:
                cdp.close()
            chrome.terminate()
            srv.terminate()
            for p in (chrome, srv):
                try:
                    p.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    p.kill()
            shutil.rmtree(run_dir, ignore_errors=True)
            shutil.rmtree(prof, ignore_errors=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
