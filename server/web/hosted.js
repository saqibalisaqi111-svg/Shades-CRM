/* Connects the Shades Oman CRM screens to this server via window.claude & window.crmFiles. */
(() => {
  const cache = new Map(), subs = [];
  let rev = 0, role, prevSeeCost = null, loaded = false, running = null, again = false, offline = false, me = null;
  const roleCanSeeCost = (r, s) => {
    if (!r) return false;
    if (r === 'admin') return true;
    const ro = s && s.roleOptions;
    if (ro && typeof ro === 'object' && Array.isArray(ro[r])) return ro[r].includes('seeCost');
    return r === 'sales' ? !!(s && s.salesSeesCost) : true;
  };

  async function api(url, body) {
    const res = await fetch(url, body ? {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-CRM': '1'}, body: JSON.stringify(body)} : {credentials: 'same-origin'});
    if (res.status === 401) { location.href = '/login'; await new Promise(() => {}); }
    const out = await res.json();
    if (!res.ok) { const e = new Error(out.message || 'Request failed'); e.code = out.code; throw e; }
    return out;
  }

  const clone = x => {
    if (x == null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(clone);
    const out = {};
    for (const k in x) if (Object.prototype.hasOwnProperty.call(x, k)) out[k] = clone(x[k]);
    return out;
  };
  const collOf = p => p.split('/')[0], idOf = p => p.split('/')[1];
  const docSnap = p => ({id: idOf(p), exists: cache.has(p), data: () => clone(cache.get(p)), metadata: {fromCache: false}});
  const collSnap = c => ({docs: [...cache.keys()].filter(p => collOf(p) === c).sort().map(docSnap), metadata: {fromCache: false}});
  const emit = s => s.cb(s.isDoc ? docSnap(s.path) : collSnap(s.path));

  async function pull() {
    let data = await api('/api/sync?since=' + rev);
    const se = data.docs.find(d => d.p === 'meta/settings');
    const nextSee = se ? roleCanSeeCost(data.role, se.d) : prevSeeCost;
    if (loaded && (data.rev < rev || data.role !== role || (data.role !== 'admin' && !!se && nextSee !== prevSeeCost))) {
      rev = 0; cache.clear(); data = await api('/api/sync?since=0'); loaded = false;
    }
    role = data.role;
    const fs = data.docs.find(d => d.p === 'meta/settings');
    if (fs) prevSeeCost = roleCanSeeCost(role, fs.d);
    else if (!loaded) prevSeeCost = roleCanSeeCost(role, cache.get('meta/settings'));
    const touched = new Set();
    for (const d of data.docs) {
      if (d.d === null) cache.delete(d.p); else cache.set(d.p, d.d);
      touched.add(d.p); touched.add(collOf(d.p));
    }
    rev = data.rev;
    const first = !loaded; loaded = true;
    for (const s of subs) if (first || touched.has(s.path)) emit(s);
  }
  function sync() {
    if (running) { again = true; return running; }
    running = (async () => { try { do { again = false; await pull(); } while (again); } finally { running = null; } })();
    return running;
  }
  async function loop() {
    try {
      await sync();
      if (offline) { offline = false; const c = document.getElementById('conn'); if (c) c.textContent = 'Live'; }
    } catch (e) {
      offline = true; const c = document.getElementById('conn'); if (c) c.textContent = 'Connection lost. Retrying…';
    }
    setTimeout(loop, document.hidden ? 30000 : 4000);
  }
  async function write(op, path, data) {
    await api('/api/write', {op, path, data});
    try { await sync(); } catch (e) {}
  }
  async function batch(writes) {
    await api('/api/batch', {writes});
    try { await sync(); } catch (e) {}
  }
  function subscribe(path, isDoc, cb, error) {
    const s = {path, isDoc, cb, error}; subs.push(s);
    if (loaded) setTimeout(() => emit(s), 0);
  }
  const doc = path => ({
    get: async () => { const r = await api('/api/doc?path=' + encodeURIComponent(path));
      return {id: idOf(path), exists: r.exists, data: () => r.exists ? clone(r.data) : undefined}; },
    set: data => write('set', path, data),
    update: data => write('update', path, data),
    delete: () => write('delete', path),
    acquire: ({holder, ttlMs}) => api('/api/acquire', {path, holder, ttlMs}),
    onSnapshot: (cb, error) => subscribe(path, true, cb, error),
  });
  const db = {doc, batch, collection: name => ({onSnapshot: (cb, error) => subscribe(name, false, cb, error)})};
  const user = {
    me: async () => me || (me = await api('/api/me')),
    can: async () => true,
    profiles: async ids => api('/api/profiles?ids=' + encodeURIComponent(ids.join(','))),
  };
  const downloads = {
    save: async ({filename, data}) => {
      const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = Object.assign(document.createElement('a'), {href: url, download: filename});
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    },
  };

  window.claude = {use: async name => ({db, user, downloads})[name] || null};
  window.crmFiles = {
    upload: ({job, kind, filename, mime, dataBase64}) => api('/api/upload', {job, kind, filename, mime, dataBase64}),
    url: (job, id) => '/api/file?job=' + encodeURIComponent(job) + '&id=' + encodeURIComponent(id),
  };

  async function links() {
    const who = await user.me();
    const html = (who.role === 'admin' ? '<a href="/users">Users</a>' : '') + '<a href="/account">Password</a><a href="/signout" id="signout">Sign out</a>';
    let box = document.getElementById('hosted-links');
    if (!box) {
      const header = document.querySelector('header');
      if (!header) return;
      box = document.createElement('div');
      box.id = 'hosted-links';
      box.style.cssText = 'display:flex;gap:10px;align-items:center;font-size:12px;order:2';
      const brand = header.querySelector('.brand'); if (brand) brand.after(box); else header.appendChild(box);
    }
    box.innerHTML = html;
    box.querySelector('#signout').addEventListener('click', async e => {
      e.preventDefault();
      const page = await (await fetch('/account', {credentials: 'same-origin'})).text();
      const csrf = (page.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
      await fetch('/logout', {method: 'POST', credentials: 'same-origin',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: 'csrf=' + csrf});
      location.href = '/login';
    });
  }

  document.addEventListener('DOMContentLoaded', () => { links(); loop(); });
})();
