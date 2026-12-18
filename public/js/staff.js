import { createSlide } from './slide.js';
import { createCalendario } from './calendario.js';
import { createImpostazioni } from './impostazioni.js';
import { createTecnici } from './tecnici.js';
import { authState, authCall, loginScreen } from './accesso.js';
import { $, esc, dayShort, dayLong, copyText, icons, API, eventUrl } from './util.js';

/* Area riservata a noi: home a wallet con Eventi, Tools e altro. Si entra con il PIN di amministrazione. */
const app = document.getElementById('app');
const AKEY = 'hub:admin';
const getAdmin = () => { try { return sessionStorage.getItem(AKEY) || ''; } catch { return ''; } };
const setAdmin = (v) => { try { v ? sessionStorage.setItem(AKEY, v) : sessionStorage.removeItem(AKEY); } catch {} };
let events = [];
let accountMode = false; // true quando il server ha gli account staff (VPS): si entra con nome utente, password e codice

// Strumenti nostri: aggiungere qui una riga per ogni nuovo tool.
const TOOLS = [
  { name: 'Palco Timer', access: 'servizio', note: 'Timer per sala, relatore e moderatore', url: 'timer/' },
  { name: 'PPT Cavalieri', access: 'staff', note: 'Cavalieri elettronici: una slide per relatore dal programma', url: 'cavalieri/' },
  { name: 'Player Evento', access: 'servizio', note: 'Regia: materiali, tappi e output su schermi remoti', url: 'https://mirkoori.github.io/playerevento/regia1.html' },
  { id: 'ppt-playlist', name: 'PPT Playlist', access: 'staff', note: 'Windows: apre le presentazioni in sequenza', files: [{ name: 'AVVIA.bat', href: 'tools/ppt-playlist/AVVIA.bat' }, { name: 'PPT-Playlist.ps1', href: 'tools/ppt-playlist/PPT-Playlist.ps1' }],
    help: [
      'Serve Windows con PowerPoint installato.',
      'Scarica i due file qui sotto (AVVIA.bat e PPT-Playlist.ps1) e mettili nella stessa cartella dei file .pptx dell\'evento.',
      'Numera i file nell\'ordine di presentazione: 1 Apertura, 2 Relatore, 10 Chiusura.',
      'Doppio clic su AVVIA.bat: si apre la lista. Prossima (Ctrl+F9) apre la presentazione successiva a schermo intero.',
      'Chiudi corrente (Ctrl+F10). Ctrl+F11 riporta in primo piano la finestra del programma.',
      'Doppio clic su un file della lista: lo apre subito (se il relatore sbaglia ordine).',
      'Attenzione: ogni apertura chiude tutte le finestre di PowerPoint. Non tenere altri file aperti.',
    ] },
  { name: 'Montaggio', access: 'servizio', note: 'Unisci, taglia e sostituisci l\'audio dei video senza esportare', url: 'tools/montaggio/' },
  { name: 'Test Sync Video', access: 'staff', note: 'Prova la sincronia di due video (es. BrightSign): velocità, deriva e loop', url: 'tools/test-sync-video/' },
  { name: 'Rider Evento', access: 'public', note: 'Scheda tecnica e rider per l\'agenzia', url: 'rider/' },
];

const ACCESS_LABEL = { public: 'Gratis · pubblica', servizio: 'A richiesta', staff: 'Solo staff' };
let appsList = TOOLS; // sul server nuovo l'elenco arriva dal catalogo del server (stessa cosa, ma unica)
async function loadApps() {
  if (API.startsWith('http')) return; // servizio vecchio: resta l'elenco qui sopra
  try { const r = await fetch(API + '/apps', { headers: { 'x-admin-pin': getAdmin() || '1' }, cache: 'no-store' }); const j = await r.json(); if (r.ok && j.staff && j.apps.length) appsList = j.apps; } catch { /* resta l'elenco qui sopra */ }
}

async function adminApi(method, body, sub = '') {
  const r = await fetch(API + '/events' + sub, { method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { if (j.needLogin) accountMode = true; setAdmin(''); throw Object.assign(new Error(j.error || 'PIN non corretto.'), { locked: true }); }
  if (!r.ok) throw new Error(j.error || 'Errore.');
  return j;
}

// nome del service in alto, porta al sito di Vision Sistemi
const vlogo = () => '<a class="tag" href="https://www.visionsistemi.com" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;font-size:15px;letter-spacing:.1em">Vision Sistemi</a>';
const logoFallback = () => {};
function lock(msg) {
  if (accountMode) {
    setAdmin('');
    return loginScreen({ app, vlogo, msg, onDone: async () => { setAdmin('1'); await loadApps(); try { events = (await adminApi('GET')).events; location.hash = ''; route(); } catch (x) { lock(x.message); } } });
  }
  app.innerHTML = '<div class="hero plain">' + vlogo() + '<h1 class="big">Hub<br>Vision</h1>' +
    '<p class="sub">Area riservata</p></div><div class="list"><form class="card" id="lf" autocomplete="off"><label for="ap">PIN di amministrazione</label>' +
    '<input type="password" id="ap" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required><div class="btns"><button class="btn primary" type="submit">Entra</button></div>' +
    '<p class="msg' + (msg ? ' err' : '') + '" id="lm" role="status">' + esc(msg || '') + '</p></form>' +
    '<div class="card"><h3>Hai un link?</h3><p>Apri il link che ti ha mandato l\'agenzia o il service: è l\'accesso al tuo evento.</p></div></div>';
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault(); setAdmin($('#ap').value);
    try { events = (await adminApi('GET')).events; route(); } catch (x) { lock(x.message); }
  });
}

const hero = (color, section, title, sub, back) => '<div class="hero" style="background:' + color + '"><div class="topbar">' +
  (back ? '<button class="icon-btn" type="button" data-go="" aria-label="Indietro">' + icons.back + '</button>' : '<span class="tag">Hub Vision</span>') +
  '<span class="tag">' + esc(section) + '</span></div><h1 class="big">' + esc(title) + '</h1>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';

function home() {
  app.innerHTML = '<div class="hero plain"><div class="topbar">' + vlogo() +
    '<button class="btn small" type="button" id="out">Esci</button></div><h1 class="big">Hub<br>Vision</h1><p class="sub">Tutto quello che serve al service.</p></div>' +
    '<nav class="stack">' +
    '<a class="wcard c1" href="#gestione"><div class="top"><span class="n">01</span><h2>Gestione eventi</h2>' + icons.arrow + '</div><p class="s">Eventi · contatti · calendario · centro slide</p></a>' +
    '<a class="wcard c2" href="#applicazioni"><div class="top"><span class="n">02</span><h2>Applicazioni</h2>' + icons.arrow + '</div><p class="s">Timer · Rider · strumenti del service</p></a>' +
    '<a class="wcard c3 last" href="#impostazioni"><div class="top"><span class="n">03</span><h2>Impostazioni</h2>' + icons.arrow + '</div><p class="s">Account · conservazione · spazio sul server</p></a></nav>';
  $('#out').addEventListener('click', async () => { if (accountMode) await authCall('POST', '/logout', {}, getAdmin() || '1').catch(() => {}); setAdmin(''); lock(''); });
  if (accountMode) showOnline();
}

// "Chi è dentro": sotto i wallet della home. Online = ha usato l'hub negli ultimi 5 minuti; la pagina si aggiorna da sola ogni 40 secondi.
let onlineTimer = null;
const stopOnline = () => { if (onlineTimer) { clearInterval(onlineTimer); onlineTimer = null; } };
function showOnline() {
  stopOnline();
  const nav = app.querySelector('nav.stack'); if (!nav) return;
  const box = document.createElement('div'); box.className = 'list'; box.innerHTML = '<div class="card" id="online"><h3>Chi è dentro</h3><p class="empty">Carico…</p></div>';
  nav.after(box);
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 1 ? 'adesso' : m < 60 ? m + ' min fa' : Math.round(m / 60) + ' h fa'; };
  async function load() {
    const el = $('#online'); if (!el) return stopOnline();
    const r = await authCall('GET', '/activity', null, getAdmin() || '1').catch(() => null);
    if (!r || !r.ok) { el.innerHTML = '<h3>Chi è dentro</h3><p class="msg err">Non riesco a leggere gli accessi.</p>'; return; }
    const byUser = new Map();
    for (const x of r.sessions || []) { const k = x.user; const o = byUser.get(k); if (!o || x.seen > o.seen) byUser.set(k, { ...x, n: (o ? o.n : 0) + 1 }); else o.n++; }
    const list = [...byUser.values()].sort((a, b) => b.seen.localeCompare(a.seen));
    el.innerHTML = '<h3>Chi è dentro</h3>' + (list.length ? list.map((x) => {
      const on = Date.now() - new Date(x.seen) < 300000;
      return '<div class="row"><div class="t"><b><span style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:8px;background:' + (on ? '#2e9d4b' : '#b9b5ac') + '"></span>' + esc(x.name) + (x.current ? ' · tu' : '') + '</b><small>' + (on ? 'Online adesso' : 'Collegato, fermo da ' + ago(x.seen)) + (x.n > 1 ? ' · ' + x.n + ' dispositivi' : '') + '</small></div></div>';
    }).join('') : '<p class="empty">Nessuno.</p>');
  }
  load(); onlineTimer = setInterval(load, 40000);
}

// Gestione eventi: tutto quello che serve per preparare e seguire un evento
function gestione() {
  app.innerHTML = hero('var(--c1)', 'Gestione eventi', 'Gestione eventi', 'Preparare e seguire un evento', true) + '<nav class="stack">' +
    '<a class="wcard c1" href="#eventi"><div class="top"><span class="n">01</span><h2>Eventi</h2>' + icons.arrow + '</div><p class="s">Crea un evento · programma · materiali · link</p></a>' +
    '<a class="wcard c4" href="#contatti"><div class="top"><span class="n">02</span><h2>Contatti</h2>' + icons.arrow + '</div><p class="s">Referenti divisi per agenzia · tecnici</p></a>' +
    '<a class="wcard c5" href="#calendario"><div class="top"><span class="n">03</span><h2>Calendario</h2>' + icons.arrow + '</div><p class="s">Da Google Calendar · accavallamenti</p></a>' +
    '<a class="wcard c3 last" href="#slide"><div class="top"><span class="n">04</span><h2>Centro slide</h2>' + icons.arrow + '</div><p class="s">Master e slave · via server</p></a></nav>';
}

// Contatti: due wallet, agenzie e tecnici
function contattiHub() {
  const nAg = events.filter((e) => !e.purged).reduce((n, e) => n + (e.contacts || []).length, 0);
  app.innerHTML = hero('var(--c4)', 'Contatti', 'Contatti', '', true) + '<nav class="stack">' +
    '<a class="wcard c4" href="#contatti/agenzie"><div class="top"><span class="n">01</span><h2>Agenzie</h2>' + icons.arrow + '</div><p class="s">Referenti divisi per agenzia · ' + nAg + '</p></a>' +
    '<a class="wcard c2 last" href="#contatti/tecnici"><div class="top"><span class="n">02</span><h2>Tecnici</h2>' + icons.arrow + '</div><p class="s">Chi lavora con noi · invio link evento</p></a></nav>';
}

// wallet Contatti: tutti i referenti degli eventi, divisi per agenzia
function contattiGlobale() {
  const all = [];
  events.filter((e) => !e.purged).forEach((e) => (e.contacts || []).forEach((c) => all.push({ e, c })));
  const agencies = [...new Set(all.map(({ c }) => (c.agency || '').trim() || 'Senza agenzia'))].sort((a, b) => (a === 'Senza agenzia') - (b === 'Senza agenzia') || a.localeCompare(b, 'it'));
  app.innerHTML = hero('var(--c4)', 'Contatti', 'Agenzie', '', true).replace('data-go=""', 'data-go="contatti"') + '<div class="list">' +
    (all.length ? '<div class="card"><input type="search" id="cq" placeholder="Cerca nome, agenzia, evento, email, telefono…" autocomplete="off" aria-label="Cerca">' +
      '<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button class="btn small" type="button" id="cf" aria-expanded="false">Filtri</button><span class="msg" id="cn" style="margin:0;font-weight:700"></span></div>' +
      '<div id="cfp" hidden><select id="ca" aria-label="Agenzia" style="margin-top:8px"><option value="">Tutte le agenzie</option>' + agencies.map((a) => '<option>' + esc(a) + '</option>').join('') + '</select>' +
      '<select id="cr" aria-label="Ruolo" style="margin-top:8px"><option value="">Tutti i ruoli</option>' + Object.keys(ROLE_NAMES).map((k) => '<option value="' + k + '">' + esc(ROLE_NAMES[k]) + '</option>').join('') + '</select></div></div>' : '') + '<div id="cl"></div></div>';

  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const draw = () => {
    const q = norm(($('#cq') || {}).value).split(/\s+/).filter(Boolean), ag = ($('#ca') || {}).value || '', ro = ($('#cr') || {}).value || '';
    const rows = all.filter(({ e, c }) => (!ag || ((c.agency || '').trim() || 'Senza agenzia') === ag) && (!ro || c.role === ro) &&
      q.every((w) => norm([c.name, c.agency, c.title, c.email, c.phone, c.note, e.name, ROLE_NAMES[c.role]].join(' ')).includes(w)));
    const groups = new Map();
    rows.forEach((r) => { const k = (r.c.agency || '').trim() || 'Senza agenzia'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const keys = [...groups.keys()].sort((a, b) => (a === 'Senza agenzia') - (b === 'Senza agenzia') || a.localeCompare(b, 'it'));
    const nf = (ag ? 1 : 0) + (ro ? 1 : 0); if ($('#cf')) $('#cf').textContent = nf ? 'Filtri (' + nf + ')' : 'Filtri';
    if ($('#cn')) $('#cn').textContent = rows.length === all.length ? all.length + (all.length === 1 ? ' contatto' : ' contatti') : rows.length + ' di ' + all.length;
    $('#cl').innerHTML = keys.length ? keys.map((k) => '<div class="card" style="margin-top:10px"><h3 style="margin-top:0">' + esc(k) + '</h3>' + groups.get(k).map(({ e, c }) =>
      '<div class="row" style="align-items:flex-start"><div class="t"><b>' + esc(c.name || c.email || c.phone) + '</b><small>' + esc([c.title, ROLE_NAMES[c.role], e.name].filter(Boolean).join(' · ')) + '</small>' +
      (c.email ? '<small style="display:block"><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></small>' : '') +
      (c.phone ? '<small style="display:block"><a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a></small>' : '') + (c.note ? '<small style="display:block">' + esc(c.note) + '</small>' : '') + '</div>' +
      '<a class="btn small" href="#evento/' + esc(e.code) + '/contatto/' + esc(c.id) + '">Modifica</a></div>').join('') + '</div>').join('')
      : '<div class="card" style="margin-top:10px"><p class="empty">' + (all.length ? 'Nessun contatto trovato.' : 'Ancora nessun contatto. Si aggiungono dentro ogni evento, con il nome dell\'agenzia.') + '</p></div>';
  };
  const cf = $('#cf');
  if (cf) cf.addEventListener('click', () => { const p = $('#cfp'); p.hidden = !p.hidden; cf.setAttribute('aria-expanded', String(!p.hidden)); });
  ['#cq', '#ca', '#cr'].forEach((id) => { const el = $(id); if (el) el.addEventListener('input', draw); });
  draw();
}

function linkLine(label, url, pin, i) {
  return '<label for="L' + i + '">' + esc(label) + '</label><div class="linkbox"><input id="L' + i + '" type="text" readonly value="' + esc(url) + '"><button class="btn small" type="button" data-copy="L' + i + '">Copia</button></div>' +
    (pin ? '<p class="msg" style="margin-top:4px">PIN: <b style="font-size:17px;letter-spacing:.15em">' + esc(pin) + '</b></p>' : '');
}

/* ---------- contatti e invio dei messaggi ---------- */
const ROLE_NAMES = { agenzia: 'Referente agenzia', ospite: 'Relatore (sola lettura)', tecnico: 'Service' };
const fmtSent = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const openKeys = new Set(); // sezioni aperte, per non richiuderle quando la pagina si aggiorna
let sendPanel = null;       // { code, id, what } messaggio in preparazione

function linkFor(e, role) { return eventUrl(e.code) + '#k=' + e.links[role]; }
function firstName(c) { return (c.name || '').trim().split(/\s+/)[0] || ''; }
function buildMessage(e, c) {
  const hi = 'Buongiorno' + (firstName(c) ? ' ' + firstName(c) : '') + ',';
  const when = [e.date && dayLong(e.date), e.venue].filter(Boolean).join(', ');
  const title = '"' + e.name + '"' + (when ? ' (' + when + ')' : '');
  if (c.role === 'ospite') {
    return { subject: 'Programma e informazioni · ' + e.name,
      body: hi + '\nqui trovi il programma e le informazioni dell\'evento ' + title + ':\n\n' + linkFor(e, 'ospite') + '\n\nÈ un link di sola lettura, personale: ti chiedo di non inoltrarlo.\n\nService audio video' };
  }
  const extra = c.role === 'tecnico'
    ? 'Con questo link entri come service: puoi modificare il programma e caricare o scaricare i materiali.'
    : 'Qui puoi caricare il programma e i materiali dell\'evento (presentazioni, video, musiche, slide tappo) e vedere le informazioni.';
  return { subject: 'Portale evento · ' + e.name,
    body: hi + '\necco il portale per l\'evento ' + title + '.\n\nLink: ' + linkFor(e, c.role) + '\nPIN: ' + e.pins[c.role] + '\n\n' + extra + '\nApri il link e, quando il sito lo chiede, scrivi il PIN.\n\nIl link e il PIN sono personali: ti chiedo di non inoltrarli. Per i relatori usa il link in sola lettura che trovi nella scheda Info del portale.\n\nService audio video' };
}
function waNumber(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  return d.length <= 11 ? '39' + d : d; // numeri italiani senza prefisso
}

function contactRow(e, c) {
  const bits = [c.agency, c.title, ROLE_NAMES[c.role], c.email, c.phone].filter(Boolean).join(' · ');
  const sent = c.sentLink ? 'inviato ' + fmtSent(c.sentLink) : '';
  const open = sendPanel && sendPanel.code === e.code && sendPanel.id === c.id;
  let h = '<div class="row" style="align-items:flex-start"><div class="t"><b>' + esc(c.name || c.email || c.phone) + '</b><small>' + esc(bits) + '</small>' + (c.note ? '<small style="display:block">' + esc(c.note) + '</small>' : '') + (sent ? '<small style="display:block;color:var(--ok);font-weight:700">' + esc(sent) + '</small>' : '') + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><a class="btn small" href="#evento/' + esc(e.code) + '/contatto/' + esc(c.id) + '">Modifica</a><button class="btn small primary" type="button" data-send="' + esc(e.code + ':' + c.id + ':link') + '">Invia</button>' +
    '<button class="btn small danger" type="button" data-cdel="' + esc(e.code + ':' + c.id) + '">×</button></div></div>';
  if (open) h += sendPanelHtml(e, c);
  return h;
}
function sendPanelHtml(e, c) {
  const m = buildMessage(e, c);
  const chans = [];
  if (c.email) chans.push('<button class="btn small primary" type="button" data-ch="mail">Email</button>');
  if (c.phone) chans.push('<button class="btn small primary" type="button" data-ch="wa">WhatsApp</button><button class="btn small" type="button" data-ch="sms">SMS</button>');
  chans.push('<button class="btn small" type="button" data-ch="copy">Copia</button><button class="btn small" type="button" data-ch="close">Chiudi</button>');
  const tip = c.role === 'ospite' ? 'Link di sola lettura: chi lo riceve vede programma e informazioni, non i file.'
    : 'Un solo messaggio con link e PIN. Se finisce a chi non doveva, rigenera il link dalla scheda Info del portale.';
  return '<div style="background:var(--bg);border-radius:16px;padding:12px;margin:8px 0 4px"><label for="sm">Messaggio (puoi modificarlo)</label>' +
    '<textarea id="sm" rows="9" style="font-size:13px">' + esc(m.body) + '</textarea><p class="msg" style="min-height:0;margin:4px 0 0;font-weight:500;color:var(--muted)">' + esc(tip) + '</p>' +
    '<div class="btns" style="margin-top:8px">' + chans.join('') + '</div><p class="msg" id="smsg" role="status"></p></div>';
}
const heroBack = (color, section, title, sub, back) => hero(color, section, title, sub, true).replace('data-go=""', 'data-go="' + back + '"');
const bigCard = (href, title, note) => '<a class="card" href="' + href + '" style="display:block;text-decoration:none;color:inherit"><b style="font-size:22px;line-height:1.15;display:block">' + esc(title) + '</b>' +
  '<small style="display:block;margin-top:4px;color:var(--muted);font-weight:600">' + esc(note) + '</small></a>';
const findEvent = (code) => { const e = events.find((x) => x.code === code); if (!e) location.hash = '#eventi'; return e; };

const mapUrl = (e) => (e.info && e.info.mappa) || ((e.info && e.info.indirizzo) || e.venue ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([e.venue, e.info && e.info.indirizzo].filter(Boolean).join(' ')) : '');
// dati pratici dell'evento, sopra i pulsanti
function infoCard(e) {
  const i = e.info || {};
  const rows = [['Location', e.venue], ['Indirizzo', i.indirizzo], ['Montaggio', i.montaggio], ['Inizio', i.inizio], ['Fine', i.fine], ['Referente', i.referente], ['Telefono', i.telefono], ['Note', i.note]].filter((r) => r[1]);
  const map = mapUrl(e);
  return '<div class="card">' + (rows.length ? '<dl class="kv">' + rows.map((r) => '<dt>' + r[0] + '</dt><dd>' + (r[0] === 'Telefono' ? '<a href="tel:' + esc(r[1].replace(/[^\d+]/g, '')) + '">' + esc(r[1]) + '</a>' : esc(r[1])) + '</dd>').join('') + '</dl>'
    : '<p class="empty">Nessuna informazione: si compila da Materiali, nella scheda Info.</p>') +
    (map ? '<div class="btns"><a class="btn small primary" href="' + esc(map) + '" target="_blank" rel="noopener">Mappa</a></div>' : '') + '</div>';
}

// pagina di un evento: ci si arriva toccando la card nella lista
function eventoPage(code) {
  const e = findEvent(code); if (!e) return;
  const meta = e.date ? dayLong(e.date) : '';
  const n = (e.contacts || []).length;
  app.innerHTML = heroBack('var(--c1)', 'Evento', e.name, meta || 'Senza data', 'eventi') + '<div class="list">' +
    infoCard(e) +
    (e.purged ? '<div class="card"><p class="empty">Evento concluso: i materiali sono stati cancellati.</p></div>'
      : '<a class="card" href="#" data-open="' + esc(e.code) + '" style="display:block;text-decoration:none;color:inherit"><b style="font-size:22px;line-height:1.15;display:block">Materiali</b><small style="display:block;margin-top:4px;color:var(--muted);font-weight:600">Entra nell\'evento · ' + e.files + ' file · scade il ' + esc(dayShort(e.expiresAt)) + '</small></a>') +
    servicesCard(e) +
    bigCard('#evento/' + esc(code) + '/contatti', 'Contatti', n ? n + (n === 1 ? ' contatto' : ' contatti') : 'Nessun contatto') +
    bigCard('#evento/' + esc(code) + '/link', 'Link e PIN', 'Agenzia, service e relatori') +
    '<div class="card"><h3>Elimina evento</h3><p>Cancella l\'evento, i suoi file, il link e il PIN. Non si può annullare.</p><div class="btns"><button class="btn danger" type="button" data-delevent="' + esc(code) + '">Elimina evento</button></div><p class="msg" data-delmsg role="status"></p></div></div>';
  wire();
}

// servizi a richiesta: si attivano evento per evento e compaiono solo nel link di quell'evento
function servicesCard(e) {
  if (API.startsWith('http')) return ''; // solo sul server nuovo
  const svc = appsList.filter((a) => a.access === 'servizio'); if (!svc.length) return '';
  const on = new Set(e.services || []);
  return '<div class="card"><h3>Servizi attivi per questo evento</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">Compaiono nel link di agenzia e service, nella voce Applicazioni.</p>' +
    svc.map((a) => '<label style="display:flex;gap:10px;align-items:flex-start;margin-top:10px;font-weight:600;text-transform:none;letter-spacing:0;font-size:15px"><input type="checkbox" data-svc="' + esc(a.id) + '" style="width:auto;margin-top:3px"' + (on.has(a.id) ? ' checked' : '') + '><span>' + esc(a.name) + '<small style="display:block;color:var(--muted);font-weight:500">' + esc(a.note) + '</small></span></label>').join('') +
    '<p class="msg" data-svcmsg="' + esc(e.code) + '" role="status"></p></div>';
}

function contattiPage(code) {
  const e = findEvent(code); if (!e) return;
  const list = e.contacts || [];
  app.innerHTML = heroBack('var(--c3)', 'Contatti', 'Contatti', e.name, 'evento/' + code) + '<div class="list">' +
    '<a class="btn primary" href="#evento/' + esc(code) + '/nuovo-contatto" style="display:block;text-align:center;margin-bottom:6px">Crea nuovo contatto</a>' +
    '<div class="card">' + (list.length ? list.map((c) => contactRow(e, c)).join('') : '<p class="empty">Nessun contatto. Aggiungi i referenti: poi mandi link e PIN in un unico messaggio.</p>') + '</div></div>';
  wire();
}

function nuovoContattoPage(code, id) {
  const e = findEvent(code); if (!e) return;
  const list = e.contacts || [];
  const cur = id ? list.find((x) => x.id === id) : null;
  if (id && !cur) { location.hash = '#evento/' + code + '/contatti'; return; }
  const v = (k, d) => esc(cur ? cur[k] || '' : d || '');
  const opt = (val, label) => '<option value="' + val + '"' + (cur && cur.role === val ? ' selected' : '') + '>' + label + '</option>';
  app.innerHTML = heroBack('var(--c3)', cur ? 'Modifica' : 'Nuovo', cur ? 'Modifica contatto' : 'Nuovo contatto', e.name, 'evento/' + code + '/contatti') + '<div class="list">' +
    '<form class="card" data-cform="' + esc(code) + '"' + (cur ? ' data-cid="' + esc(cur.id) + '"' : '') + ' autocomplete="off"><label>Agenzia</label><input type="text" name="agency" maxlength="80" placeholder="Nome agenzia" value="' + v('agency', ([...list].reverse().find((c) => c.agency) || {}).agency) + '">' +
    '<label>Nome</label><input type="text" name="name" maxlength="80" placeholder="Nome e cognome" value="' + v('name') + '">' +
    '<label>Mansione</label><input type="text" name="title" maxlength="80" placeholder="Es. Project manager, regia, produzione" value="' + v('title') + '">' +
    '<label>Ruolo nell\'hub</label><select name="role" aria-label="Ruolo">' + opt('agenzia', 'Referente agenzia (link + PIN)') + opt('ospite', 'Relatore (sola lettura)') + opt('tecnico', 'Service (link + PIN)') + '</select>' +
    '<label>Email</label><input type="email" name="email" maxlength="120" placeholder="Email" value="' + v('email') + '"><label>Telefono</label><input type="tel" name="phone" maxlength="30" placeholder="Telefono (anche WhatsApp)" value="' + v('phone') + '">' +
    '<label>Note</label><textarea name="note" maxlength="300" rows="3" style="min-height:80px" placeholder="Orari, preferenze, altro da ricordare">' + v('note') + '</textarea>' +
    '<div class="btns"><button class="btn primary" type="submit">' + (cur ? 'Salva modifiche' : 'Salva contatto') + '</button></div><p class="msg" data-cmsg></p></form></div>';
  wire();
}

// Invito da incollare nella mail o in chat, come quelli di Zoom o Teams: frase, evento, link e PIN insieme.
function inviteText(e, role) {
  const when = [e.date && dayLong(e.date), e.venue].filter(Boolean).join(', ');
  const url = eventUrl(e.code) + '#k=' + e.links[role];
  const pin = e.pins[role];
  return 'Vision Sistemi ti ha invitato al portale dell\'evento "' + e.name + '"' + (when ? '\n' + when : '') +
    '\n\nApri il portale: ' + url + (pin ? '\nPIN: ' + pin : '') +
    '\n\n' + (pin ? 'Quando il sito lo chiede, scrivi il PIN. ' : 'È un link di sola lettura. ') + 'Link e PIN sono personali: ti chiediamo di non inoltrarli.';
}
function inviteBtn(role) { return '<div class="btns" style="margin:6px 0 14px"><button class="btn small primary" type="button" data-invite="' + role + '">Copia invito (frase + link' + (role === 'ospite' ? '' : ' + PIN') + ')</button></div>'; }

function linkPage(code) {
  const e = findEvent(code); if (!e) return;
  const base = eventUrl(e.code) + '#k=';
  app.innerHTML = heroBack('var(--c2)', 'Link', 'Link e PIN', e.name, 'evento/' + code) + '<div class="list"><div class="card">' +
    linkLine('Agenzia', base + e.links.agenzia, e.pins.agenzia, 'a') + inviteBtn('agenzia') + linkLine('Noi (service)', base + e.links.tecnico, e.pins.tecnico, 't') + inviteBtn('tecnico') + linkLine('Relatori (sola lettura)', base + e.links.ospite, '', 'o') + inviteBtn('ospite') +
    '<p class="msg" id="invmsg" role="status" style="font-weight:500;color:var(--muted)">L\'invito è la frase pronta da incollare, con link e PIN. Per mandarlo direttamente usa Invia dai Contatti.</p></div></div>';
  app.querySelectorAll('[data-invite]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await copyText(inviteText(e, b.dataset.invite)); const m = $('#invmsg'); m.className = 'msg ' + (ok ? 'ok' : 'err'); m.textContent = ok ? 'Invito copiato: incollalo nella mail o nel messaggio.' : 'Non riesco a copiare: usa Invia dai Contatti.';
  }));
  wire();
}

async function saveContacts(code, mutate) {
  const e = events.find((x) => x.code === code); if (!e) return;
  const next = mutate((e.contacts || []).map((c) => ({ ...c })));
  const j = await adminApi('PUT', { contacts: next }, '/' + code);
  e.contacts = j.contacts;
}
function rerender() { route(); } // ridisegna la pagina corrente

function eventi() {
  app.innerHTML = hero('var(--c1)', 'Eventi', 'Eventi', 'Un evento, un link, un portale', true) + '<div class="list">' +
    '<a class="btn primary" href="#nuovo" style="display:block;text-align:center;margin-bottom:6px">Crea evento</a>' +
    (events.length ? events.map((e) => {
      const meta = [e.date && dayShort(e.date), e.venue].filter(Boolean).join(' · ');
      return '<a class="card" href="#evento/' + esc(e.code) + '" style="display:block;text-decoration:none;color:inherit"><b style="font-size:22px;line-height:1.15;display:block">' + esc(e.name) + '</b>' +
        '<small style="display:block;margin-top:4px;color:var(--muted);font-weight:600">' + esc(meta || 'Senza data') + (e.purged ? ' · concluso' : '') + '</small></a>';
    }).join('') : '<div class="card"><p class="empty">Nessun evento ancora.</p></div>') + '</div>';
}

function nuovoEvento() {
  app.innerHTML = hero('var(--c1)', 'Nuovo', 'Crea evento', 'Poi aggiungi contatti e invii il link', true).replace('data-go=""', 'data-go="eventi"') + '<div class="list">' +
    '<form class="card" id="nf" autocomplete="off"><label for="nn">Nome evento</label><input type="text" id="nn" required maxlength="120" placeholder="Es. Congresso regionale">' +
    '<label for="nd">Data</label><input type="date" id="nd"><label for="nv">Location</label><input type="text" id="nv" maxlength="160" placeholder="Es. Hotel, sala">' +
    '<div class="btns"><button class="btn primary" type="submit">Crea evento</button></div><p class="msg" id="nm" role="status"></p></form></div>';
  $('#nf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const m = $('#nm'); m.className = 'msg'; m.textContent = 'Creo l\'evento…';
    try {
      const r = await adminApi('POST', { name: $('#nn').value, date: $('#nd').value, venue: $('#nv').value });
      events = (await adminApi('GET')).events;
      location.hash = '#evento/' + r.code;
    } catch (x) { m.className = 'msg err'; m.textContent = x.message; if (x.locked) lock(x.message); }
  });
}

// collegamenti dei pulsanti nella pagina dell'evento
function wire() {
  app.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await copyText($('#' + b.dataset.copy).value); b.textContent = ok ? 'Copiato' : 'Copia a mano'; setTimeout(() => { b.textContent = 'Copia'; }, 2000);
  }));
  app.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (ev) => {
    ev.preventDefault(); const e = events.find((x) => x.code === b.dataset.open); if (!e) return;
    try { sessionStorage.setItem('hubpin:' + e.code, e.pins.tecnico); } catch {} // entriamo senza ridigitare il PIN
    location.href = eventUrl(e.code) + '#k=' + e.links.tecnico + '&go=materiali';
  }));
  app.querySelectorAll('[data-delevent]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.dataset.delevent, e = events.find((x) => x.code === code), m = app.querySelector('[data-delmsg]'); if (!e) return;
    if (!confirm('Eliminare definitivamente l\'evento "' + e.name + '"?\n\nSi cancellano anche i file caricati, il link e il PIN: chi li ha non potrà più aprirlo. Non si può annullare.')) return;
    b.disabled = true; m.className = 'msg'; m.textContent = 'Elimino…';
    try { await adminApi('DELETE', null, '/' + code); events = events.filter((x) => x.code !== code); location.hash = '#eventi'; }
    catch (x) { m.className = 'msg err'; m.textContent = x.message || 'Errore'; b.disabled = false; if (x.locked) lock(x.message); }
  }));
  app.querySelectorAll('input[data-svc]').forEach((c) => c.addEventListener('change', async () => {
    const code = location.hash.split('/')[1], e = findEvent(code); if (!e) return;
    const ids = [...app.querySelectorAll('input[data-svc]:checked')].map((x) => x.dataset.svc), m = app.querySelector('[data-svcmsg]');
    try { const j = await adminApi('PUT', { services: ids }, '/' + code); e.services = j.services; m.className = 'msg ok'; m.textContent = 'Salvato.'; } catch (x) { m.className = 'msg err'; m.textContent = x.message; c.checked = !c.checked; }
  }));
  // contatti: aggiunta
  app.querySelectorAll('form[data-cform]').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const code = f.dataset.cform, m = f.querySelector('[data-cmsg]'), d = new FormData(f);
    const g = (k) => String(d.get(k) || '').trim(), cid = f.dataset.cid;
    const c = { agency: g('agency'), name: g('name'), title: g('title'), role: d.get('role'), email: g('email'), phone: g('phone'), note: g('note') };
    if (!c.name && !c.email && !c.phone) { m.className = 'msg err'; m.textContent = 'Scrivi almeno un nome, un\'email o un telefono.'; return; }
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) { m.className = 'msg err'; m.textContent = 'L\'email non sembra corretta.'; return; }
    try { await saveContacts(code, (l) => (cid ? l.map((x) => (x.id === cid ? { ...x, ...c } : x)) : [...l, c])); location.hash = '#evento/' + code + '/contatti'; } catch (x) { m.className = 'msg err'; m.textContent = x.message; }
  }));
  app.querySelectorAll('[data-cdel]').forEach((b) => b.addEventListener('click', async () => {
    if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = 'Elimina?'; setTimeout(() => { delete b.dataset.arm; b.textContent = '×'; }, 3000); return; }
    const [code, id] = b.dataset.cdel.split(':');
    try { await saveContacts(code, (l) => l.filter((c) => c.id !== id)); if (sendPanel && sendPanel.id === id) sendPanel = null; rerender(); } catch { b.textContent = 'Errore'; }
  }));
  app.querySelectorAll('[data-send]').forEach((b) => b.addEventListener('click', () => {
    const [code, id, what] = b.dataset.send.split(':');
    sendPanel = sendPanel && sendPanel.code === code && sendPanel.id === id && sendPanel.what === what ? null : { code, id, what };
    openKeys.add('c:' + code); rerender();
  }));
  if (sendPanel) wirePanel();
}
function wirePanel() {
  const e = events.find((x) => x.code === sendPanel.code), c = e && (e.contacts || []).find((x) => x.id === sendPanel.id);
  if (!c) { sendPanel = null; return; }
  app.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', async () => {
    const text = $('#sm').value, m = buildMessage(e, c), msg = $('#smsg'), ch = b.dataset.ch;
    if (ch === 'close') { sendPanel = null; return rerender(); }
    if (ch === 'copy') { const ok = await copyText(text); msg.className = 'msg ' + (ok ? 'ok' : 'err'); msg.textContent = ok ? 'Messaggio copiato.' : 'Non riesco a copiare: selezionalo a mano.'; return; }
    const url = ch === 'mail' ? 'mailto:' + encodeURIComponent(c.email) + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(text)
      : ch === 'wa' ? 'https://wa.me/' + waNumber(c.phone) + '?text=' + encodeURIComponent(text)
      : 'sms:' + c.phone.replace(/[^\d+]/g, '') + '?&body=' + encodeURIComponent(text);
    window.open(url, '_blank'); // subito, nel gesto dell'utente: altrimenti il telefono blocca l'apertura
    // segno l'invio come "preparato": il messaggio parte quando lo confermi nell'app di posta o di messaggi
    try { const key = 'sentLink'; const now = new Date().toISOString(); await saveContacts(e.code, (l) => l.map((x) => (x.id === c.id ? { ...x, [key]: now } : x))); } catch {}
    sendPanel = null; rerender();
  }));
}

// Applicazioni divise in tre categorie ("wallet"): Tools, Synthesizer, Audio/Video
const CATEGORIES = [
  { id: 'tools', name: 'Tools', note: 'Eventi, presentazioni, programmi del service' },
  { id: 'synth', name: 'Synthesizer', note: 'Creazione musicale e sintesi' },
  { id: 'av', name: 'Audio/Video', note: 'Montaggio, regia e prove video' },
];
const CAT_BY_NAME = { 'Player Evento': 'av', 'Montaggio': 'av', 'Test Sync Video': 'av' }; // per il servizio vecchio, il cui elenco non ha la categoria
const catOf = (t) => t.category || CAT_BY_NAME[t.name] || 'tools';
const appCard = (t, i, n) => {
  const cols = ['c2', 'c3', 'c1', 'c4'];
  const href = t.help ? '#tool/' + esc(t.id) : esc(t.url), ext = t.help ? '' : ' target="_blank" rel="noopener"';
  return '<a class="wcard ' + cols[i % cols.length] + (i === n - 1 ? ' last' : '') + '" href="' + href + '"' + ext + '><div class="top"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><h2>' + esc(t.name) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(t.note) + (t.access ? ' · ' + esc(ACCESS_LABEL[t.access]) : '') + '</p></a>';
};
function tools() {
  const cols = ['c2', 'c3', 'c1'];
  app.innerHTML = hero('var(--c2)', 'Applicazioni', 'Applicazioni', 'Scegli una categoria', true) + '<nav class="stack">' +
    CATEGORIES.map((c, i) => {
      const n = appsList.filter((t) => catOf(t) === c.id).length;
      return '<a class="wcard ' + cols[i % cols.length] + (i === CATEGORIES.length - 1 ? ' last' : '') + '" href="#applicazioni/' + c.id + '"><div class="top"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><h2>' + esc(c.name) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(c.note) + ' · ' + (n ? n + (n === 1 ? ' app' : ' app') : 'presto') + '</p></a>';
    }).join('') + '</nav>';
}
function toolsCategory(id) {
  const c = CATEGORIES.find((x) => x.id === id);
  if (!c) { location.hash = '#applicazioni'; return; }
  const list = appsList.filter((t) => catOf(t) === id);
  app.innerHTML = hero('var(--c2)', 'Applicazioni', c.name, c.note, true).replace('data-go=""', 'data-go="applicazioni"') +
    (list.length ? '<nav class="stack">' + list.map((t, i) => appCard(t, i, list.length)).join('') + '</nav>'
      : '<div class="list"><div class="card"><p class="empty">Qui non c\'è ancora nessuna app. Appena ne aggiungiamo una di questa categoria compare qui.</p></div></div>');
}

// pagina del singolo tool: istruzioni base e poi il pulsante per andare al programma
function toolPage(id) {
  const t = appsList.find((x) => x.id === id);
  if (!t) { location.hash = '#applicazioni'; return; }
  app.innerHTML = hero('var(--c2)', 'Applicazioni', t.name, t.note, true).replace('data-go=""', 'data-go="applicazioni/' + catOf(t) + '"') + '<div class="list"><div class="card"><h3>Come si usa</h3>' +
    '<ol class="help" style="margin:6px 0 14px;padding-left:20px;font-size:14px;line-height:1.55;font-weight:500">' + t.help.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>' +
    '<div class="btns">' + (t.files ? t.files.map((f, i) => '<a class="btn' + (i ? '' : ' primary') + '" href="' + esc(f.href) + '" download="' + esc(f.name) + '">Scarica ' + esc(f.name) + '</a>').join('') : '<a class="btn primary" href="' + esc(t.url) + '" target="_blank" rel="noopener">' + esc(t.cta || 'Apri') + '</a>') + '</div></div></div>';
}

const tecnici = createTecnici({ app, hero, getAdmin, getEvents: () => events, onLocked: (m) => lock(m), buildMessage, waNumber, copyText });
const impostazioni = createImpostazioni({ app, hero, getAdmin, onLocked: (m) => lock(m), onAccountsOn: (m) => { accountMode = true; lock(m); } });
const calendario = createCalendario({ app, hero, getAdmin, getEvents: () => events, onLocked: (m) => lock(m) });
const slide = createSlide({ app, hero, getAdmin, getEvents: () => events, onLocked: (m) => lock(m) });
const routes = { eventi, tools, applicazioni: tools, gestione };
function route() {
  const r = location.hash.replace('#', '');
  slide.stop();
  stopOnline();
  if (r === 'contatti') contattiHub();
  else if (r === 'contatti/agenzie') contattiGlobale();
  else if (r === 'contatti/tecnici') tecnici.list();
  else if (r.startsWith('contatti/tecnici/')) tecnici.form(r.slice(17));
  else if (r === 'calendario') calendario.open();
  else if (r === 'impostazioni' || r.startsWith('impostazioni/')) impostazioni.open(r.slice('impostazioni/'.length) === 'impostazioni' ? '' : r.slice('impostazioni/'.length));
  else if (r === 'slide') slide.choose();
  else if (r.startsWith('slide/')) { const [, code, sub] = r.split('/'); if (sub === 'master') slide.master(code); else if (sub === 'slave') slide.slave(code); else slide.role(code); }
  else if (r.startsWith('applicazioni/')) toolsCategory(r.slice(13));
  else if (r.startsWith('tool/')) toolPage(r.slice(5));
  else if (r.startsWith('evento/')) {
    const [, code, sub] = r.split('/');
    const [, , , cid] = r.split('/');
    if (sub === 'contatti') contattiPage(code); else if (sub === 'nuovo-contatto') nuovoContattoPage(code); else if (sub === 'contatto') nuovoContattoPage(code, cid); else if (sub === 'link') linkPage(code); else eventoPage(code);
  }
  else if (r === 'nuovo') nuovoEvento();
  else (routes[r] || home)();
  window.scrollTo(0, 0);
}
const IN_GESTIONE = new Set(['eventi', 'contatti', 'calendario', 'slide']); // da queste pagine "indietro" torna a Gestione eventi
app.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) location.hash = b.dataset.go === '' && IN_GESTIONE.has(location.hash.slice(1)) ? 'gestione' : b.dataset.go; });
window.addEventListener('hashchange', () => { if (getAdmin()) route(); });

(async function start() {
  const st = await authState();
  accountMode = !!(st && st.accounts);
  if (accountMode) { if (!st.user) return lock(''); setAdmin('1'); } // sessione ancora valida: si rientra senza richiedere nulla
  if (!getAdmin()) return lock('');
  await loadApps();
  if (!location.hash) { if (/^eventi\./i.test(location.hostname)) location.hash = '#eventi'; else if (location.pathname === '/admin') location.hash = '#applicazioni'; } // eventi.…: elenco eventi; app.…/admin: tutte le app
  try { events = (await adminApi('GET')).events; route(); } catch (x) { lock(x.message); }
})();
