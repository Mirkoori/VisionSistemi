/* Centro slide: due ruoli sullo stesso evento, collegati solo tramite il server.
   - slave: il PC da cui si caricano le slide (anche più PC insieme)
   - master: il PC in onda; scarica i file nella sua cartella e li tiene lì.
   Niente rete locale e niente cartelle condivise: tutto passa dal server. Solo per noi (PIN di amministrazione). */
import { esc, fmtSize, API } from './util.js?v=mxqau6tj';

export function createSlide({ app, hero, getAdmin, getEvents, onLocked }) {
  let timer = null;
  const stop = () => { if (timer) { timer(); timer = null; } document.title = baseTitle; };
  const baseTitle = document.title;
  const back = (color, section, title, sub, to) => hero(color, section, title, sub, true).replace('data-go=""', 'data-go="' + to + '"');
  const supportsFolder = typeof window.showDirectoryPicker === 'function';
  /* Ticker in un Web Worker: nelle schede in background i timer normali vengono rallentati dal browser. */
  const ticker = (fn, ms) => {
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),' + ms + ')'], { type: 'text/javascript' }));
      const w = new Worker(url); w.onmessage = fn;
      return () => { w.terminate(); URL.revokeObjectURL(url); };
    } catch { const i = setInterval(fn, ms); return () => clearInterval(i); }
  };
  /* Ricordo la cartella scelta (IndexedDB) per non doverla riselezionare ogni volta. */
  const idb = () => new Promise((ok, ko) => { const r = indexedDB.open('hub-slide', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const saved = {
    async get() { try { const d = await idb(); return await new Promise((ok) => { const q = d.transaction('h').objectStore('h').get('dir'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch { return null; } },
    async set(h) { try { const d = await idb(); d.transaction('h', 'readwrite').objectStore('h').put(h, 'dir'); } catch { /* ignora */ } },
  };

  async function sl(code, method = 'GET', sub = '', body) {
    const r = await fetch(API + '/events/' + code + '/slides' + sub, {
      method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error); throw Object.assign(new Error('PIN non corretto.'), { locked: true }); }
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  }
  const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
  const evOf = (code) => getEvents().find((e) => e.code === code);

  /* ---- 1) scelta dell'evento ---- */
  function choose() {
    stop();
    const list = getEvents().filter((e) => !e.purged);
    app.innerHTML = hero('var(--c3)', '04 · Centro slide', 'Centro slide', 'Scegli l\'evento', true) + '<div class="list">' +
      (list.length ? list.map((e) => '<a class="card" href="#slide/' + esc(e.code) + '" style="display:block;text-decoration:none;color:inherit"><b style="font-size:22px;line-height:1.15;display:block">' + esc(e.name) + '</b>' +
        '<small style="display:block;margin-top:4px;color:var(--muted);font-weight:600">' + esc([e.date, e.venue].filter(Boolean).join(' · ') || 'Senza data') + '</small></a>').join('')
        : '<div class="card"><p class="empty">Crea prima un evento: il centro slide lavora dentro un evento.</p></div>') + '</div>';
  }

  /* ---- 2) master o slave ---- */
  function role(code) {
    stop();
    const e = evOf(code); if (!e) { location.hash = '#slide'; return; }
    const big = (href, t, n) => '<a class="card" href="' + href + '" style="display:block;text-decoration:none;color:inherit"><b style="font-size:26px;line-height:1.1;display:block">' + t + '</b>' +
      '<small style="display:block;margin-top:6px;color:var(--muted);font-weight:600;line-height:1.4">' + n + '</small></a>';
    app.innerHTML = back('var(--c3)', 'Centro slide', e.name, 'Questo PC è…', 'slide') + '<div class="list">' +
      big('#slide/' + esc(code) + '/master', 'Master', 'Il PC in onda: riceve le slide dei relatori e le tiene nella sua cartella.') +
      big('#slide/' + esc(code) + '/slave', 'Slave', 'Il PC da cui si caricano le slide: i file arrivano da soli sul master.') +
      '<p class="msg" style="font-weight:500;color:var(--muted)">Apri l\'hub su due computer: uno master, l\'altro slave. Gli slave possono essere più di uno.</p></div>';
  }

  /* ---- slave: invia file ---- */
  function putFile(code, file, folder, from, onProgress) {
    return new Promise(async (resolve, reject) => {
      try {
        // copio il file in memoria: i file scelti da Drive su Android spesso non si possono inviare direttamente
        let data = file; if (file.size <= 300 * 1048576) try { data = new Blob([await file.arrayBuffer()], { type: file.type || 'application/octet-stream' }); } catch { return reject(new Error('Il telefono non riesce a leggere "' + file.name + '". Scaricalo prima sul telefono (Drive > Scarica) e riprova.')); }
        const j1 = await sl(code, 'POST', '/upload-url', { name: file.name, size: file.size });
        const url = new URL(j1.url, API.startsWith('http') ? API + '/' : location.href).href;
        const x = new XMLHttpRequest();
        x.open('PUT', url);
        let payload = data;
        if (url.includes('/storage/v1/')) { // Supabase: stesso formato del client ufficiale (multipart)
          payload = new FormData(); payload.append('cacheControl', '3600'); payload.append('', data, file.name);
        } else x.setRequestHeader('content-type', data.type);
        x.upload.onprogress = (ev) => { if (ev.lengthComputable) onProgress(ev.loaded / ev.total); };
        x.onerror = () => reject(new Error('Connessione interrotta (rete o file non leggibile). Riprova; se si ripete, prova con un file salvato sul telefono.'));
        x.onload = async () => {
          if (x.status < 200 || x.status >= 300) { let j = {}; try { j = JSON.parse(x.responseText); } catch {} return reject(new Error(j.error || j.message || 'Caricamento non riuscito.')); }
          try { await sl(code, 'POST', '/done', { id: j1.id, name: file.name, folder, from }); resolve(); } catch (e) { reject(e); }
        };
        x.send(payload);
      } catch (e) { reject(e); }
    });
  }

  function slave(code) {
    stop();
    const e = evOf(code); if (!e) { location.hash = '#slide'; return; }
    let pc = 'PC 1'; try { pc = localStorage.getItem('hub:pcname') || pc; } catch {}
    app.innerHTML = back('var(--c2)', 'Slave', 'Slave', e.name, 'slide/' + code) + '<div class="list">' +
      '<div class="card"><label for="pc">Nome di questo PC</label><input type="text" id="pc" maxlength="40" value="' + esc(pc) + '">' +
      '<label for="fo">Cartella sul master (facoltativo)</label><input type="text" id="fo" maxlength="60" placeholder="Es. Sessione 1">' +
      '<label for="ff">File</label><input type="file" id="ff" multiple>' +
      '<div class="btns"><button class="btn primary" id="go" type="button">Invia al master</button></div><div id="pg"></div><p class="msg" id="sm" role="status"></p></div>' +
      '<div class="card"><h3 style="margin-top:0">Inviati</h3><div id="sl"><p class="empty">Carico…</p></div></div></div>';
    const showList = async () => {
      try {
        const { slides } = await sl(code);
        $('#sl').innerHTML = slides.length ? [...slides].reverse().map((s) => '<div class="row"><div class="t"><b>' + esc(s.name) + '</b><small style="display:block">' + esc([s.folder, s.from, fmtSize(s.size), hhmm(s.at)].filter(Boolean).join(' · ')) + '</small></div>' +
          (s.deliveredAt ? '<span class="tag" style="color:var(--ok)">Sul master ' + hhmm(s.deliveredAt) + '</span>' : '<span class="tag" style="color:var(--muted)">In attesa del master</span>') + '</div>').join('') : '<p class="empty">Nessun file inviato.</p>';
      } catch (x) { if (!x.locked && $('#sl')) $('#sl').innerHTML = '<p class="empty">' + esc(x.message) + '</p>'; }
    };
    const $ = (s) => app.querySelector(s);
    $('#go').addEventListener('click', async () => {
      const files = [...$('#ff').files]; const m = $('#sm');
      if (!files.length) { m.className = 'msg err'; m.textContent = 'Scegli almeno un file.'; return; }
      const name = $('#pc').value.trim() || 'PC'; try { localStorage.setItem('hub:pcname', name); } catch {}
      $('#go').disabled = true; m.className = 'msg'; let ok = 0;
      for (const [i, f] of files.entries()) {
        $('#pg').innerHTML = '<p class="msg" style="margin:10px 0 4px">' + esc(f.name) + ' (' + (i + 1) + '/' + files.length + ')</p><div class="meter"><i id="bar" style="width:0%"></i></div>';
        try { await putFile(code, f, $('#fo').value, name, (p) => { const b = $('#bar'); if (b) b.style.width = Math.round(p * 100) + '%'; }); ok++; }
        catch (x) { m.className = 'msg err'; m.textContent = f.name + ': ' + x.message; if (x.locked) return; break; }
      }
      $('#pg').innerHTML = ''; $('#go').disabled = false;
      if (ok === files.length) { m.className = 'msg ok'; m.textContent = ok === 1 ? 'File inviato.' : ok + ' file inviati.'; $('#ff').value = ''; }
      showList();
    });
    showList(); timer = ticker(showList, 4000);
  }

  /* ---- master: scarica nella cartella scelta ---- */
  function master(code) {
    stop();
    const e = evOf(code); if (!e) { location.hash = '#slide'; return; }
    let dir = null, dirName = '', prev = null, slides = []; const state = new Map(); const busy = new Set();
    app.innerHTML = back('var(--c1)', 'Master', 'Master', e.name, 'slide/' + code) + '<div class="list">' +
      '<div class="card" id="mc"></div><div class="card"><h3 style="margin-top:0">Slide ricevute</h3><div id="sl"><p class="empty">Carico…</p></div></div></div>';
    const $ = (s) => app.querySelector(s);
    const use = (h) => { dir = h; dirName = h.name; prev = null; saved.set(h); head(); sync(); };
    const head = () => {
      $('#mc').innerHTML = !supportsFolder
        ? '<p class="msg err" style="margin:0">Questo browser non può scrivere in una cartella. Per il salvataggio automatico usa Chrome o Edge su computer. Intanto puoi scaricare i file a mano dall\'elenco.</p>'
        : dir
          ? '<p class="msg" style="margin:0;color:var(--ok)">In ascolto. Le slide arrivano nella cartella:</p><p style="font-size:22px;font-weight:800;margin:6px 0">' + esc(dirName) + '</p>' +
            '<p class="msg" style="font-weight:500;color:var(--muted)">Puoi dimenticarti di questa pagina: lasciala aperta (anche ridotta a icona o in un\'altra scheda) e tieni il PC acceso. Per aprire le slide ai relatori vai in questa cartella da Esplora file / Finder: è sul Desktop o dove l\'hai scelta.</p><div class="btns"><button class="btn small" id="pick" type="button">Cambia cartella</button></div>'
          : prev
            ? '<p class="msg" style="margin:0">Ultima cartella usata: <b>' + esc(prev.name) + '</b></p><div class="btns"><button class="btn primary" id="reuse" type="button">Usa ' + esc(prev.name) + '</button><button class="btn small" id="pick" type="button">Scegli un\'altra</button></div>'
            : '<p class="msg" style="margin:0">Scegli la cartella dove salvare le slide (consiglio: creane una sul Desktop, es. "Slide evento"). Il browser ti chiederà il permesso una volta.</p><div class="btns"><button class="btn primary" id="pick" type="button">Scegli cartella</button></div>';
      const p = $('#pick'); if (p) p.addEventListener('click', async () => {
        try { use(await window.showDirectoryPicker({ id: 'hub-slide', mode: 'readwrite', startIn: 'desktop' })); } catch { /* annullato */ }
      });
      const r = $('#reuse'); if (r) r.addEventListener('click', async () => {
        try { if ((await prev.requestPermission({ mode: 'readwrite' })) === 'granted') use(prev); } catch { /* negato */ }
      });
    };
    const free = async (parent, name) => { // se esiste già, aggiunge (2), (3)…
      const dot = name.lastIndexOf('.'); const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
      for (let n = 1; n < 100; n++) {
        const cand = n === 1 ? name : base + ' (' + n + ')' + ext;
        try { await parent.getFileHandle(cand); } catch { return cand; }
      }
      return Date.now() + '-' + name;
    };
    const fetchBody = async (s) => {
      const r = await fetch(API + '/events/' + code + '/slides/' + s.id, { headers: { 'x-admin-pin': getAdmin() } });
      if (r.status === 401) { onLocked('PIN non corretto.'); throw Object.assign(new Error('PIN'), { locked: true }); }
      if (!r.ok) throw new Error('File non trovato.');
      if ((r.headers.get('content-type') || '').includes('json')) { const j = await r.json(); const r2 = await fetch(j.url); if (!r2.ok) throw new Error('Scaricamento non riuscito.'); return r2; }
      return r;
    };
    const saveToFolder = async (s) => {
      state.set(s.id, { t: 'busy' }); paint(); busy.add(s.id);
      try {
        const resp = await fetchBody(s);
        let parent = dir; if (s.folder) parent = await dir.getDirectoryHandle(s.folder, { create: true });
        const fname = await free(parent, s.name);
        const fh = await parent.getFileHandle(fname, { create: true }); const w = await fh.createWritable();
        await resp.body.pipeTo(w);
        await sl(code, 'POST', '/' + s.id + '/delivered');
        state.set(s.id, { t: 'ok', where: (s.folder ? s.folder + '/' : '') + fname });
      } catch (x) { if (x.locked) return; state.set(s.id, { t: 'err', msg: x.message }); }
      finally { busy.delete(s.id); paint(); }
    };
    const manual = async (s) => { // senza cartella: scarico dal browser
      try {
        const resp = await fetchBody(s); const u = URL.createObjectURL(await resp.blob());
        const a = document.createElement('a'); a.href = u; a.download = s.name; document.body.appendChild(a); a.click(); a.remove();
        await sl(code, 'POST', '/' + s.id + '/delivered'); state.set(s.id, { t: 'ok', where: 'Scaricato dal browser' });
      } catch (x) { if (!x.locked) state.set(s.id, { t: 'err', msg: x.message }); }
      paint();
    };
    function paint() {
      const box = $('#sl'); if (!box) return;
      box.innerHTML = slides.length ? [...slides].reverse().map((s) => {
        const st = state.get(s.id) || {};
        const done = st.t === 'ok' || s.deliveredAt;
        const right = st.t === 'busy' ? '<span class="tag">Scarico…</span>' : st.t === 'err' ? '<span class="tag" style="color:var(--bad)">Errore</span>'
          : done ? '<span class="tag" style="color:var(--ok)">Salvato</span>' : '<span class="tag" style="color:var(--muted)">Da scaricare</span>';
        const note = st.t === 'err' ? st.msg : st.t === 'ok' ? st.where : '';
        return '<div class="row"><div class="t"><b>' + esc(s.name) + '</b><small style="display:block">' + esc([s.folder, s.from, fmtSize(s.size), hhmm(s.at)].filter(Boolean).join(' · ')) + '</small>' +
          (note ? '<small style="display:block;' + (st.t === 'err' ? 'color:var(--bad)' : '') + '">' + esc(note) + '</small>' : '') + '</div>' +
          '<div style="display:grid;gap:6px;justify-items:end">' + right + '<button class="btn small" data-dl="' + s.id + '" type="button">' + (done ? 'Riscarica' : 'Scarica') + '</button></div></div>';
      }).join('') : '<p class="empty">Nessuna slide ancora. Appena uno slave le invia compaiono qui.</p>';
      box.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', () => { const s = slides.find((x) => x.id === b.dataset.dl); if (s && !busy.has(s.id)) (dir ? saveToFolder(s) : manual(s)); }));
    }
    async function sync() {
      try {
        slides = (await sl(code)).slides; paint();
        const todo = slides.filter((x) => !x.deliveredAt && (state.get(x.id) || {}).t !== 'ok').length;
        document.title = (todo ? '(' + todo + ') Scarico… ' : '✓ Master · ') + e.name;
        if (dir) for (const s of slides) if (!s.deliveredAt && !busy.has(s.id) && !(state.get(s.id) || {}).t) await saveToFolder(s);
      } catch (x) { if (!x.locked && $('#sl')) $('#sl').innerHTML = '<p class="empty">' + esc(x.message) + '</p>'; }
    }
    head(); sync(); timer = ticker(sync, 3000);
    saved.get().then((h) => { if (h && !dir) { prev = h; head(); } });
  }

  return { choose, role, slave, master, stop };
}
