// server.js — Hub Evento. Una pagina per evento, con tre tipi di accesso (link con chiave):
//   agenzia  → modifica tutto, carica e scarica i materiali
//   tecnico  → come l'agenzia (siamo noi)
//   ospite   → sola lettura: programma e informazioni, per i relatori
// Nessun framework: solo Node e busboy per i caricamenti.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import busboy from 'busboy';
import ICAL from 'ical.js';
import { parseIcs, overlaps } from './calendar.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
const ALLOWED_EXT = new Set([
  'pptx', 'ppt', 'pps', 'ppsx', 'key', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'csv',
  'mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'webm', 'mp3', 'wav', 'm4a', 'aac', 'aif', 'aiff', 'flac',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip',
]);
const KINDS = ['presentazioni', 'video', 'musiche', 'tappo', 'altro', 'programma'];
// il programma si vede nel browser: solo formati che il telefono sa aprire (o un documento Word, che si scarica)
const PROG_TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', doc: null, docx: null };
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z0-9]{4,12}$/;
const EDIT_ROLES = new Set(['agenzia', 'tecnico']);

const CONTACT_ROLES = ['agenzia', 'ospite', 'tecnico'];
const isoOrEmpty = (v) => (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(String(v || '')) ? String(v) : '');
// cartella di destinazione sul master: solo lettere, numeri, spazi e trattini (niente percorsi)
const cleanFolder = (v) => String(v || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60);
const INFO_DEFAULT = { indirizzo: '', mappa: '', montaggio: '', inizio: '', fine: '', referente: '', telefono: '', note: '' };
// tecnici: rubrica generale del service (non legata a un evento)
function cleanTechs(list) {
  return (Array.isArray(list) ? list : []).slice(0, 200).map((c) => ({
    id: /^[a-f0-9]{8}$/.test(c?.id || '') ? c.id : crypto.randomBytes(4).toString('hex'),
    name: clip(c?.name, 80).trim(), title: clip(c?.title, 80).trim(), email: clip(c?.email, 120).trim(),
    phone: clip(c?.phone, 30).replace(/[^\d+()\- ]/g, '').trim(), note: clip(c?.note, 300).trim(),
  })).filter((c) => c.name || c.email || c.phone);
}
function cleanContacts(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map((c) => ({
    id: /^[a-f0-9]{8}$/.test(c?.id || '') ? c.id : crypto.randomBytes(4).toString('hex'),
    name: clip(c?.name, 80), agency: clip(c?.agency, 80).trim(), title: clip(c?.title, 80).trim(), note: clip(c?.note, 300).trim(), role: CONTACT_ROLES.includes(c?.role) ? c.role : 'agenzia',
    email: clip(c?.email, 120).trim(), phone: clip(c?.phone, 30).replace(/[^\d+()\- ]/g, '').trim(),
    sentLink: isoOrEmpty(c?.sentLink), sentPin: isoOrEmpty(c?.sentPin),
  })).filter((c) => c.name || c.email || c.phone);
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const clip = (v, n) => String(v ?? '').slice(0, n);

export function createHubServer({
  port = 3000, host = '0.0.0.0', dataDir = path.join(here, 'data'), adminPin = process.env.ADMIN_PIN || '',
  maxFileMb = Number(process.env.MAX_FILE_MB) || 500, eventQuotaMb = Number(process.env.EVENT_QUOTA_MB) || 4096,
  trustProxy = process.env.TRUST_PROXY === '1', retentionDays = Number(process.env.RETENTION_DAYS) || 30,
} = {}) {
  const uploadsDir = path.join(dataDir, 'uploads');
  const dataFile = path.join(dataDir, 'events.json');
  fs.mkdirSync(uploadsDir, { recursive: true });

  // ---- impostazioni modificabili dall'hub (config.json); .env resta il valore di partenza ----
  const cfgFile = path.join(dataDir, 'config.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {}; } catch { cfg = {}; }
  const lim = { maxFileMb, eventQuotaMb, retentionDays, ...Object.fromEntries(Object.entries(cfg.limits || {}).filter(([k, v]) => k in { maxFileMb: 1, eventQuotaMb: 1, retentionDays: 1 } && Number.isFinite(v) && v > 0)) };
  function saveCfg() { const t = cfgFile + '.tmp'; fs.writeFileSync(t, JSON.stringify(cfg), { mode: 0o600 }); fs.renameSync(t, cfgFile); }
  function hashPin(pin) { const salt = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + salt + '$' + crypto.scryptSync(pin, salt, 32).toString('hex'); }
  function pinOk(pin) {
    pin = String(pin || '');
    if (cfg.pinHash) { const [, salt, h] = cfg.pinHash.split('$'); const x = crypto.scryptSync(pin, salt, 32); return x.length === Buffer.from(h, 'hex').length && crypto.timingSafeEqual(x, Buffer.from(h, 'hex')); }
    return !!adminPin && safeEqual(pin, adminPin);
  }

  // ---- archivio su file (scrittura atomica) ----
  let events = {};
  try { events = JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch { events = {}; }
  const techFile = path.join(dataDir, 'technicians.json');
  let technicians = [];
  try { technicians = cleanTechs(JSON.parse(fs.readFileSync(techFile, 'utf8'))); } catch { technicians = []; }
  let saveTimer = null;
  function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    const tmp = dataFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(events));
    fs.renameSync(tmp, dataFile);
    const t2 = techFile + '.tmp'; fs.writeFileSync(t2, JSON.stringify(technicians)); fs.renameSync(t2, techFile);
  }
  function save() { if (!saveTimer) saveTimer = setTimeout(saveNow, 150); }

  // ---- limite ai tentativi di accesso ----
  const fails = new Map();
  function ipOf(req) {
    if (trustProxy) { const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (f) return f; }
    return req.socket.remoteAddress || '?';
  }
  function blocked(ip) { const r = fails.get(ip); return !!r && r.until > Date.now(); }
  function noteFail(ip) {
    const r = fails.get(ip) || { n: 0, until: 0, t: Date.now() };
    if (Date.now() - r.t > 60_000) { r.n = 0; r.t = Date.now(); }
    r.n++; if (r.n >= 20) r.until = Date.now() + 5 * 60_000;
    fails.set(ip, r);
  }

  const send = (res, code, body, headers = {}) => {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(code, {
      'content-type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      'cache-control': 'no-store', ...headers,
    });
    res.end(data);
  };
  const err = (res, code, msg) => send(res, code, { error: msg });

  function readJson(req, limit = 1_000_000) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('troppo grande')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('JSON non valido')); } });
      req.on('error', reject);
    });
  }

  function roleOf(ev, req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    for (const r of ['agenzia', 'tecnico', 'ospite']) if (safeEqual(m[1], ev.tokens[r])) return r;
    return null;
  }
  const eventBytes = (ev) => ev.files.reduce((n, f) => n + f.size, 0) + (ev.slides || []).reduce((n, f) => n + f.size, 0);

  function publicEvent(ev, role) {
    const pf = ev.files.find((f) => f.kind === 'programma');
    const base = { code: ev.code, role, name: ev.name, date: ev.date, venue: ev.venue, program: ev.program, info: { ...INFO_DEFAULT, ...ev.info }, timerUrl: ev.timerUrl,
      programFile: pf ? { id: pf.id, name: pf.name, size: pf.size, at: pf.at } : null };
    if (EDIT_ROLES.has(role)) {
      base.files = ev.files.map(({ id, kind, label, name, size, at }) => ({ id, kind, label, name, size, at }));
      base.usedBytes = eventBytes(ev); base.quotaBytes = lim.eventQuotaMb * 1048576; base.maxFileBytes = lim.maxFileMb * 1048576;
      base.links = { ospite: ev.tokens.ospite, agenzia: ev.tokens.agenzia, ...(role === 'tecnico' ? { tecnico: ev.tokens.tecnico } : {}) };
      base.expiresAt = ev.expiresAt; base.log = ev.log.slice(-15).reverse();
    }
    return base;
  }

  const pin6 = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const tok = () => crypto.randomBytes(16).toString('base64url');
  const today = () => new Date().toISOString().slice(0, 10);
  function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  const isExpired = (ev) => ev.purged || today() > ev.expiresAt;
  function purge(ev) {
    fs.rm(path.join(uploadsDir, ev.code), { recursive: true, force: true }, () => {});
    ev.files = []; ev.slides = []; ev.purged = true; save();
  }
  function sweep() { for (const ev of Object.values(events)) if (!ev.purged && today() > ev.expiresAt) purge(ev); }
  sweep(); const sweeper = setInterval(sweep, 3600_000); sweeper.unref();
  function logAdd(ev, role, action, detail = '') {
    ev.log.push({ at: new Date().toISOString(), role, action, detail: clip(detail, 120) });
    if (ev.log.length > 200) ev.log.splice(0, ev.log.length - 200);
  }
  function pinState(ev, role, req) {
    if (role === 'ospite') return 'ok';
    const p = req.headers['x-pin'];
    if (!p) return 'missing';
    return safeEqual(p, ev.pins[role]) ? 'ok' : 'wrong';
  }

  function newCode() {
    for (;;) {
      let c = ''; for (const b of crypto.randomBytes(6)) c += CODE_ALPHABET[b % CODE_ALPHABET.length];
      if (!events[c]) return c;
    }
  }

  function handleUpload(req, res, ev, role) {
    const len = Number(req.headers['content-length'] || 0);
    if (len && eventBytes(ev) + len > lim.eventQuotaMb * 1048576) return err(res, 413, 'Spazio dell\'evento esaurito.');
    let bb;
    try { bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: lim.maxFileMb * 1048576, fields: 6, fieldSize: 2000 } }); }
    catch { return err(res, 400, 'Richiesta non valida.'); }
    const fields = {}; let done = false, tmpPath = null, meta = null, tooBig = false, bad = null;
    const fail = (c, m) => { if (done) return; done = true; if (tmpPath) fs.rm(tmpPath, { force: true }, () => {}); err(res, c, m); };
    bb.on('field', (k, v) => { fields[k] = v; });
    bb.on('file', (_n, stream, info) => {
      const orig = clip(path.basename(String(info.filename || '').replace(/\\/g, '/')), 200) || 'file';
      const ext = path.extname(orig).slice(1).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) { bad = 'Tipo di file non consentito: ' + (ext || 'senza estensione') + '.'; stream.resume(); return; }
      const id = crypto.randomBytes(8).toString('hex');
      const dir = path.join(uploadsDir, ev.code); fs.mkdirSync(dir, { recursive: true });
      tmpPath = path.join(dir, id + '.part');
      const out = fs.createWriteStream(tmpPath); let size = 0;
      stream.on('data', (c) => { size += c.length; if (eventBytes(ev) + size > lim.eventQuotaMb * 1048576) { tooBig = 'quota'; stream.unpipe(out); out.destroy(); stream.resume(); } });
      stream.on('limit', () => { tooBig = 'file'; });
      stream.pipe(out);
      out.on('finish', () => { meta = { id, name: orig, size }; });
      out.on('error', () => {});
    });
    bb.on('error', () => fail(400, 'Caricamento interrotto.'));
    req.on('aborted', () => { if (tmpPath) fs.rm(tmpPath, { force: true }, () => {}); });
    bb.on('close', () => setTimeout(() => {
      if (done) return;
      if (bad) return fail(415, bad);
      if (tooBig === 'file') return fail(413, 'File troppo grande (massimo ' + lim.maxFileMb + ' MB).');
      if (tooBig === 'quota') return fail(413, 'Spazio dell\'evento esaurito.');
      if (!meta) return fail(400, 'Nessun file ricevuto.');
      const final = path.join(uploadsDir, ev.code, meta.id);
      fs.renameSync(tmpPath, final); tmpPath = null; done = true;
      const kind = KINDS.includes(fields.kind) ? fields.kind : 'altro';
      const rec = { id: meta.id, kind, label: clip(fields.label, 120), name: meta.name, size: meta.size, at: new Date().toISOString() };
      ev.files.push(rec); logAdd(ev, role, 'caricato', rec.name); save();
      send(res, 201, { file: rec });
    }, 20));
    req.pipe(bb);
  }

  // caricamenti in attesa: id -> evento (l'id lo conosce solo chi ha chiesto upload-url con link e PIN giusti)
  const pending = new Map();
  setInterval(() => { for (const [k, v] of pending) if (Date.now() - v.at > 3600_000) pending.delete(k); }, 600_000).unref();
  function handlePut(req, res, id) {
    const p = pending.get(id);
    if (!p) return err(res, 404, 'Caricamento non valido o scaduto.');
    const ev = events[p.code];
    if (!ev || isExpired(ev)) return err(res, 410, 'Evento concluso.');
    const dir = path.join(uploadsDir, p.code); fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, id + '.part'), final = path.join(dir, id);
    const out = fs.createWriteStream(tmp); let size = 0, stop = null;
    const abort = (c, m) => { if (stop) return; stop = [c, m]; req.unpipe(out); out.destroy(); fs.rm(tmp, { force: true }, () => {}); err(res, c, m); req.resume(); };
    req.on('data', (c) => {
      size += c.length;
      if (size > lim.maxFileMb * 1048576) abort(413, 'File troppo grande (massimo ' + lim.maxFileMb + ' MB).');
      else if (eventBytes(ev) + size > lim.eventQuotaMb * 1048576) abort(413, 'Spazio dell\'evento esaurito.');
    });
    req.on('aborted', () => { if (!stop) { stop = [0, '']; out.destroy(); fs.rm(tmp, { force: true }, () => {}); } });
    out.on('error', () => abort(500, 'Errore di scrittura.'));
    out.on('finish', () => { if (stop) return; fs.renameSync(tmp, final); pending.delete(id); send(res, 200, { ok: true }); });
    req.pipe(out);
  }

  // ---- calendario ----
  const ICAL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s?#]+\/basic\.ics$/;
  const CAL_STALE_MS = 15 * 60_000;
  async function calSync(url) {
    const prev = cfg.icalCache || {};
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error('Google ha risposto ' + r.status + ". L'indirizzo iCal potrebbe essere stato rigenerato.");
      const text = await r.text();
      if (!text.includes('BEGIN:VCALENDAR')) throw new Error("L'indirizzo non è un calendario iCal.");
      const now = Date.now();
      // ricostruire la copia a ogni giro elimina da sola gli impegni passati (si tengono solo gli ultimi 3 giorni)
      const evs = parseIcs(ICAL, text, new Date(now - 3 * 86400_000), new Date(now + 120 * 86400_000));
      const cache = { syncedAt: new Date().toISOString(), events: evs, error: '' };
      if (cfg.icalUrl === url) { cfg.icalCache = cache; saveCfg(); }
      return cache;
    } catch (e) {
      const cache = { syncedAt: prev.syncedAt || '', events: prev.events || [], error: e.message || 'Lettura non riuscita.' };
      if (cfg.icalUrl === url) { cfg.icalCache = cache; saveCfg(); }
      return cache;
    }
  }
  async function calState(force) {
    if (!cfg.icalUrl) return { connected: false, events: [], overlaps: {}, syncedAt: '', error: '' };
    let cache = cfg.icalCache || {};
    if (force || !cache.syncedAt || Date.now() - Date.parse(cache.syncedAt) > CAL_STALE_MS) cache = await calSync(cfg.icalUrl);
    return { connected: true, events: cache.events || [], overlaps: overlaps(cache.events || []), syncedAt: cache.syncedAt || '', error: cache.error || '' };
  }

  async function api(req, res, url) {
    const ip = ipOf(req);
    // area riservata a noi: elenco e creazione eventi, solo con il PIN di amministrazione
    const adminGate = () => {
      if (!adminPin && !cfg.pinHash) { err(res, 503, 'Area riservata non attiva: manca ADMIN_PIN sul server.'); return false; }
      if (blocked(ip)) { err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.'); return false; }
      if (!pinOk(req.headers['x-admin-pin'])) { noteFail(ip); err(res, 401, 'PIN non corretto.'); return false; }
      return true;
    };
    if (url.pathname === '/api/settings') { // impostazioni: solo per noi
      if (!adminGate()) return;
      if (req.method === 'PUT') {
        const b = await readJson(req);
        const L = b.limits && typeof b.limits === 'object' ? b.limits : {};
        const ranges = { maxFileMb: [1, 20480], eventQuotaMb: [1, 102400], retentionDays: [1, 365] };
        for (const k of Object.keys(ranges)) if (k in L) {
          const v = Number(L[k]);
          if (!Number.isInteger(v) || v < ranges[k][0] || v > ranges[k][1]) return err(res, 400, 'Valore non valido per ' + k + '.');
          lim[k] = v; (cfg.limits ||= {})[k] = v;
        }
        if ('newPin' in b) {
          const np = String(b.newPin || '');
          if (np.length < 6 || np.length > 40) return err(res, 400, 'Il nuovo PIN deve avere da 6 a 40 caratteri.');
          cfg.pinHash = hashPin(np);
        }
        saveCfg();
      } else if (req.method !== 'GET') return err(res, 405, 'Metodo non consentito.');
      let disk = null; try { const st = fs.statfsSync(dataDir); disk = { freeBytes: st.bavail * st.bsize, totalBytes: st.blocks * st.bsize }; } catch { /* non disponibile */ }
      const usedBytes = Object.values(events).reduce((n, e) => n + eventBytes(e), 0);
      return send(res, 200, { limits: { ...lim }, pinFromHub: !!cfg.pinHash, disk, usedBytes, calendar: !!cfg.icalUrl });
    }
    if (url.pathname === '/api/calendar') { // calendario: copia di sola lettura di Google Calendar. L'indirizzo segreto resta qui.
      if (!adminGate()) return;
      if (req.method === 'GET') return send(res, 200, await calState(url.searchParams.get('refresh') === '1'));
      if (req.method === 'PUT') {
        const b = await readJson(req); const u = String(b.url || '').trim();
        if (!ICAL_RE.test(u)) return err(res, 400, "Serve l'indirizzo segreto in formato iCal di Google Calendar (finisce con basic.ics).");
        const first = await calSync(u);
        if (first.error) return err(res, 400, first.error);
        cfg.icalUrl = u; cfg.icalCache = first; saveCfg();
        return send(res, 200, await calState(false));
      }
      if (req.method === 'DELETE') { delete cfg.icalUrl; delete cfg.icalCache; saveCfg(); return send(res, 200, { ok: true }); }
      return err(res, 405, 'Metodo non consentito.');
    }
    if (url.pathname === '/api/technicians') { // rubrica tecnici: solo per noi
      if (!adminGate()) return;
      if (req.method === 'GET') return send(res, 200, { technicians });
      if (req.method === 'PUT') { const b = await readJson(req); technicians = cleanTechs(b.technicians); saveNow(); return send(res, 200, { technicians }); }
      return err(res, 405, 'Metodo non consentito.');
    }
    const ce = /^\/api\/events\/([A-Z0-9]+)$/.exec(url.pathname);
    if (ce && req.method === 'PUT') { // contatti dell'evento: solo per noi
      if (!adminGate()) return;
      const target = events[ce[1]]; if (!target) return err(res, 404, 'Evento non trovato.');
      const b = await readJson(req);
      target.contacts = cleanContacts(b.contacts); saveNow();
      return send(res, 200, { contacts: target.contacts });
    }
    if (url.pathname === '/api/events' && (req.method === 'POST' || req.method === 'GET')) {
      if (!adminGate()) return;
      if (req.method === 'GET') {
        const list = Object.values(events).map((e) => ({
          code: e.code, name: e.name, date: e.date, venue: e.venue, files: e.files.length, expiresAt: e.expiresAt, purged: !!e.purged,
          createdAt: e.createdAt, links: e.tokens, pins: e.pins, contacts: e.contacts || [], info: { ...INFO_DEFAULT, ...e.info },
        })).sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
        return send(res, 200, { events: list });
      }
      const b = await readJson(req);
      const code = newCode();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
      events[code] = {
        code, name: clip(b.name, 120) || 'Evento senza nome', date, venue: clip(b.venue, 160),
        program: '', info: { ...INFO_DEFAULT }, timerUrl: '',
        tokens: { agenzia: tok(), tecnico: tok(), ospite: tok() }, pins: { agenzia: pin6(), tecnico: pin6() }, files: [], log: [], contacts: [],
        createdAt: new Date().toISOString(), expiresAt: addDays(date || today(), date ? lim.retentionDays : 60), purged: false,
      };
      saveNow();
      return send(res, 201, { code, links: events[code].tokens, pins: events[code].pins, expiresAt: events[code].expiresAt });
    }
    // centro slide: i PC "slave" mandano i file al server, il PC "master" li scarica nella sua cartella. Solo per noi (PIN di amministrazione).
    const sm = /^\/api\/events\/([A-Z0-9]+)\/slides(?:\/(upload-url|done|[a-f0-9]{16}))?(?:\/(delivered))?$/.exec(url.pathname);
    if (sm) {
      if (!adminGate()) return;
      const sev = events[sm[1]]; if (!sev) return err(res, 404, 'Evento non trovato.');
      if (isExpired(sev)) return err(res, 410, 'Evento concluso.');
      sev.slides = sev.slides || [];
      const what = sm[2], sub = sm[3];
      if (!what && req.method === 'GET') return send(res, 200, { slides: sev.slides });
      if (what === 'upload-url' && req.method === 'POST') {
        const b = await readJson(req);
        const name = clip(path.basename(String(b.name || '').replace(/\\/g, '/')), 200) || 'file';
        const ext = path.extname(name).slice(1).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) return err(res, 415, 'Tipo di file non consentito: ' + (ext || 'senza estensione') + '.');
        const size = Number(b.size) || 0;
        if (size > lim.maxFileMb * 1048576) return err(res, 413, 'File troppo grande (massimo ' + lim.maxFileMb + ' MB).');
        if (eventBytes(sev) + size > lim.eventQuotaMb * 1048576) return err(res, 413, 'Spazio dell\'evento esaurito.');
        const id = crypto.randomBytes(8).toString('hex');
        pending.set(id, { code: sev.code, at: Date.now() });
        return send(res, 200, { id, url: '/api/put/' + id });
      }
      if (what === 'done' && req.method === 'POST') {
        const b = await readJson(req);
        if (!/^[a-f0-9]{16}$/.test(b.id || '')) return err(res, 400, 'Richiesta non valida.');
        if (sev.slides.some((x) => x.id === b.id)) return send(res, 200, { ok: true });
        const name = clip(path.basename(String(b.name || '').replace(/\\/g, '/')), 200) || 'file';
        if (!ALLOWED_EXT.has(path.extname(name).slice(1).toLowerCase())) return err(res, 415, 'Tipo di file non consentito.');
        let st; try { st = fs.statSync(path.join(uploadsDir, sev.code, b.id)); } catch { return err(res, 400, 'Il file non è arrivato.'); }
        const rec = { id: b.id, name, size: st.size, folder: cleanFolder(b.folder), from: clip(b.from, 40).trim() || 'PC', at: new Date().toISOString(), deliveredAt: '' };
        sev.slides.push(rec); logAdd(sev, 'service', 'slide inviata', rec.name); save();
        return send(res, 201, { slide: rec });
      }
      if (what && /^[a-f0-9]{16}$/.test(what)) {
        const i = sev.slides.findIndex((x) => x.id === what);
        if (i < 0) return err(res, 404, 'File non trovato.');
        const rec = sev.slides[i], p = path.join(uploadsDir, sev.code, rec.id);
        if (sub === 'delivered' && req.method === 'POST') { rec.deliveredAt = new Date().toISOString(); save(); return send(res, 200, { slide: rec }); }
        if (!sub && req.method === 'DELETE') { fs.rm(p, { force: true }, () => {}); sev.slides.splice(i, 1); save(); return send(res, 200, { ok: true }); }
        if (!sub && req.method === 'GET') {
          if (!fs.existsSync(p)) return err(res, 404, 'File non trovato.');
          res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': rec.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
          return fs.createReadStream(p).pipe(res);
        }
      }
      return err(res, 404, 'Non trovato.');
    }
    const pm = /^\/api\/put\/([a-f0-9]{16})$/.exec(url.pathname);
    if (pm && req.method === 'PUT') return handlePut(req, res, pm[1]);
    const m = /^\/api\/e\/([A-Z0-9]+)(?:\/(.*))?$/.exec(url.pathname);
    if (!m || !CODE_RE.test(m[1])) return err(res, 404, 'Non trovato.');
    if (blocked(ip)) return err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.');
    const ev = events[m[1]]; const role = ev ? roleOf(ev, req) : null;
    if (!ev || !role) { noteFail(ip); return err(res, 401, 'Link non valido o scaduto.'); }
    const ps = pinState(ev, role, req);
    if (ps === 'missing') return send(res, 401, { error: 'Serve il PIN.', needPin: true });
    if (ps === 'wrong') { noteFail(ip); return send(res, 401, { error: 'PIN non corretto.', needPin: true }); }
    if (isExpired(ev)) { if (!ev.purged) purge(ev); return err(res, 410, 'Evento concluso: i materiali sono stati cancellati e il link non è più attivo.'); }
    const rest = m[2] || '';

    if (rest === '' && req.method === 'GET') {
      if (req.headers['x-open'] === '1') { logAdd(ev, role, 'apertura'); save(); }
      return send(res, 200, publicEvent(ev, role));
    }
    if (rest === 'program-file' && req.method === 'GET') {
      const rec = ev.files.find((f) => f.kind === 'programma'); const p = rec && path.join(uploadsDir, ev.code, rec.id);
      if (!rec || !fs.existsSync(p)) return err(res, 404, 'Nessun file del programma.');
      const ext = path.extname(rec.name).slice(1).toLowerCase(); const type = PROG_TYPES[ext];
      logAdd(ev, role, 'programma aperto', rec.name); save();
      res.writeHead(200, {
        'content-type': type || 'application/octet-stream', 'content-length': rec.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox', 'content-disposition': `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(rec.name)}`,
      });
      return fs.createReadStream(p).pipe(res);
    }
    if (!EDIT_ROLES.has(role)) return err(res, 403, 'Questo link è in sola lettura.');

    if (rest === '' && req.method === 'PUT') {
      const b = await readJson(req);
      if ('name' in b) ev.name = clip(b.name, 120) || ev.name;
      if ('date' in b) ev.date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
      if ('venue' in b) ev.venue = clip(b.venue, 160);
      if ('program' in b) ev.program = clip(b.program, 20000);
      if (role === 'tecnico' && /^\d{4}-\d{2}-\d{2}$/.test(b.expiresAt || '')) { ev.expiresAt = b.expiresAt; logAdd(ev, role, 'scadenza', b.expiresAt); }
      if ('timerUrl' in b) ev.timerUrl = /^https?:\/\//.test(b.timerUrl || '') ? clip(b.timerUrl, 300) : '';
      if (b.info && typeof b.info === 'object') for (const k of Object.keys(INFO_DEFAULT)) if (k in b.info) ev.info[k] = k === 'mappa' && b.info[k] && !/^https?:\/\//.test(String(b.info[k]).trim()) ? '' : clip(String(b.info[k]).trim(), k === 'note' ? 2000 : k === 'mappa' ? 400 : 160);
      save();
      return send(res, 200, publicEvent(ev, role));
    }
    if (rest === 'rotate' && req.method === 'POST') {
      const b = await readJson(req);
      const allowed = role === 'tecnico' ? ['ospite', 'agenzia'] : ['ospite'];
      if (!allowed.includes(b.role)) return err(res, 403, 'Non puoi rigenerare questo link.');
      ev.tokens[b.role] = tok();
      let pin; if (b.role === 'agenzia') { pin = pin6(); ev.pins.agenzia = pin; }
      logAdd(ev, role, 'link rigenerato', b.role); save();
      return send(res, 200, { ...publicEvent(ev, role), newPin: pin });
    }
    if (rest === 'upload' && req.method === 'POST') return handleUpload(req, res, ev, role);
    // caricamento in due passi, come sulla versione Supabase: prima si chiede un indirizzo, poi si invia il file, poi si conferma
    if (rest === 'upload-url' && req.method === 'POST') {
      const b = await readJson(req);
      const name = clip(path.basename(String(b.name || '').replace(/\\/g, '/')), 200) || 'file';
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) return err(res, 415, 'Tipo di file non consentito: ' + (ext || 'senza estensione') + '.');
      if (b.kind === 'programma' && !(ext in PROG_TYPES)) return err(res, 415, 'Per il programma servono un PDF, una foto o un documento Word.');
      const size = Number(b.size) || 0;
      if (size > lim.maxFileMb * 1048576) return err(res, 413, 'File troppo grande (massimo ' + lim.maxFileMb + ' MB).');
      if (eventBytes(ev) + size > lim.eventQuotaMb * 1048576) return err(res, 413, 'Spazio dell\'evento esaurito.');
      const id = crypto.randomBytes(8).toString('hex');
      pending.set(id, { code: ev.code, at: Date.now() });
      return send(res, 200, { id, url: '/api/put/' + id });
    }
    if (rest === 'upload-done' && req.method === 'POST') {
      const b = await readJson(req);
      if (!/^[a-f0-9]{16}$/.test(b.id || '')) return err(res, 400, 'Richiesta non valida.');
      if (ev.files.some((x) => x.id === b.id)) return send(res, 200, { ok: true });
      const name = clip(path.basename(String(b.name || '').replace(/\\/g, '/')), 200) || 'file';
      if (!ALLOWED_EXT.has(path.extname(name).slice(1).toLowerCase())) return err(res, 415, 'Tipo di file non consentito.');
      const fp = path.join(uploadsDir, ev.code, b.id);
      let st; try { st = fs.statSync(fp); } catch { return err(res, 400, 'Il file non è arrivato.'); }
      const kind = KINDS.includes(b.kind) ? b.kind : 'altro';
      if (kind === 'programma') {
        if (!(path.extname(name).slice(1).toLowerCase() in PROG_TYPES)) { fs.rm(fp, { force: true }, () => {}); return err(res, 415, 'Per il programma servono un PDF, una foto o un documento Word.'); }
        for (const old of ev.files.filter((f) => f.kind === 'programma')) fs.rm(path.join(uploadsDir, ev.code, old.id), { force: true }, () => {});
        ev.files = ev.files.filter((f) => f.kind !== 'programma');
      }
      const rec = { id: b.id, kind, label: clip(b.label, 120), name, size: st.size, at: new Date().toISOString() };
      ev.files.push(rec); logAdd(ev, role, kind === 'programma' ? 'programma caricato' : 'caricato', rec.name); save();
      return send(res, 201, { file: rec });
    }
    const f = /^files\/([a-f0-9]{16})$/.exec(rest);
    if (f) {
      const i = ev.files.findIndex((x) => x.id === f[1]);
      if (i < 0) return err(res, 404, 'File non trovato.');
      const rec = ev.files[i]; const p = path.join(uploadsDir, ev.code, rec.id);
      if (req.method === 'DELETE') { fs.rm(p, { force: true }, () => {}); ev.files.splice(i, 1); logAdd(ev, role, 'eliminato', rec.name); save(); return send(res, 200, { ok: true }); }
      if (req.method === 'GET') {
        if (!fs.existsSync(p)) return err(res, 404, 'File non trovato.');
        logAdd(ev, role, 'scaricato', rec.name); save();
        res.writeHead(200, {
          'content-type': 'application/octet-stream', 'content-length': rec.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rec.name)}`,
        });
        return fs.createReadStream(p).pipe(res);
      }
    }
    return err(res, 404, 'Non trovato.');
  }

  function serveStatic(req, res, url) {
    let p = url.pathname;
    const em = /^\/e\/([A-Za-z0-9]+)\/?$/.exec(p);
    if (em) { res.writeHead(302, { location: '/e.html?c=' + em[1].toUpperCase() }); return res.end(); }
    else if (p === '/nuovo') { res.writeHead(302, { location: '/#eventi' }); return res.end(); }
    else if (p === '/') p = '/index.html';
    else if (p.endsWith('/')) p += 'index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, p));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return err(res, 403, 'Vietato.');
    fs.readFile(file, (e, buf) => {
      if (e) return err(res, 404, 'Non trovato.');
      send(res, 200, buf, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': p.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    // gli strumenti in /tools/ sono pagine singole nostre (script in linea, video locali, worker): regole più larghe solo lì
    res.setHeader('content-security-policy', (req.url || '').startsWith('/tools/')
      ? "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'"
      : "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src blob:; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else err(res, 405, 'Metodo non consentito.');
    } catch (e) { if (!res.headersSent) err(res, 400, e.message || 'Richiesta non valida.'); else res.end(); }
  });

  return {
    server, events,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port))),
    close: () => new Promise((resolve) => { saveNow(); server.close(() => resolve()); server.closeAllConnections?.(); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const hub = createHubServer({ port });
  hub.listen().then((p) => {
    console.log(`Hub Evento acceso su http://localhost:${p}`);
    if (!process.env.ADMIN_PIN) console.log('Attenzione: ADMIN_PIN non impostato, la creazione di nuovi eventi è disattivata.');
  });
}
