/* Where rides live. On a phone: IndexedDB, with localStorage as the fallback.
   Inside Claude: the artifact's database, so the same log opens on any device. */
const Store = (() => {
  const COLL = ['rides', 'saved', 'marks', 'settings'], KEY = 'lwh:', data = { rides: {}, saved: {}, marks: {}, settings: {} };
  const live = {}; let db = null, idb = null, fn = () => {}, onerase = () => {}, mode = 'local';
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { v == null ? localStorage.removeItem(KEY + k) : localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { return false; } }
  };
  const chain = {};                                // one write at a time per document
  const one = (path, f) => (chain[path] = (chain[path] || Promise.resolve()).catch(() => {}).then(f));
  const openIDB = () => new Promise(ok => { try { const t = setTimeout(() => ok(null), 4000), q = indexedDB.open('long-way-home', 1); q.onupgradeneeded = () => q.result.createObjectStore('docs'); q.onsuccess = () => { clearTimeout(t); q.result.onversionchange = () => q.result.close(); ok(q.result); }; q.onerror = () => { clearTimeout(t); ok(null); }; } catch { ok(null); } });
  const raw = (m, f) => new Promise((ok, no) => { const t = idb.transaction('docs', m), r = f(t.objectStore('docs')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error('storage')); });
  const tx = async (m, f) => { try { return await raw(m, f); } catch (e) { if (e && e.name === 'QuotaExceededError') throw e; idb = await openIDB(); if (!idb) throw e; return raw(m, f); } };   // iOS can drop the connection in the background
  const full = e => e && e.name !== 'QuotaExceededError' ? new Error("That didn't save. Close the app, open it again and retry.") : new Error("This phone couldn't save that, probably because it's out of space. Free some up and try again. Your ride is still on screen.");

  async function loadLocal() {
    idb = await openIDB();
    if (!idb) { COLL.forEach(c => data[c] = ls.get(c, {})); return; }
    try {
      const [keys, vals] = await Promise.all([tx('readonly', s => s.getAllKeys()), tx('readonly', s => s.getAll())]);
      COLL.forEach(c => data[c] = {}); keys.forEach((k, i) => { const c = k.slice(0, k.indexOf('/')); if (data[c]) data[c][vals[i].id] = vals[i]; });
    } catch (e) { console.error(e); idb = null; mode = 'broken'; COLL.forEach(c => data[c] = ls.get(c, {})); return; }
    for (const c of COLL) { const old = ls.get(c, null); if (!old) continue; let ok = true; for (const d of Object.values(old)) if (!data[c][d.id]) { data[c][d.id] = d; try { await tx('readwrite', s => s.put(d, c + '/' + d.id)); } catch { ok = false; } } if (ok) ls.set(c, null); }
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
  }
  async function start(onchange) {
    fn = onchange;
    if (self.claude && claude.use) { try { db = await Promise.race([claude.use('db'), new Promise(r => setTimeout(() => r(null), 12000))]); } catch { db = null; } }
    if (!db) { await loadLocal(); return mode; }
    mode = 'cloud';
    await Promise.all(COLL.map(c => new Promise(done => {
      const t = setTimeout(done, 10000);
      db.collection(c).onSnapshot(s => { const o = {}; s.docs.forEach(d => o[d.id] = { ...d.data(), id: d.id }); data[c] = o; if (!s.metadata.fromCache) { clearTimeout(t); live[c] = true; done(); } fn(c); }, () => { clearTimeout(t); mode = 'lost'; done(); fn(c); });
    })));
    return mode;
  }
  const back = (c, id, was) => { const o = { ...data[c] }; if (was) o[id] = was; else delete o[id]; data[c] = o; fn(c); };
  /* resolves only once the write has landed; on failure the change is undone and the error is thrown */
  async function put(c, doc) {
    if (db && !live[c]) throw new Error('Still connecting to your saved rides. Try again in a moment.');
    const d = JSON.parse(JSON.stringify(doc)), was = data[c][d.id]; data[c] = { ...data[c], [d.id]: d }; fn(c);
    try {
      if (db) { const { id, ...body } = d; await one(c + '/' + id, () => db.doc(c + '/' + id).set(body)); }
      else if (idb) await tx('readwrite', s => s.put(d, c + '/' + d.id));
      else if (!ls.set(c, data[c])) throw new DOMException('', 'QuotaExceededError');
    } catch (e) { back(c, d.id, was); throw db ? new Error("Couldn't save. Check your connection, or whether you have edit access to this page.") : full(e); }
  }
  async function del(c, id) {
    const was = data[c][id]; if (!was) return; const o = { ...data[c] }; delete o[id]; data[c] = o; fn(c);
    try { if (db) await one(c + '/' + id, () => db.doc(c + '/' + id).delete()); else if (idb) await tx('readwrite', s => s.delete(c + '/' + id)); else ls.set(c, o); } catch (e) { back(c, id, was); throw new Error("Couldn't delete that. Try again in a moment."); }
    onerase(c + '/' + id);
  }
  /* a deleted ride is only marked `gone`, in one write, so there is never a moment when it's nowhere. After KEEP it goes for real. */
  const KEEP = 30 * 864e5;
  const bin = (c, doc) => put(c, { ...doc, gone: Date.now() }).catch(() => { throw new Error("Couldn't delete that. Try again in a moment."); });
  const restore = (c, id) => { const { gone, ...d } = data[c][id]; return put(c, d); };
  const binned = c => Object.values(data[c]).filter(d => d.gone).sort((a, b) => b.gone - a.gone);
  const purge = async c => { for (const d of binned(c)) if (Date.now() - d.gone > KEEP) await del(c, d.id).catch(() => {}); };
  return { start, put, del, bin, restore, binned, purge, ls, raw: c => Object.values(data[c]), has: (c, id) => id in data[c], set onerase(f) { onerase = f; }, get mode() { return mode; }, list: c => Object.values(data[c]).filter(d => !d.gone), get: (c, id) => { const d = data[c][id]; return d && !d.gone ? d : undefined; }, id: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
})();
