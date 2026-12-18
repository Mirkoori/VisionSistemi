import { $, esc, fmtSize, dayLong, dayShort, copyText, icons, API, eventUrl } from './util.js';

const app = document.getElementById('app');
const code = (new URLSearchParams(location.search).get('c') || '').toUpperCase();
const KEY = 'hub:' + code;
const KINDS = [['presentazioni', 'Presentazioni'], ['video', 'Video'], ['musiche', 'Musiche'], ['tappo', 'Slide tappo'], ['altro', 'Altro']];
let token = null, ev = null, kind = 'presentazioni', firstLoad = true;
const PINKEY = 'hubpin:' + code;
const getPin = () => { try { return sessionStorage.getItem(PINKEY) || ''; } catch { return ''; } };

try { token = localStorage.getItem(KEY); } catch {}
const hm = /(?:^|[#&])k=([^&]+)/.exec(location.hash);
if (hm) {
  token = decodeURIComponent(hm[1]);
  try { localStorage.setItem(KEY, token); } catch {}
  const gm = /(?:^|[#&])go=([a-z]+)/.exec(location.hash); // &go=materiali: si apre direttamente quella sezione
  history.replaceState(null, '', location.pathname + location.search + (gm ? '#' + gm[1] : '')); // la chiave non resta nell'indirizzo
}
const canEdit = () => ev && (ev.role === 'agenzia' || ev.role === 'tecnico');

async function api(sub, init = {}) {
  const extra = {}; const pin = getPin(); if (pin) extra['x-pin'] = pin;
  if (firstLoad && sub === '') { extra['x-open'] = '1'; }
  const r = await fetch(API + '/e/' + code + sub, { ...init, headers: { authorization: 'Bearer ' + token, ...extra, ...(init.headers || {}) } });
  if (r.status === 401) {
    const j = await r.clone().json().catch(() => ({}));
    if (j.needPin) throw Object.assign(new Error(j.error || 'Serve il PIN.'), { needPin: true });
    try { localStorage.removeItem(KEY); } catch {}
    throw Object.assign(new Error('Link non valido o scaduto.'), { auth: true });
  }
  if (r.status === 410) { const j = await r.clone().json().catch(() => ({})); throw Object.assign(new Error(j.error || 'Evento concluso.'), { gone: true }); }
  return r;
}
const putEvent = async (body) => {
  const r = await api('', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Errore');
  ev = { ...ev, ...j }; return ev;
};

function hero(color, section, title, sub, back) {
  return '<div class="hero" style="background:' + color + '"><div class="topbar">' +
    (back ? '<button class="icon-btn" type="button" data-go="" aria-label="Indietro">' + icons.back + '</button>' : (isStaff() ? '<a class="btn small" href="' + esc(new URL('index.html', location.href).href) + '#eventi">← Eventi</a>' : '<span class="tag">Hub Evento</span>')) +
    '<span class="tag">' + esc(section) + '</span></div>' +
    '<h1 class="big">' + esc(title) + '</h1>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';
}
const isStaff = () => { try { return !!sessionStorage.getItem('hub:admin'); } catch { return false; } }; // si è entrati dall'area riservata
const roleLabel = { agenzia: 'Agenzia', tecnico: 'Service', ospite: 'Sola lettura' };


/* contatti dell'evento (inseriti dall'area riservata): li vediamo solo noi */
const ROLE_SHORT = { agenzia: 'Agenzia', ospite: 'Relatore', tecnico: 'Service' };
async function loadStaffContacts() {
  const box = $('#staffC'); if (!box) return;
  try {
    const r = await fetch(API + '/events', { headers: { 'x-admin-pin': sessionStorage.getItem('hub:admin') || '' } });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Errore');
    const list = ((j.events || []).find((e) => e.code === code) || {}).contacts || [];
    if (!list.length) { box.innerHTML = '<h3>Contatti</h3><p class="empty">Nessun contatto. Aggiungili dalla home, in Eventi.</p>'; return; }
    const groups = new Map();
    for (const c of list) { const k = c.agency || 'Senza agenzia'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
    box.innerHTML = '<h3>Contatti</h3><p>Visibili solo a noi.</p>' + [...groups].map(([ag, cs]) => '<p style="margin:12px 0 2px;font-weight:800;font-size:12px;letter-spacing:.06em;text-transform:uppercase">' + esc(ag) + '</p>' +
      cs.map((c) => '<div class="row"><div class="t"><b>' + esc(c.name || c.email || c.phone) + '</b><small>' + esc(ROLE_SHORT[c.role] || '') + '</small>' +
        (c.phone ? '<small><a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a></small>' : '') +
        (c.email ? '<small><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></small>' : '') + '</div></div>').join('')).join('');
  } catch (x) { box.innerHTML = '<h3>Contatti</h3><p class="empty">Non riesco a caricarli: ' + esc(x.message) + '</p>'; }
}

/* ---------- schermata principale ---------- */
function home() {
  const info = [ev.venue, [ev.info.inizio && 'inizio ' + ev.info.inizio, ev.info.fine && 'fine ' + ev.info.fine].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
  const cards = [];
  cards.push(['c3', '03', 'Info', 'Location · Orari · Contatti', '#info']);
  if (canEdit()) cards.push(['c2', '02', 'Materiali', 'Presentazioni · Video · Musiche · Tappo' + (ev.files.length ? ' · ' + ev.files.length + ' file' : ''), '#materiali']);
  cards.push(['c1', '01', 'Programma', (ev.program.trim() || ev.programFile) ? 'Interventi e orari' : 'Da inserire', '#programma', dayShort(ev.date)]);
  if (canEdit() && ev.apps && ev.apps.length) cards.push(['c4', '04', 'Applicazioni', ev.apps.map((a) => a.name).join(' · '), '#applicazioni']);
  app.innerHTML = '<div class="hero"><div class="topbar">' + (isStaff() ? '<a class="btn small" href="' + esc(new URL('index.html', location.href).href) + '#eventi">← Eventi</a>' : '<span class="tag">Hub Evento</span>') + '<span class="tag">' + esc(code) + '</span></div>' +
    '<h1 class="big">' + esc(ev.name) + '</h1>' + (ev.date ? '<p class="sub">' + esc(dayLong(ev.date)) + '</p>' : '') + (info ? '<p class="sub" style="margin-top:6px;font-weight:700">' + esc(info) + '</p>' : '') +
    '<span class="role">' + roleLabel[ev.role] + '</span></div>' +
    '<nav class="stack" aria-label="Sezioni">' + cards.map((c, i) =>
      '<a class="wcard ' + c[0] + (i === cards.length - 1 ? ' last' : '') + '" href="' + c[4] + '"><div class="top"><span class="n">' + c[1] + '</span><h2>' + esc(c[2]) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(c[3]) + '</p>' +
      (c[5] ? '<div class="fig">' + esc(c[5]) + '</div>' : '') + '</a>').join('') + '</nav>';
}

/* ---------- programma ---------- */
function programFileCard() {
  const pf = ev.programFile;
  let h = '<div class="card"><h3>Programma in documento</h3>';
  if (pf) h += '<div class="row"><div class="t"><b>' + esc(pf.name) + '</b><small>' + esc(fmtSize(pf.size) + ' · ' + new Date(pf.at).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</small></div>' +
    '<button class="btn small primary" type="button" id="openPF">Apri</button></div>';
  else h += '<p class="empty">' + (canEdit() ? 'Carica il programma dell\'agenzia (PDF, foto o Word).' : 'Il programma non è ancora stato caricato.') + '</p>';
  if (canEdit()) h += '<label for="pfi">' + (pf ? 'Sostituisci con un altro file' : 'File del programma') + '</label><input type="file" id="pfi" accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,application/pdf,image/*">' +
    '<div class="btns"><button class="btn primary" type="button" id="pfUp">Carica</button>' + (pf ? '<button class="btn danger" type="button" id="pfRm">Rimuovi</button>' : '') + '</div><p class="msg" id="msgPF" role="status"></p>';
  return h + '</div>';
}
async function openProgramFile(btn) {
  const w = window.open('', '_blank'); // si apre subito, altrimenti il telefono blocca la scheda
  const old = btn.textContent; btn.disabled = true; btn.textContent = '…';
  try {
    const r = await api('/program-file'); if (!r.ok) throw new Error();
    if ((r.headers.get('content-type') || '').includes('application/json')) { const j = await r.json(); if (w) w.location = j.url; else location.href = j.url; }
    else { const u = URL.createObjectURL(await r.blob()); if (w) w.location = u; else location.href = u; }
  } catch { if (w) w.close(); btn.textContent = 'Errore'; setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 2000); return; }
  btn.textContent = old; btn.disabled = false;
}
function programma() {
  const lines = ev.program.split('\n').map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((l) => {
    const m = /^(\d{1,2}[:.]\d{2})\s+(.*)$/.exec(l);
    return m ? '<div class="prog"><span class="time">' + esc(m[1].replace('.', ':')) + '</span><span>' + esc(m[2]) + '</span></div>' : '<div class="prog" style="grid-template-columns:1fr"><b>' + esc(l) + '</b></div>';
  }).join('');
  let h = hero('var(--c1)', '01 · Programma', 'Programma', ev.name, true) + '<div class="list">';
  h += programFileCard();
  if (rows || (!ev.programFile && !canEdit())) h += '<div class="card">' + (rows || '<p class="empty">Il programma non è ancora stato inserito.</p>') + '</div>';
  if (canEdit()) h += '<div class="card"><h3>Programma scritto (facoltativo)</h3><label for="prg">Una riga per voce</label><textarea id="prg" placeholder="09:00 Apertura dei lavori&#10;09:30 Relazione di apertura">' + esc(ev.program) + '</textarea>' +
    '<p>Se vuoi, scrivi anche gli orari a mano: l\'orario all\'inizio della riga (per esempio 09:30). Le righe senza orario diventano titoli.</p><div class="btns"><button class="btn primary" type="button" id="saveP">Salva</button></div><p class="msg" id="msgP" role="status"></p></div>';
  app.innerHTML = h + '</div>';
  const o = $('#openPF'); if (o) o.addEventListener('click', () => openProgramFile(o));
  const up = $('#pfUp'); if (up) up.addEventListener('click', async () => {
    const f = $('#pfi').files[0], m = $('#msgPF');
    if (!f) { m.className = 'msg err'; m.textContent = 'Scegli un file.'; return; }
    up.disabled = true;
    try {
      await xhrUpload(f, '', (p) => { m.className = 'msg'; m.textContent = 'Carico ' + f.name + ' · ' + Math.round(p * 100) + '%'; }, 'programma');
      await reload(); programma(); const mm = $('#msgPF'); mm.className = 'msg ok'; mm.textContent = 'Programma caricato.';
    } catch (e) { up.disabled = false; m.className = 'msg err'; m.textContent = e.message; }
  });
  const rm = $('#pfRm'); if (rm) rm.addEventListener('click', async () => {
    if (!rm.dataset.arm) { rm.dataset.arm = '1'; rm.textContent = 'Confermi?'; setTimeout(() => { delete rm.dataset.arm; rm.textContent = 'Rimuovi'; }, 4000); return; }
    await api('/files/' + ev.programFile.id, { method: 'DELETE' }); await reload(); programma();
  });
  const b = $('#saveP'); if (b) b.addEventListener('click', () => saveWith(b, $('#msgP'), () => putEvent({ program: $('#prg').value }), programma));
}

/* ---------- materiali ---------- */
function groupHtml() {
  if (!ev.files.some((f) => f.kind !== 'programma')) return '<div class="card"><p class="empty">Nessun file caricato.</p></div>';
  return KINDS.map(([k, label]) => {
    const fs = ev.files.filter((f) => f.kind === k); if (!fs.length) return '';
    return '<p class="group">' + esc(label) + ' · ' + fs.length + '</p><div class="card">' + fs.map((f) =>
      '<div class="row"><div class="t"><b>' + esc(f.name) + '</b><small>' + esc([f.label, fmtSize(f.size), new Date(f.at).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')) + '</small></div>' +
      '<div style="display:flex;gap:6px"><button class="btn small" type="button" data-dl="' + f.id + '">Scarica</button><button class="btn small danger" type="button" data-rm="' + f.id + '">Elimina</button></div></div>').join('') + '</div>';
  }).join('');
}
// scarico e cartella SFTP: solo sul server nuovo (stesso indirizzo del sito), non sulla vecchia versione Supabase
const onNode = () => !API.startsWith('http');
function toolsCard() {
  if (!onNode() || (!ev.files.length && ev.role !== 'tecnico')) return '';
  let h = '<div class="card"><h3>Regia</h3>';
  if (ev.files.length) h += '<p>Scarica tutti i materiali dell\'evento in un unico file ZIP.</p><div class="btns"><button class="btn primary" type="button" id="zipAll">Scarica tutto (ZIP)</button></div><p class="msg" id="msgZ" role="status"></p>';
  if (ev.role === 'tecnico' && ev.sftp) {
    const l = ev.sftp.last;
    h += '<p><b>File grandi via SFTP:</b> collegati con WinSCP o FileZilla alla cartella <b>' + esc(ev.sftp.folder) + '</b> e trascina i file nella sottocartella giusta (Presentazioni, Video, Musiche, Tappo, Altro). ' +
      'Il server li aggiunge da solo in pochi secondi, quando sono arrivati per intero. Qui sotto trovi anche quelli caricati dalle agenzie, con il loro nome.</p>' +
      '<div class="btns"><button class="btn small" type="button" id="impNow">Controlla la cartella ora</button></div><p class="msg" id="msgI" role="status">' +
      (l ? esc(scanText(l)) : '') + '</p>';
  }
  return h + '</div>';
}
const scanText = (l) => [l.imported ? l.imported + ' importati' : '', l.waiting ? l.waiting + ' in arrivo (attendo che finiscano)' : '', ...(l.skipped || []).map((x) => x.name + ': ' + x.reason)].filter(Boolean).join(' · ') || 'Nessun file nuovo.';
async function downloadAll(btn) {
  const m = $('#msgZ'); btn.disabled = true;
  try {
    const r = await api('/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Non riuscito.');
    const a = document.createElement('a'); a.href = j.url; document.body.appendChild(a); a.click(); a.remove();
    m.className = 'msg ok'; m.textContent = 'Scarico avviato: il browser lo salva nella cartella Download.';
  } catch (e) { m.className = 'msg err'; m.textContent = e.message; }
  btn.disabled = false;
}
async function importNow(btn) {
  const m = $('#msgI'); btn.disabled = true; m.className = 'msg'; m.textContent = 'Controllo…';
  try {
    const r = await api('/import', { method: 'POST' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Non riuscito.');
    ev = { ...ev, ...j.event }; materiali(); const m2 = $('#msgI'); m2.className = 'msg ok'; m2.textContent = scanText(j);
  } catch (e) { m.className = 'msg err'; m.textContent = e.message; btn.disabled = false; }
}
function materiali() {
  if (!canEdit()) { location.hash = ''; return; }
  const pct = Math.min(100, Math.round((ev.usedBytes / ev.quotaBytes) * 100));
  app.innerHTML = hero('var(--c2)', '02 · Materiali', 'Materiali', ev.name, true) + '<div class="list">' +
    '<div class="card"><h3>Carica</h3><label>Tipo</label><div class="chips" role="group" aria-label="Tipo di materiale">' +
    KINDS.map(([k, l]) => '<button class="chip" type="button" data-kind="' + k + '" aria-pressed="' + (k === kind) + '">' + esc(l) + '</button>').join('') + '</div>' +
    '<label for="lbl">Relatore o sessione (facoltativo)</label><input type="text" id="lbl" maxlength="120" placeholder="Es. Dott. Rossi, sessione 2">' +
    '<label for="fl">File</label><input type="file" id="fl" multiple>' +
    '<div class="btns"><button class="btn primary" type="button" id="up">Carica</button></div><p class="msg" id="msgU" role="status"></p>' +
    '<div class="meter" aria-hidden="true"><i style="width:' + pct + '%"></i></div><p>' + fmtSize(ev.usedBytes) + ' usati su ' + fmtSize(ev.quotaBytes) + ' · massimo ' + fmtSize(ev.maxFileBytes) + ' per file</p></div>' +
    toolsCard() + groupHtml() + '</div>';
  const zb = $('#zipAll'); if (zb) zb.addEventListener('click', () => downloadAll(zb));
  const ib = $('#impNow'); if (ib) ib.addEventListener('click', () => importNow(ib));
  app.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { kind = b.dataset.kind; app.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }));
  $('#up').addEventListener('click', uploadFiles);
  app.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', () => download(b.dataset.dl, b)));
  app.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.arm) return remove(b.dataset.rm);
    b.dataset.arm = '1'; b.textContent = 'Conferma?';
    setTimeout(() => { delete b.dataset.arm; b.textContent = 'Elimina'; }, 4000);
  }));
}
function xhrUpload(file, label, onProgress, k = kind) {
  return new Promise(async (resolve, reject) => {
    try {
      // 1) chiedo dove mandare il file (qui si controllano link, PIN, tipo e dimensione)
      const r1 = await api('/upload-url', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: file.name, size: file.size, kind: k }) });
      const j1 = await r1.json().catch(() => ({}));
      if (!r1.ok) return reject(new Error(j1.error || 'Caricamento non riuscito.'));
      // 2) invio il file all'indirizzo ricevuto
      const x = new XMLHttpRequest(); x.open('PUT', new URL(j1.url, API.startsWith('http') ? API + '/' : location.href).href);
      x.setRequestHeader('content-type', file.type || 'application/octet-stream');
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onerror = () => reject(new Error('Connessione interrotta.'));
      x.onload = async () => {
        if (x.status < 200 || x.status >= 300) { let j = {}; try { j = JSON.parse(x.responseText); } catch {} return reject(new Error(j.error || j.message || 'Caricamento non riuscito.')); }
        // 3) confermo: l'elenco dei file lo aggiorna solo il servizio
        const r3 = await api('/upload-done', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: j1.id, name: file.name, kind: k, label }) });
        const j3 = await r3.json().catch(() => ({}));
        r3.ok ? resolve(j3.file) : reject(new Error(j3.error || 'Caricamento non riuscito.'));
      };
      x.send(file);
    } catch (e) { reject(e.needPin || e.auth || e.gone ? e : new Error('Connessione interrotta.')); }
  });
}
async function uploadFiles() {
  const input = $('#fl'), msg = $('#msgU'), btn = $('#up');
  const files = [...input.files]; if (!files.length) { msg.className = 'msg err'; msg.textContent = 'Scegli almeno un file.'; return; }
  btn.disabled = true; let done = 0, failed = [];
  for (const f of files) {
    try {
      await xhrUpload(f, $('#lbl').value, (p) => { msg.className = 'msg'; msg.textContent = 'Carico ' + f.name + ' · ' + Math.round(p * 100) + '%'; });
      done++;
    } catch (e) { failed.push(f.name + ': ' + e.message); }
  }
  await reload();
  materiali();
  const m = $('#msgU');
  if (failed.length) { m.className = 'msg err'; m.textContent = (done ? done + ' caricati. ' : '') + failed.join(' · '); }
  else { m.className = 'msg ok'; m.textContent = done === 1 ? 'File caricato.' : done + ' file caricati.'; }
}
async function download(id, btn) {
  btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
  try {
    if (onNode()) { // il browser scarica direttamente su disco: nessun limite di memoria, anche per file da GB
      const rt = await api('/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file: id }) });
      const jt = await rt.json().catch(() => ({})); if (!rt.ok) throw new Error();
      const a = document.createElement('a'); a.href = jt.url; document.body.appendChild(a); a.click(); a.remove();
      btn.textContent = old; btn.disabled = false; return;
    }
    const r = await api('/files/' + id); if (!r.ok) throw new Error();
    const f = ev.files.find((x) => x.id === id);
    if ((r.headers.get('content-type') || '').includes('application/json')) { // versione Supabase: indirizzo firmato e a scadenza
      const j = await r.json(); const a = document.createElement('a'); a.href = j.url; a.download = f ? f.name : 'file'; document.body.appendChild(a); a.click(); a.remove();
      btn.textContent = old; btn.disabled = false; return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = f ? f.name : 'file'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { btn.textContent = 'Errore'; setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 2000); return; }
  btn.textContent = old; btn.disabled = false;
}
async function remove(id) { await api('/files/' + id, { method: 'DELETE' }); await reload(); materiali(); }

/* ---------- timer ---------- */
function timer() {
  let h = hero('var(--ink)', '03 · Timer', 'Timer', ev.name, true).replace('class="hero" style="background:var(--ink)"', 'class="hero" style="background:var(--ink);color:var(--card)"').replace(/stroke:var\(--ink\)/g, 'stroke:var(--card)');
  h += '<div class="list"><div class="card"><h3>Timer dell\'evento</h3>' +
    (ev.timerUrl ? '<p>Apri il timer in una nuova scheda. Sul dispositivo del relatore usa lo schermo relatore, per il moderatore la sua pagina.</p><div class="btns"><a class="btn primary" href="' + esc(ev.timerUrl) + '" target="_blank" rel="noopener">Apri il timer</a></div>' : '<p>Il timer non è ancora collegato a questo evento.</p>') + '</div>';
  if (canEdit()) h += '<div class="card"><h3>Indirizzo del timer</h3><label for="tu">Link</label><input type="url" id="tu" placeholder="https://…" value="' + esc(ev.timerUrl) + '"><div class="btns"><button class="btn primary" type="button" id="saveT">Salva</button></div><p class="msg" id="msgT" role="status"></p></div>';
  app.innerHTML = h + '</div>';
  const b = $('#saveT'); if (b) b.addEventListener('click', () => saveWith(b, $('#msgT'), () => putEvent({ timerUrl: $('#tu').value }), timer));
}

/* ---------- info ---------- */
const INFO_FIELDS = [['indirizzo', 'Via e città', 'text'], ['mappa', 'Link mappa (opzionale)', 'url'], ['montaggio', 'Inizio montaggio', 'time'], ['inizio', 'Inizio evento', 'time'], ['fine', 'Fine evento', 'time'], ['referente', 'Referente', 'text'], ['telefono', 'Telefono', 'tel']];
function linkRow(label, note, tok) {
  const url = eventUrl(code) + '#k=' + tok;
  return '<label>' + esc(label) + '</label><div class="linkbox"><input type="text" readonly value="' + esc(url) + '" aria-label="' + esc(label) + '"><button class="btn small" type="button" data-copy="' + esc(url) + '">Copia</button></div><p style="margin-top:4px;font-size:12px">' + esc(note) + '</p>';
}
function info() {
  const i = ev.info;
  let h = hero('var(--c3)', '03 · Info', 'Info', ev.name, true) + '<div class="list">';
  if (canEdit()) {
    h += '<div class="card"><h3>Dettagli</h3><label for="n">Nome evento</label><input type="text" id="n" maxlength="120" value="' + esc(ev.name) + '">' +
      '<label for="d">Data</label><input type="date" id="d" value="' + esc(ev.date) + '"><label for="v">Location</label><input type="text" id="v" maxlength="160" value="' + esc(ev.venue) + '">' +
      INFO_FIELDS.map(([k, l, t]) => '<label for="i_' + k + '">' + l + '</label><input type="' + t + '" id="i_' + k + '" maxlength="160" value="' + esc(i[k]) + '">').join('') +
      '<label for="i_note">Note</label><textarea id="i_note" style="min-height:90px">' + esc(i.note) + '</textarea>' +
      '<div class="btns"><button class="btn primary" type="button" id="saveI">Salva</button></div><p class="msg" id="msgI" role="status"></p></div>';
    if (isStaff()) h += '<div class="card" id="staffC"><h3>Contatti</h3><p class="empty">Carico i contatti…</p></div>';
    h += '<div class="card"><h3>Condividi</h3><p>Chi ha un link può entrare. Per i relatori usa quello in sola lettura.</p>' +
      linkRow('Link per i relatori', 'Sola lettura: programma e informazioni.', ev.links.ospite) +
      linkRow('Link per l\'agenzia', 'Può caricare e modificare. Non girarlo ai relatori.', ev.links.agenzia) +
      (ev.links.tecnico ? linkRow('Link per il service', 'Solo per noi.', ev.links.tecnico) : '') + '</div>';
    h += '<div class="card"><h3>Sicurezza</h3><p>Agenzia e service entrano con il link e con un PIN. I relatori vedono solo programma e informazioni.</p>' +
      '<dl class="kv"><dt>Scadenza</dt><dd>I file vengono cancellati il ' + esc(dayLong(ev.expiresAt)) + ' e il link smette di funzionare.</dd></dl>' +
      (ev.role === 'tecnico' ? '<label for="exp">Sposta la scadenza</label><input type="date" id="exp" value="' + esc(ev.expiresAt) + '"><div class="btns"><button class="btn small" type="button" id="saveX">Salva scadenza</button></div><p class="msg" id="msgX" role="status"></p>' : '') +
      '<div class="btns"><button class="btn small danger" type="button" data-rot="ospite">Rigenera link relatori</button>' +
      (ev.role === 'tecnico' ? '<button class="btn small danger" type="button" data-rot="agenzia">Rigenera link e PIN agenzia</button>' : '') + '</div>' +
      '<p>Rigenerare un link annulla subito quello vecchio: usalo se è finito a chi non doveva averlo.</p><p class="msg" id="msgR" role="status"></p></div>';
    h += '<div class="card"><h3>Attività recenti</h3>' + (ev.log.length ? ev.log.map((l) => '<div class="row"><div class="t"><b>' + esc(l.action + (l.detail ? ': ' + l.detail : '')) + '</b><small>' + esc(roleLabel[l.role] + ' · ' + new Date(l.at).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</small></div></div>').join('') : '<p class="empty">Ancora nessuna attività.</p>') + '</div>';
  } else {
    const rows = [['Data', dayLong(ev.date)], ['Location', ev.venue], ['Indirizzo', i.indirizzo], ['Montaggio', i.montaggio], ['Inizio', i.inizio], ['Fine', i.fine], ['Referente', i.referente], ['Telefono', i.telefono], ['Note', i.note]].filter((r) => r[1]);
    h += '<div class="card">' + (rows.length ? '<dl class="kv">' + rows.map((r) => '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>').join('') + '</dl>' : '<p class="empty">Nessuna informazione inserita.</p>') + '</div>';
  }
  app.innerHTML = h + '</div>';
  if (canEdit() && isStaff()) loadStaffContacts();
  app.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await copyText(b.dataset.copy); b.textContent = ok ? 'Copiato' : 'Copia a mano'; setTimeout(() => { b.textContent = 'Copia'; }, 2000);
  }));
  app.querySelectorAll('[data-rot]').forEach((b) => b.addEventListener('click', async () => {
    if (!b.dataset.arm) { b.dataset.arm = '1'; const o = b.textContent; b.textContent = 'Confermi?'; setTimeout(() => { delete b.dataset.arm; b.textContent = o; }, 4000); return; }
    try {
      const r = await api('/rotate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: b.dataset.rot }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Errore');
      ev = { ...ev, ...j }; info();
      const m = $('#msgR'); m.className = 'msg ok'; m.textContent = j.newPin ? 'Link rigenerato. Nuovo PIN dell\'agenzia: ' + j.newPin : 'Link rigenerato. Copia quello nuovo qui sopra.';
    } catch (e) { const m = $('#msgR'); m.className = 'msg err'; m.textContent = e.message; }
  }));
  const sx = $('#saveX'); if (sx) sx.addEventListener('click', () => saveWith(sx, $('#msgX'), () => putEvent({ expiresAt: $('#exp').value }), info));
  const s = $('#saveI');
  if (s) s.addEventListener('click', () => saveWith(s, $('#msgI'), () => {
    const inf = {}; INFO_FIELDS.forEach(([k]) => { inf[k] = $('#i_' + k).value; }); inf.note = $('#i_note').value;
    return putEvent({ name: $('#n').value, date: $('#d').value, venue: $('#v').value, info: inf });
  }, info));
}

async function saveWith(btn, msg, fn, rerender) {
  btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Salvo…';
  try { await fn(); rerender(); const m = document.querySelector('.msg[role=status]'); if (m) { m.className = 'msg ok'; m.textContent = 'Salvato.'; } }
  catch (e) { msg.className = 'msg err'; msg.textContent = e.message || 'Errore'; btn.disabled = false; }
}

/* ---------- avvio e routing ---------- */
function applicazioni() {
  const list = (ev.apps || []);
  app.innerHTML = hero('var(--c4)', '04 · Applicazioni', 'Applicazioni', ev.name, true) + '<nav class="stack">' + (list.length ? list.map((a, i) =>
    '<a class="wcard ' + ['c2', 'c3', 'c1'][i % 3] + (i === list.length - 1 ? ' last' : '') + '" href="' + esc(a.url) + '"' + (a.launch ? ' data-launch="' + esc(a.id) + '"' : '') + ' target="_blank" rel="noopener"><div class="top"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><h2>' + esc(a.name) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(a.note) + '</p></a>').join('')
    : '<div class="list"><div class="card"><p class="empty">Nessuna applicazione attiva per questo evento.</p></div></div>') + '</nav>' + (list.some((a) => a.id === 'player') ? '<div class="card" style="margin-top:14px"><h3>Schermo remoto</h3><p>Hai un altro schermo (telefono, tablet, PC)? Scrivi qui il codice che compare nella regia del Player.</p><label for="rcode">Codice sessione</label><div class="linkbox"><input type="text" id="rcode" placeholder="es. ABCD2345" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase;letter-spacing:.12em"><button class="btn primary" id="rgo" type="button">Collegati</button></div><p class="msg" id="rmsg" role="status"></p></div>' : '');
  const go = document.getElementById('rgo');
  if (go) {
    const open = () => {
      const c = (document.getElementById('rcode').value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const m = document.getElementById('rmsg');
      if (!/^[A-HJ-NP-Z2-9]{8}$/.test(c)) { m.className = 'msg err'; m.textContent = 'Il codice è di 8 caratteri (lettere e numeri), come nella regia.'; return; }
      location.href = '/remoto/?session=' + c; // la pagina dello schermo remoto si collega da sola
    };
    go.addEventListener('click', open);
    document.getElementById('rcode').addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  }
}
const routes = { programma, materiali, info, applicazioni }; // il timer per ora è solo un tool nostro (area riservata)
function render() {
  if (!ev) return;
  document.title = ev.name + ' · Hub Evento';
  const r = location.hash.slice(1);
  if (routes[r]) { routes[r](); window.scrollTo(0, 0); } else home();
}
app.addEventListener('click', async (e) => {
  const l = e.target.closest('[data-launch]');
  if (l) { // app attivata per questo evento: si apre con l'accesso dell'evento (link + PIN), senza login staff
    e.preventDefault(); const w = window.open('', '_blank');
    try { const r = await api('/launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: l.dataset.launch }) }); const j = await r.json(); if (!r.ok || !j.href) throw new Error(j.error || 'Errore'); if (w) w.location = j.href; else location.href = j.href; }
    catch (x) { if (w) w.close(); alert(x.message || 'Non riesco ad aprire l\'app.'); }
    return;
  }
  const b = e.target.closest('[data-go]'); if (b) location.hash = b.dataset.go; });
window.addEventListener('hashchange', render);
async function reload() {
  const r = await api(''); const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Errore'); ev = j;
}
function locked(msg) {
  app.innerHTML = '<div class="lock"><h1>Hub Evento</h1><p>' + esc(msg) + '</p><p>Chiedi all\'agenzia o al service di mandarti di nuovo il link dell\'evento.</p></div>';
}
function askPin(msg) {
  app.innerHTML = '<div class="lock"><h1>Hub Evento</h1><p>' + esc(msg || 'Scrivi il PIN che ti hanno dato.') + '</p><form id="pf" autocomplete="off"><label for="pn" style="text-align:left">PIN</label><input type="password" id="pn" inputmode="numeric" autocomplete="off" required>' +
    '<div class="btns" style="justify-content:center"><button class="btn primary" type="submit">Entra</button></div></form></div>';
  $('#pf').addEventListener('submit', (e) => { e.preventDefault(); try { sessionStorage.setItem(PINKEY, $('#pn').value.trim()); } catch {} start(); });
  $('#pn').focus();
}
async function start() {
  if (!token) return locked('Per aprire questo evento serve il suo link personale.');
  try { await reload(); firstLoad = false; render(); }
  catch (e) {
    if (e.needPin) { try { sessionStorage.removeItem(PINKEY); } catch {} return askPin(e.message); }
    locked(e.gone ? e.message : e.auth ? 'Questo link non è valido o è scaduto.' : (e.message || 'Impossibile caricare l\'evento.'));
  }
}
start();
