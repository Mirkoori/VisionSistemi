// server.js — Hub Evento. Una pagina per evento, con tre tipi di accesso (link con chiave):
//   agenzia  → modifica tutto, carica e scarica i materiali
//   tecnico  → come l'agenzia (siamo noi)
//   ospite   → sola lettura: programma e informazioni, per i relatori
// Nessun framework: solo Node e busboy per i caricamenti.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createAuth } from './auth.js';
import { appsFor, eventApps, SERVICE_IDS, APPS, CATEGORIES, SHOWCASE_DEFAULTS } from './apps.js';
import { fileURLToPath } from 'node:url';
import busboy from 'busboy';
import { unzipSync } from 'fflate';
import ICAL from 'ical.js';
import { parseIcs, overlaps } from './calendar.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.htm': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.map': 'application/json',
};
// file consentiti dentro un'app caricata (solo contenuti web: niente programmi eseguibili del server)
const APP_EXT = new Set(['html', 'htm', 'js', 'mjs', 'css', 'json', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'mp3', 'wav', 'ogg', 'mp4', 'webm', 'wasm', 'task', 'tflite', 'txt', 'md', 'xml', 'map', 'webmanifest']);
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
  trustProxy = process.env.TRUST_PROXY === '1', cookieDomain = process.env.COOKIE_DOMAIN || '', backupDir = process.env.BACKUP_DIR || '/opt/hub-vision-backup', retentionDays = Number(process.env.RETENTION_DAYS) || 30,
} = {}) {
  const uploadsDir = path.join(dataDir, 'uploads');
  const dataFile = path.join(dataDir, 'events.json');
  const sftpDir = path.join(dataDir, 'sftp'); // cartelle leggibili per evento (accesso SFTP): file con il loro nome vero
  const appsDir = path.join(dataDir, 'apps'); // app caricate dallo staff da Impostazioni: una cartella per app
  const appsFile = path.join(dataDir, 'apps.json');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(sftpDir, { recursive: true });
  fs.mkdirSync(appsDir, { recursive: true });
  let custom = [];
  try { custom = JSON.parse(fs.readFileSync(appsFile, 'utf8')); if (!Array.isArray(custom)) custom = []; } catch { custom = []; }
  const saveCustom = () => { const t = appsFile + '.tmp'; fs.writeFileSync(t, JSON.stringify(custom), { mode: 0o600 }); fs.renameSync(t, appsFile); };
  const customList = () => custom.map((a) => ({ id: a.id, name: a.name, note: a.note, url: '/u/' + a.id + '/', access: a.access, category: a.category, custom: true, size: a.size, at: a.at }));
  const serviceIds = () => [...SERVICE_IDS, ...custom.filter((a) => a.access === 'servizio').map((a) => a.id)];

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

  const auth = createAuth({ dataDir });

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
      programFile: pf ? { id: pf.id, name: pf.name, size: pf.size, at: pf.at } : null, apps: eventApps(ev.services, customList()).map((a) => ({ ...a, launch: canLaunch(a.id) })) };
    if (EDIT_ROLES.has(role)) {
      base.files = ev.files.map(({ id, kind, label, name, size, at }) => ({ id, kind, label, name, size, at }));
      base.usedBytes = eventBytes(ev); base.quotaBytes = lim.eventQuotaMb * 1048576; base.maxFileBytes = lim.maxFileMb * 1048576;
      base.links = { ospite: ev.tokens.ospite, agenzia: ev.tokens.agenzia, ...(role === 'tecnico' ? { tecnico: ev.tokens.tecnico } : {}) };
      base.expiresAt = ev.expiresAt; base.log = ev.log.slice(-15).reverse();
      if (role === 'tecnico') base.sftp = { folder: ev.code, last: lastScan.get(ev.code) || null };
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
    fs.rm(path.join(sftpDir, ev.code), { recursive: true, force: true }, () => {});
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
      ev.files.push(rec); logAdd(ev, role, 'caricato', rec.name); save(); mirror(ev, rec);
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


  // ---- cartella SFTP per evento: specchio leggibile dei materiali + importazione dei file messi a mano ----
  // I file veri stanno in uploads/CODICE/<id>. In sftp/CODICE/<Tipo>/ ce n'è un collegamento fisico (hard link) col nome vero:
  // non occupa spazio doppio, si scarica da WinSCP/FileZilla e, se ne metti uno nuovo, il server lo importa nell'evento.
  const KIND_DIR = { presentazioni: 'Presentazioni', video: 'Video', musiche: 'Musiche', tappo: 'Tappo', altro: 'Altro', programma: 'Programma' };
  const DIR_KIND = { presentazioni: 'presentazioni', video: 'video', musiche: 'musiche', tappo: 'tappo', altro: 'altro' };
  const dropDir = (ev) => path.join(sftpDir, ev.code);
  function ensureDrop(ev) { for (const d of ['Presentazioni', 'Video', 'Musiche', 'Tappo', 'Altro']) fs.mkdirSync(path.join(dropDir(ev), d), { recursive: true, mode: 0o775 }); }
  function walk(dir, cb, depth = 0) {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      const full = path.join(dir, d.name); let st; try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) continue; // mai seguire collegamenti simbolici
      if (st.isDirectory()) { if (depth < 3) walk(full, cb, depth + 1); } else if (st.isFile()) cb(full, st);
    }
  }
  function uniqueIn(dir, name) {
    const ext = path.extname(name), base = name.slice(0, name.length - ext.length); let n = name, i = 2;
    while (fs.existsSync(path.join(dir, n))) n = base + ' (' + i++ + ')' + ext;
    return n;
  }
  function mirror(ev, rec) {
    try {
      const dir = path.join(dropDir(ev), KIND_DIR[rec.kind] || 'Altro'); fs.mkdirSync(dir, { recursive: true, mode: 0o775 });
      const src = path.join(uploadsDir, ev.code, rec.id), dst = path.join(dir, uniqueIn(dir, rec.name));
      fs.link(src, dst, (e) => { if (e) fs.copyFile(src, dst, () => {}); });
    } catch {}
  }
  function unmirror(ev, upPath) {
    try { const ino = fs.statSync(upPath).ino; walk(dropDir(ev), (f, st) => { if (st.ino === ino) fs.rmSync(f, { force: true }); }); } catch {}
  }
  const seenDrop = new Map(), lastScan = new Map();
  function importScan(ev) {
    const out = { imported: 0, waiting: 0, skipped: [], at: new Date().toISOString() };
    if (ev.purged || isExpired(ev)) return out;
    ensureDrop(ev);
    const known = new Set();
    for (const f of ev.files) { try { known.add(fs.statSync(path.join(uploadsDir, ev.code, f.id)).ino); } catch {} }
    const now = Date.now(), visited = new Set();
    walk(dropDir(ev), (full, st) => {
      const name = path.basename(full), rel = path.relative(dropDir(ev), full), key = ev.code + '/' + rel;
      if (known.has(st.ino) || /^\.|~$|\.(part|filepart|partial|tmp|crdownload)$/i.test(name)) return;
      if (ev.files.some((f) => f.name === name && f.size === st.size)) return; // stesso file già presente (es. copia)
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) { out.skipped.push({ name: rel, reason: 'tipo di file non consentito' }); return; }
      visited.add(key);
      const prev = seenDrop.get(key); seenDrop.set(key, { size: st.size, mtimeMs: st.mtimeMs });
      // si importa solo un file fermo: stessa dimensione e data al giro precedente e nessuna scrittura da almeno 20 secondi
      if (!prev || prev.size !== st.size || prev.mtimeMs !== st.mtimeMs || now - st.mtimeMs < 20_000) { out.waiting++; return; }
      if (st.size > lim.maxFileMb * 1048576) { out.skipped.push({ name: rel, reason: 'più grande del limite (' + lim.maxFileMb + ' MB)' }); return; }
      if (eventBytes(ev) + st.size > lim.eventQuotaMb * 1048576) { out.skipped.push({ name: rel, reason: 'spazio dell\'evento esaurito' }); return; }
      const id = crypto.randomBytes(8).toString('hex'), dst = path.join(uploadsDir, ev.code, id);
      try { fs.mkdirSync(path.dirname(dst), { recursive: true }); try { fs.linkSync(full, dst); } catch { fs.copyFileSync(full, dst); } }
      catch { out.skipped.push({ name: rel, reason: 'copia non riuscita' }); return; }
      const kind = DIR_KIND[rel.split(path.sep)[0].toLowerCase()] || 'altro';
      ev.files.push({ id, kind, label: '', name: clip(name, 200), size: st.size, at: new Date().toISOString() });
      logAdd(ev, 'service', 'importato da SFTP', name); known.add(st.ino); out.imported++;
    });
    for (const k of [...seenDrop.keys()]) if (k.startsWith(ev.code + '/') && !visited.has(k)) seenDrop.delete(k);
    if (out.imported) save();
    lastScan.set(ev.code, out);
    return out;
  }
  function scanAll() { for (const ev of Object.values(events)) { try { importScan(ev); } catch {} } }
  const scanner = setInterval(scanAll, 30_000); scanner.unref();
  // all'avvio: gli eventi già esistenti (o migrati) ricevono la loro cartella con i nomi veri
  for (const ev of Object.values(events)) {
    if (ev.purged || isExpired(ev)) continue;
    try {
      ensureDrop(ev); const have = new Set(); walk(dropDir(ev), (f, st) => have.add(st.ino));
      for (const f of ev.files) { try { if (!have.has(fs.statSync(path.join(uploadsDir, ev.code, f.id)).ino)) mirror(ev, f); } catch {} }
    } catch {}
  }

  // ---- scarico: indirizzo a uso singolo (il browser scarica direttamente su disco, anche file da GB) ----
  const tickets = new Map();
  setInterval(() => { for (const [k, v] of tickets) if (Date.now() - v.at > 120_000) tickets.delete(k); }, 60_000).unref();
  const crcOf = zlib.crc32 || (() => { const T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } return (buf, prev = 0) => { let c = ~prev >>> 0; for (let i = 0; i < buf.length; i++) c = T[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return ~c >>> 0; }; })();
  // ZIP senza compressione (audio e video sono già compressi) in streaming, sempre zip64: nessun limite di 4 GB
  async function streamZip(res, entries) {
    let offset = 0;
    const w = (buf) => new Promise((resolve, reject) => {
      if (res.destroyed) return reject(new Error('chiuso'));
      offset += buf.length;
      if (res.write(buf)) return resolve();
      const ok = () => { res.off('close', bad); resolve(); }, bad = () => { res.off('drain', ok); reject(new Error('chiuso')); };
      res.once('drain', ok); res.once('close', bad);
    });
    const cd = [];
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8'), d = new Date(e.at), y = Math.max(1980, d.getUTCFullYear());
      const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), date = ((y - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
      const lho = offset, h = Buffer.alloc(30 + name.length + 20);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(45, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12);
      h.writeUInt32LE(0, 14); h.writeUInt32LE(0xFFFFFFFF, 18); h.writeUInt32LE(0xFFFFFFFF, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(20, 28);
      name.copy(h, 30); const x = 30 + name.length; h.writeUInt16LE(1, x); h.writeUInt16LE(16, x + 2); h.writeBigUInt64LE(BigInt(e.size), x + 4); h.writeBigUInt64LE(BigInt(e.size), x + 12);
      await w(h);
      let crc = 0, n = 0;
      for await (const chunk of fs.createReadStream(e.path)) { crc = crcOf(chunk, crc); n += chunk.length; await w(chunk); }
      const dd = Buffer.alloc(24); dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc >>> 0, 4); dd.writeBigUInt64LE(BigInt(n), 8); dd.writeBigUInt64LE(BigInt(n), 16);
      await w(dd);
      cd.push({ name, time, date, crc: crc >>> 0, n, lho });
    }
    const cdStart = offset;
    for (const c of cd) {
      const b = Buffer.alloc(46 + c.name.length + 28);
      b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE((3 << 8) | 45, 4); b.writeUInt16LE(45, 6); b.writeUInt16LE(0x0808, 8); b.writeUInt16LE(0, 10);
      b.writeUInt16LE(c.time, 12); b.writeUInt16LE(c.date, 14); b.writeUInt32LE(c.crc, 16); b.writeUInt32LE(0xFFFFFFFF, 20); b.writeUInt32LE(0xFFFFFFFF, 24);
      b.writeUInt16LE(c.name.length, 28); b.writeUInt16LE(28, 30); b.writeUInt32LE(33188 * 65536, 38); b.writeUInt32LE(0xFFFFFFFF, 42);
      c.name.copy(b, 46); const x = 46 + c.name.length; b.writeUInt16LE(1, x); b.writeUInt16LE(24, x + 2);
      b.writeBigUInt64LE(BigInt(c.n), x + 4); b.writeBigUInt64LE(BigInt(c.n), x + 12); b.writeBigUInt64LE(BigInt(c.lho), x + 20);
      await w(b);
    }
    const z64 = offset, cdSize = z64 - cdStart, t = Buffer.alloc(56 + 20 + 22);
    t.writeUInt32LE(0x06064b50, 0); t.writeBigUInt64LE(44n, 4); t.writeUInt16LE(45, 12); t.writeUInt16LE(45, 14); t.writeUInt32LE(0, 16); t.writeUInt32LE(0, 20);
    t.writeBigUInt64LE(BigInt(cd.length), 24); t.writeBigUInt64LE(BigInt(cd.length), 32); t.writeBigUInt64LE(BigInt(cdSize), 40); t.writeBigUInt64LE(BigInt(cdStart), 48);
    t.writeUInt32LE(0x07064b50, 56); t.writeUInt32LE(0, 60); t.writeBigUInt64LE(BigInt(z64), 64); t.writeUInt32LE(1, 72);
    t.writeUInt32LE(0x06054b50, 76); t.writeUInt16LE(0, 80); t.writeUInt16LE(0, 82); t.writeUInt16LE(cd.length > 0xFFFE ? 0xFFFF : cd.length, 84); t.writeUInt16LE(cd.length > 0xFFFE ? 0xFFFF : cd.length, 86);
    t.writeUInt32LE(0xFFFFFFFF, 88); t.writeUInt32LE(0xFFFFFFFF, 92); t.writeUInt16LE(0, 96);
    await w(t); res.end();
  }
  function zipEntries(ev) {
    const used = new Set(), out = [];
    for (const f of ev.files) {
      const p = path.join(uploadsDir, ev.code, f.id); if (!fs.existsSync(p)) continue;
      const dir = KIND_DIR[f.kind] || 'Altro', ext = path.extname(f.name), base = f.name.slice(0, f.name.length - ext.length);
      let n = dir + '/' + f.name, i = 2; while (used.has(n.toLowerCase())) n = dir + '/' + base + ' (' + i++ + ')' + ext;
      used.add(n.toLowerCase()); out.push({ name: n, path: p, size: f.size, at: f.at });
    }
    return out;
  }
  function handleDl(req, res, id) {
    const t = tickets.get(id); tickets.delete(id);
    if (!t || Date.now() - t.at > 120_000) return err(res, 404, 'Scarico scaduto: riprova dal portale.');
    const ev = events[t.code]; if (!ev || isExpired(ev)) return err(res, 410, 'Evento concluso.');
    if (t.file) {
      const rec = ev.files.find((x) => x.id === t.file), p = rec && path.join(uploadsDir, ev.code, rec.id);
      if (!rec || !fs.existsSync(p)) return err(res, 404, 'File non trovato.');
      logAdd(ev, t.role, 'scaricato', rec.name); save();
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': rec.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rec.name)}` });
      return fs.createReadStream(p).pipe(res);
    }
    const entries = zipEntries(ev); if (!entries.length) return err(res, 404, 'Nessun file da scaricare.');
    logAdd(ev, t.role, 'scaricato tutto (zip)', entries.length + ' file'); save();
    const zname = (ev.name.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 60) || 'evento') + ' - ' + ev.code + '.zip';
    res.writeHead(200, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(zname)}` });
    streamZip(res, entries).catch(() => res.destroy());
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

  // ---- accessi dello staff ----
  const isSecure = (req) => !!req.socket.encrypted || (trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
  const cookieOf = (req, tok, maxAge) => `${auth.cookieName}=${tok}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cookieDomain && /^[a-z0-9.-]+$/i.test(cookieDomain) ? '; Domain=' + cookieDomain : ''}${isSecure(req) ? '; Secure' : ''}`;
  async function authApi(req, res, url, ip, adminGate) {
    const sub = url.pathname.slice('/api/auth/'.length).replace(/\/$/, '');
    const post = req.method === 'POST';
    if (sub === 'check' && req.method === 'GET') { // lo usa nginx (auth_request) per chiudere le app non gratuite: 204 se c'è un accesso staff valido, altrimenti 401
      const okAccess = !!auth.fromReq(req) || evAllows(req, appIdOfPath(req.headers['x-original-uri'])); // staff, oppure l'accesso dell'evento per quell'app
      res.writeHead(okAccess ? 204 : 401, { 'cache-control': 'no-store' }); return res.end();
    }
    if (sub === 'me' && req.method === 'GET') {
      const a = auth.fromReq(req);
      return send(res, 200, { accounts: auth.hasAccounts(), user: a ? { user: a.user, name: a.name } : null });
    }
    if (sub === 'login' && post) {
      if (blocked(ip)) return err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.');
      const b = await readJson(req); const r = auth.login(b.user, b.password);
      if (r.error === 'locked') { auth.log(`${ip} accesso bloccato (troppi tentativi) utente=${clip(b.user, 32)}`); return send(res, 429, { error: `Troppi tentativi. Riprova tra ${r.wait} minuti.` }); }
      if (r.error) { noteFail(ip); auth.log(`${ip} password errata utente=${clip(b.user, 32)}`); return err(res, 401, 'Nome utente o password non corretti.'); }
      return send(res, 200, r);
    }
    if (sub === 'totp' && post) {
      if (blocked(ip)) return err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.');
      const b = await readJson(req); const r = auth.verify(String(b.pending || ''), b.code);
      if (r.error === 'expired') return send(res, 401, { error: 'Accesso scaduto: ricomincia.', restart: true });
      if (r.error === 'locked') return send(res, 429, { error: `Troppi tentativi. Riprova tra ${r.wait} minuti.` });
      if (r.error) { noteFail(ip); auth.log(`${ip} codice errato utente=${r.user}`); return err(res, 401, 'Codice non corretto.'); }
      auth.log(`${ip} accesso riuscito utente=${r.account.user}${r.usedRecovery ? ' (codice di recupero)' : ''}${r.recovery ? ' (verifica in due passaggi attivata)' : ''}`);
      return send(res, 200, { user: { user: r.account.user, name: r.account.name }, recovery: r.recovery, recoveryLeft: r.account.recoveryLeft, usedRecovery: r.usedRecovery },
        { 'set-cookie': cookieOf(req, r.token, 7 * 86400) });
    }
    if (sub === 'logout' && post) {
      const a = auth.fromReq(req); auth.logout(req); if (a) auth.log(`${ip} uscita utente=${a.user}`);
      return send(res, 200, { ok: true }, { 'set-cookie': cookieOf(req, '', 0) });
    }
    // da qui in poi serve essere dentro (la prima volta, senza account, vale il PIN di amministrazione)
    if (!adminGate()) return;
    const who = req.staff ? req.staff.user : 'PIN';
    if (sub === 'activity' && req.method === 'GET') return send(res, 200, req.staff ? auth.activity(req) : { log: [], sessions: [] });
    if (sub === 'sessions/revoke' && post) { // "esci da tutti i dispositivi": chiude ogni sessione di questo account
      if (!req.staff) return err(res, 400, 'Entra con il tuo account.');
      auth.revokeAll(req.staff.id); auth.log(`${ip} sessioni chiuse utente=${req.staff.user}`);
      return send(res, 200, { ok: true }, { 'set-cookie': cookieOf(req, '', 0) });
    }
    if (sub === 'accounts' && req.method === 'GET') return send(res, 200, { accounts: auth.list(), me: req.staff ? req.staff.id : null });
    if (sub === 'accounts' && post) {
      const b = await readJson(req); const r = auth.create(b);
      if (r.error) return err(res, 400, r.error);
      auth.log(`${ip} account creato utente=${r.account.user} da=${who}`);
      return send(res, 201, { account: r.account });
    }
    if (sub === 'password' && post) {
      if (!req.staff) return err(res, 400, 'Entra con il tuo account per cambiare la password.');
      const b = await readJson(req); const r = auth.changeOwn(req.staff, b.old, b.password);
      if (r.error) { noteFail(ip); return err(res, 400, r.error); }
      auth.log(`${ip} password cambiata utente=${req.staff.user}`);
      return send(res, 200, { ok: true, again: true }, { 'set-cookie': cookieOf(req, '', 0) });
    }
    const m = /^accounts\/([a-f0-9]{12})(?:\/(reset2fa|password))?$/.exec(sub);
    if (m) {
      if (!req.staff) return err(res, 400, 'Serve un account.');
      if (m[2] === 'reset2fa' && post) {
        if (m[1] === req.staff.id) return err(res, 400, 'Per te stesso cambia il telefono con un codice di recupero, oppure chiedi all\'altro account.');
        const r = auth.reset2fa(m[1]); if (r.error) return err(res, 404, r.error);
        auth.log(`${ip} verifica in due passaggi azzerata utente=${r.user} da=${who}`); return send(res, 200, { ok: true });
      }
      if (m[2] === 'password' && post) {
        if (m[1] === req.staff.id) return err(res, 400, 'La tua password si cambia dal tuo account.');
        const b = await readJson(req); const r = auth.setPassword(m[1], b.password); if (r.error) return err(res, 400, r.error);
        auth.log(`${ip} password reimpostata utente=${m[1]} da=${who}`); return send(res, 200, { ok: true });
      }
      if (!m[2] && req.method === 'DELETE') {
        const r = auth.remove(m[1], req.staff.id); if (r.error) return err(res, 400, r.error);
        auth.log(`${ip} account eliminato utente=${r.user} da=${who}`); return send(res, 200, { ok: true });
      }
    }
    return err(res, 404, 'Non trovato.');
  }

  // stato dell'ultima copia di sicurezza (la fa backup.sh ogni notte): qui si legge soltanto
  function backupInfo() {
    try {
      const days = fs.readdirSync(backupDir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      if (!days.length) return { found: true, count: 0, last: null };
      const last = days[days.length - 1], dir = path.join(backupDir, last);
      const bytes = fs.readdirSync(dir).reduce((n, f) => { try { return n + fs.statSync(path.join(dir, f)).size; } catch { return n; } }, 0);
      const t = fs.statSync(dir).mtimeMs, ageHours = Math.round((Date.now() - t) / 3600000);
      return { found: true, count: days.length, last, at: new Date(t).toISOString(), ageHours, bytes, ok: ageHours <= 36 };
    } catch { return { found: false }; }
  }
  const startedAt = Date.now();

  async function api(req, res, url) {
    const ip = ipOf(req);
    // area riservata a noi: elenco e creazione eventi, solo con il PIN di amministrazione
    const adminGate = () => {
      if (blocked(ip)) { err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.'); return false; }
      if (auth.hasAccounts()) { // con gli account attivi vale solo l'accesso personale (cookie); il vecchio PIN non apre più nulla
        const acc = auth.fromReq(req);
        if (!acc) { send(res, 401, { error: 'Accedi per continuare.', needLogin: true }); return false; }
        if (req.method !== 'GET' && req.method !== 'HEAD' && !('x-admin-pin' in req.headers)) { err(res, 403, 'Richiesta non valida.'); return false; } // difesa da richieste fatte da altri siti
        req.staff = acc; return true;
      }
      if (!adminPin && !cfg.pinHash) { err(res, 503, 'Area riservata non attiva: manca ADMIN_PIN sul server.'); return false; }
      if (!pinOk(req.headers['x-admin-pin'])) { noteFail(ip); err(res, 401, 'PIN non corretto.'); return false; }
      return true;
    };
    if (url.pathname.startsWith('/api/auth/')) return authApi(req, res, url, ip, adminGate);
    if (url.pathname === '/api/apps' && req.method === 'GET') { // catalogo: il pubblico vede solo le gratuite, lo staff tutte
      let staff = false;
      if (auth.hasAccounts()) staff = !!auth.fromReq(req);
      else if (req.headers['x-admin-pin'] && (adminPin || cfg.pinHash) && !blocked(ip)) { staff = pinOk(req.headers['x-admin-pin']); if (!staff) noteFail(ip); }
      return send(res, 200, { apps: appsFor(staff, customList()), staff });
    }
    if (url.pathname.startsWith('/api/rt/')) { // Player: la regia (staff) crea la sessione, i dispositivi remoti entrano col codice
      if (url.pathname === '/api/rt/new' && req.method === 'POST') {
        if (!(evAllows(req, 'player') && 'x-admin-pin' in req.headers) && !adminGate()) return; // regia: staff, oppure chi ha l'accesso dell'evento per il Player
        if (rt.size >= RT_MAX_SESSIONS) return err(res, 503, 'Troppe sessioni aperte. Riprova più tardi.');
        let code; do { code = rtNew(); } while (rt.has(code));
        rt.set(code, { exp: Date.now() + RT_TTL, clients: new Set(), n: 0, sec: 0 });
        return send(res, 201, { code });
      }
      const m = url.pathname.match(/^\/api\/rt\/([A-Z0-9]{8})\/(stream|pub)$/);
      if (rtBlocked(ip)) return err(res, 429, 'Troppi tentativi. Riprova tra qualche minuto.');
      const sess = m && rt.get(m[1]);
      if (!sess || sess.exp < Date.now()) { rtMissed(ip); return err(res, 404, 'Sessione non trovata o scaduta.'); }
      if (m[2] === 'stream' && req.method === 'GET') {
        if (sess.clients.size >= RT_MAX_CLIENTS) return err(res, 429, 'Troppi dispositivi collegati a questa sessione.');
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' });
        res.write('retry: 2000\n\n: ok\n\n'); sess.clients.add(res);
        req.on('close', () => { sess.clients.delete(res); });
        return;
      }
      if (m[2] === 'pub' && req.method === 'POST') {
        const now = Math.floor(Date.now() / 1000); if (sess.sec !== now) { sess.sec = now; sess.n = 0; }
        if (++sess.n > 60) return err(res, 429, 'Troppi messaggi.');
        let b; try { b = await readJson(req, 65536); } catch { return err(res, 400, 'Messaggio non valido.'); }
        if (!b || typeof b.name !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(b.name)) return err(res, 400, 'Messaggio non valido.');
        const line = 'data: ' + JSON.stringify({ name: b.name, data: b.data === undefined ? null : b.data }) + '\n\n';
        for (const cl of sess.clients) { try { cl.write(line); } catch {} }
        return send(res, 200, { ok: true });
      }
      return err(res, 405, 'Metodo non consentito.');
    }
    if (url.pathname === '/api/vetrina' && req.method === 'GET') { // vetrina pubblica: schede delle app mostrate (senza indirizzo se non sono gratis)
      const list = allApps().filter((a) => showOf(a).show).map(vetrinaCard);
      return send(res, 200, { categories: CATEGORIES, apps: list }, { 'cache-control': 'no-cache' });
    }
    if (url.pathname.startsWith('/api/vetrina/img/') && req.method === 'GET') {
      const [id, file] = url.pathname.slice('/api/vetrina/img/'.length).split('/'); return serveShowImage(res, id, file || '');
    }
    if (url.pathname === '/api/showcase' || url.pathname.startsWith('/api/showcase/')) { // schede vetrina: solo staff
      if (!adminGate()) return;
      const parts = url.pathname.slice('/api/showcase'.length).split('/').filter(Boolean);
      if (!parts.length) {
        if (req.method !== 'GET') return err(res, 405, 'Metodo non consentito.');
        return send(res, 200, { apps: allApps().map((a) => ({ id: a.id, name: a.name, note: a.note, category: a.category, access: a.access, custom: !!a.custom, size: a.size, url: a.url, v: showOf(a), imgs: showOf(a).images.map((f) => ({ name: f, url: imgUrl(a.id, f) })), iconUrl: showOf(a).icon ? imgUrl(a.id, showOf(a).icon) : '' })) });
      }
      const id = parts[0]; const a = /^[a-z0-9-]{1,40}$/.test(id) && appById(id);
      if (!a) return err(res, 404, 'App non trovata.');
      if (parts.length === 1 && req.method === 'PUT') {
        const r = cleanShow(await readJson(req)); if (r.error) return err(res, 400, r.error);
        // la scheda salvata parte dai valori di oggi, così i testi di partenza non cambiano se un domani li aggiorno io
        showcase[id] = { ...showOf(a), ...r.value, images: (showcase[id] || {}).images || [], icon: (showcase[id] || {}).icon || '' }; saveShow();
        return send(res, 200, { show: showOf(a) });
      }
      if (parts[1] === 'icon' && req.method === 'POST') return handleShowImage(req, res, id, 'icon');
      if (parts[1] === 'icon' && req.method === 'DELETE') { const st = showcase[id]; if (st && st.icon) { fs.rmSync(path.join(showDir, id, st.icon), { force: true }); st.icon = ''; saveShow(); } return send(res, 200, { show: showOf(a) }); }
      if (parts[1] === 'image' && parts.length === 2 && req.method === 'POST') return handleShowImage(req, res, id, 'shot');
      if (parts[1] === 'image' && parts.length === 3 && req.method === 'DELETE') {
        const st = showcase[id]; const f = parts[2];
        if (st && Array.isArray(st.images) && st.images.includes(f) && /^[a-f0-9]{12}\.(png|jpg|gif|webp)$/.test(f)) { st.images = st.images.filter((x) => x !== f); fs.rmSync(path.join(showDir, id, f), { force: true }); saveShow(); }
        return send(res, 200, { show: showOf(a) });
      }
      return err(res, 405, 'Metodo non consentito.');
    }
    if (url.pathname === '/api/footer') { // piè di pagina: lettura libera, modifica solo staff
      if (req.method === 'GET') return send(res, 200, { footer: footerData() }, { 'cache-control': 'no-cache' });
      if (req.method === 'PUT') {
        if (!adminGate()) return;
        const r = cleanFooter(await readJson(req)); if (r.error) return err(res, 400, r.error);
        cfg.footer = r.value; saveCfg(); return send(res, 200, { footer: footerData() });
      }
      return err(res, 405, 'Metodo non consentito.');
    }
    if (url.pathname === '/api/apps/custom' || url.pathname.startsWith('/api/apps/custom/')) { // app caricate dallo staff: solo per noi
      if (!adminGate()) return;
      const id = url.pathname.slice('/api/apps/custom/'.length).replace(/\/files$/, '').replace(/\/$/, '');
      if (url.pathname === '/api/apps/custom' || !id) {
        if (req.method === 'GET') return send(res, 200, { apps: customList() });
        if (req.method === 'POST') return handleAppUpload(req, res);
        return err(res, 405, 'Metodo non consentito.');
      }
      const a = /^[a-z0-9-]{1,40}$/.test(id) && custom.find((x) => x.id === id);
      if (!a) return err(res, 404, 'App non trovata.');
      if (req.method === 'POST' && url.pathname.endsWith('/files')) return handleAppReplace(req, res, a); // sostituisce i file senza toccare nome, testi e vetrina
      if (req.method === 'PATCH') {
        const b = await readJson(req);
        if ('name' in b) { const n = clip(String(b.name || '').trim(), 60); if (!n) return err(res, 400, 'Il nome non può essere vuoto.'); a.name = n; }
        if ('note' in b) a.note = clip(String(b.note || '').trim(), 160);
        if ('category' in b) { if (!CATEGORIES.some((c) => c.id === b.category)) return err(res, 400, 'Categoria non valida.'); a.category = b.category; }
        if ('access' in b) { if (!ACCESS_IDS.includes(b.access)) return err(res, 400, 'Livello non valido.'); a.access = b.access; }
        saveCustom(); return send(res, 200, { app: customList().find((x) => x.id === id) });
      }
      if (req.method === 'DELETE') {
        custom = custom.filter((x) => x.id !== id); saveCustom();
        fs.rmSync(path.join(appsDir, id), { recursive: true, force: true });
        if (showcase[id]) { delete showcase[id]; saveShow(); } fs.rmSync(path.join(showDir, id), { recursive: true, force: true });
        return send(res, 200, { ok: true });
      }
      return err(res, 405, 'Metodo non consentito.');
    }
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
      return send(res, 200, { limits: { ...lim }, pinFromHub: !!cfg.pinHash, accounts: auth.hasAccounts(), backup: backupInfo(), server: { uptimeHours: Math.round((Date.now() - startedAt) / 360000) / 10, node: process.version }, disk, usedBytes, calendar: !!cfg.icalUrl });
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
    if (ce && req.method === 'DELETE') { // elimina l'evento con tutti i suoi file (link, PIN e cartella SFTP): solo per noi, non si recupera
      if (!adminGate()) return;
      const gone = events[ce[1]]; if (!gone) return err(res, 404, 'Evento non trovato.');
      fs.rmSync(path.join(uploadsDir, gone.code), { recursive: true, force: true });
      fs.rmSync(path.join(sftpDir, gone.code), { recursive: true, force: true });
      lastScan.delete(gone.code); seenDrop.delete(gone.code);
      delete events[gone.code]; saveNow();
      auth.log(`${ip} evento eliminato ${gone.code} (${clip(gone.name, 60)})`);
      return send(res, 200, { ok: true });
    }
    if (ce && req.method === 'PUT') { // contatti dell'evento: solo per noi
      if (!adminGate()) return;
      const target = events[ce[1]]; if (!target) return err(res, 404, 'Evento non trovato.');
      const b = await readJson(req);
      if ('contacts' in b) target.contacts = cleanContacts(b.contacts);
      if ('services' in b) target.services = [...new Set((Array.isArray(b.services) ? b.services : []).filter((id) => serviceIds().includes(id)))];
      saveNow();
      return send(res, 200, { contacts: target.contacts || [], services: target.services || [] });
    }
    if (url.pathname === '/api/events' && (req.method === 'POST' || req.method === 'GET')) {
      if (!adminGate()) return;
      if (req.method === 'GET') {
        const list = Object.values(events).map((e) => ({
          code: e.code, name: e.name, date: e.date, venue: e.venue, files: e.files.length, expiresAt: e.expiresAt, purged: !!e.purged,
          createdAt: e.createdAt, links: e.tokens, pins: e.pins, services: e.services || [], contacts: e.contacts || [], info: { ...INFO_DEFAULT, ...e.info },
        })).sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
        return send(res, 200, { events: list });
      }
      const b = await readJson(req);
      const code = newCode();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
      events[code] = {
        code, name: clip(b.name, 120) || 'Evento senza nome', date, venue: clip(b.venue, 160),
        program: '', info: { ...INFO_DEFAULT }, timerUrl: '',
        tokens: { agenzia: tok(), tecnico: tok(), ospite: tok() }, pins: { agenzia: pin6(), tecnico: pin6() }, files: [], log: [], contacts: [], services: [],
        createdAt: new Date().toISOString(), expiresAt: addDays(date || today(), date ? lim.retentionDays : 60), purged: false,
      };
      saveNow(); ensureDrop(events[code]);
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
    const dm = /^\/api\/dl\/([a-f0-9]{32})$/.exec(url.pathname);
    if (dm && req.method === 'GET') return handleDl(req, res, dm[1]);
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

    if (rest === 'launch' && req.method === 'POST') { // apre un'app a richiesta attivata per questo evento (serve link + PIN, già controllati sopra)
      if (!EDIT_ROLES.has(role)) return err(res, 403, 'Questo link è in sola lettura.');
      const b = await readJson(req); const a = eventApps(ev.services, customList()).find((x) => x.id === b.app);
      if (!a || !canLaunch(a.id)) return err(res, 404, 'App non disponibile per questo evento.');
      const t = crypto.randomBytes(18).toString('base64url'); goTickets.set(t, { code: ev.code, app: a.id, at: Date.now() });
      logAdd(ev, role, 'app aperta', a.name); save();
      return send(res, 200, { href: appOrigin(req) + '/go/' + t });
    }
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
    if (rest === 'ticket' && req.method === 'POST') { // indirizzo a uso singolo per scaricare un file o tutto l'evento
      const b = await readJson(req);
      if (b.file && !ev.files.some((x) => x.id === b.file)) return err(res, 404, 'File non trovato.');
      if (!b.file && !ev.files.length) return err(res, 404, 'Nessun file da scaricare.');
      const id = crypto.randomBytes(16).toString('hex'); tickets.set(id, { code: ev.code, role, file: b.file || '', at: Date.now() });
      return send(res, 200, { url: '/api/dl/' + id });
    }
    if (rest === 'import' && req.method === 'POST') { // cerca nella cartella SFTP i file nuovi (solo il service)
      if (role !== 'tecnico') return err(res, 403, 'Solo il service può importare.');
      const r = importScan(ev); return send(res, 200, { ...r, event: publicEvent(ev, role) });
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
        for (const old of ev.files.filter((f) => f.kind === 'programma')) { unmirror(ev, path.join(uploadsDir, ev.code, old.id)); fs.rm(path.join(uploadsDir, ev.code, old.id), { force: true }, () => {}); }
        ev.files = ev.files.filter((f) => f.kind !== 'programma');
      }
      const rec = { id: b.id, kind, label: clip(b.label, 120), name, size: st.size, at: new Date().toISOString() };
      ev.files.push(rec); logAdd(ev, role, kind === 'programma' ? 'programma caricato' : 'caricato', rec.name); save(); mirror(ev, rec);
      return send(res, 201, { file: rec });
    }
    const f = /^files\/([a-f0-9]{16})$/.exec(rest);
    if (f) {
      const i = ev.files.findIndex((x) => x.id === f[1]);
      if (i < 0) return err(res, 404, 'File non trovato.');
      const rec = ev.files[i]; const p = path.join(uploadsDir, ev.code, rec.id);
      if (req.method === 'DELETE') { unmirror(ev, p); fs.rm(p, { force: true }, () => {}); ev.files.splice(i, 1); logAdd(ev, role, 'eliminato', rec.name); save(); return send(res, 200, { ok: true }); }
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



  // dati aziendali del piè di pagina: pubblici (li vede chiunque), si modificano da Impostazioni
  const FOOTER_DEFAULT = { name: 'Vision Sistemi di Matteo Perboni', address: 'Via Renato Prati 21-23, 41126 Modena (MO)', piva: '03019110364', cf: '', rea: '351004', pec: '', tel: '+39 059 333897', email: '', site: 'https://www.visionsistemi.com', privacy: '', extra: [] };
  const footerData = () => ({ ...FOOTER_DEFAULT, ...(cfg.footer || {}) });
  const LINK_RE = /^(https?:\/\/[^\s<>"']{3,200}|\/[^\s<>"']{0,200})$/;
  function cleanFooter(b) {
    const o = {}; const lens = { name: 120, address: 160, piva: 40, cf: 40, rea: 40, pec: 120, tel: 40, email: 120, site: 200, privacy: 200 };
    for (const k of Object.keys(lens)) { const v = clip(b[k], lens[k]).trim(); if (v.includes('<') || v.includes('>')) return { error: 'Caratteri non validi in ' + k + '.' }; o[k] = v; }
    if (!o.name) return { error: 'Il nome dell\'azienda è obbligatorio.' };
    for (const k of ['site', 'privacy']) if (o[k] && !LINK_RE.test(o[k])) return { error: 'L\'indirizzo del link non è valido (deve iniziare con https://).' };
    const ex = Array.isArray(b.extra) ? b.extra : [];
    o.extra = ex.slice(0, 8).map((e) => ({ l: clip(e && e.l, 40).trim(), v: clip(e && e.v, 120).trim() })).filter((e) => e.l || e.v);
    if (o.extra.some((e) => /[<>]/.test(e.l + e.v))) return { error: 'Caratteri non validi nelle voci aggiuntive.' };
    return { value: o };
  }


  // vetrina pubblica: una scheda per ogni app (anche quelle già caricate): testi, icona, immagini. Si modifica da Impostazioni → App.
  const showDir = path.join(dataDir, 'showcase'), showFile = path.join(dataDir, 'showcase.json');
  fs.mkdirSync(showDir, { recursive: true });
  let showcase = {};
  try { showcase = JSON.parse(fs.readFileSync(showFile, 'utf8')); if (!showcase || typeof showcase !== 'object' || Array.isArray(showcase)) showcase = {}; } catch { showcase = {}; }
  const saveShow = () => { const t = showFile + '.tmp'; fs.writeFileSync(t, JSON.stringify(showcase), { mode: 0o600 }); fs.renameSync(t, showFile); };
  const allApps = () => [...APPS, ...customList()];
  const appById = (id) => allApps().find((a) => a.id === id);
  const SHOW_BLANK = { show: false, featured: false, emoji: '', tagline: '', description: '', highlights: [], icon: '', images: [] };
  const showOf = (a) => { const st = showcase[a.id] || {}; const d = SHOWCASE_DEFAULTS[a.id] || {}; return { ...SHOW_BLANK, ...(d.tagline === undefined && !st.tagline ? { tagline: a.note || '' } : {}), ...d, ...st, images: Array.isArray(st.images) ? st.images : [] }; };
  const imgUrl = (id, f) => '/api/vetrina/img/' + id + '/' + f;
  const safeUrl = (u) => (typeof u === 'string' && /^(https:\/\/|\/)/.test(u) ? u : '');
  function vetrinaCard(a) { // quello che vede il pubblico: l'indirizzo solo per le app gratuite
    const v = showOf(a);
    return { id: a.id, name: a.name, category: a.category, access: a.access, tagline: v.tagline, description: v.description, highlights: v.highlights, emoji: v.emoji, icon: v.icon ? imgUrl(a.id, v.icon) : (fs.existsSync(path.join(PUBLIC_DIR, 'img', 'app', a.id + '.png')) ? '/img/app/' + a.id + '.png' : ''), images: v.images.map((f) => imgUrl(a.id, f)), featured: !!v.featured, url: a.access === 'public' ? safeUrl(a.url) : '' };
  }
  const IMG_MAGIC = [['png', [0x89, 0x50, 0x4e, 0x47]], ['jpg', [0xff, 0xd8, 0xff]], ['gif', [0x47, 0x49, 0x46, 0x38]], ['webp', [0x52, 0x49, 0x46, 0x46]]];
  const imgKind = (b) => { for (const [k, m] of IMG_MAGIC) if (m.every((x, i) => b[i] === x)) return (k === 'webp' && b.slice(8, 12).toString() !== 'WEBP') ? null : k; return null; };
  const IMG_CT = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
  const SHOW_IMG_MAX = 3 * 1048576, SHOW_IMG_COUNT = 6;
  function cleanShow(b) {
    const o = {};
    const str = (v, n) => { const t = clip(v, n).trim(); return /[<>]/.test(t) ? null : t; };
    if ('show' in b) o.show = !!b.show;
    if ('featured' in b) o.featured = !!b.featured;
    for (const [k, n] of [['tagline', 120], ['description', 1200], ['emoji', 8]]) if (k in b) { const t = str(b[k], n); if (t === null) return { error: 'Caratteri non validi in ' + k + '.' }; o[k] = t; }
    if ('highlights' in b) { const h = (Array.isArray(b.highlights) ? b.highlights : []).slice(0, 8).map((x) => str(x, 100)); if (h.includes(null)) return { error: 'Caratteri non validi nei punti di forza.' }; o.highlights = h.filter(Boolean); }
    return { value: o };
  }
  function handleShowImage(req, res, id, kind) { // kind: 'icon' | 'shot'
    let bb; try { bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: SHOW_IMG_MAX, fields: 2 } }); } catch { return err(res, 400, 'Richiesta non valida.'); }
    const chunks = []; let tooBig = false, done = false;
    const fail = (c, m) => { if (done) return; done = true; err(res, c, m); };
    bb.on('file', (_n, stream) => { stream.on('data', (c) => { if (!tooBig) chunks.push(c); }); stream.on('limit', () => { tooBig = true; chunks.length = 0; }); });
    bb.on('error', () => fail(400, 'Caricamento interrotto.'));
    bb.on('close', () => setTimeout(() => {
      if (done) return;
      if (tooBig) return fail(413, 'Immagine troppo grande (massimo 3 MB).');
      const buf = Buffer.concat(chunks); const k = buf.length ? imgKind(buf) : null;
      if (!k) return fail(415, 'Serve un\'immagine PNG, JPG, WEBP o GIF.');
      const st = (showcase[id] ||= {}); if (!Array.isArray(st.images)) st.images = [];
      if (kind === 'shot' && st.images.length >= SHOW_IMG_COUNT) return fail(400, 'Massimo ' + SHOW_IMG_COUNT + ' immagini.');
      const dir = path.join(showDir, id); fs.mkdirSync(dir, { recursive: true });
      const name = crypto.randomBytes(6).toString('hex') + '.' + k;
      try { fs.writeFileSync(path.join(dir, name), buf, { mode: 0o640 }); } catch { return fail(500, 'Non sono riuscito a salvare l\'immagine.'); }
      if (kind === 'icon') { if (st.icon) fs.rmSync(path.join(dir, st.icon), { force: true }); st.icon = name; } else st.images.push(name);
      saveShow(); done = true; send(res, 201, { show: showOf(appById(id)) });
    }, 20));
    req.pipe(bb);
  }
  function serveShowImage(res, id, file) {
    const a = /^[a-z0-9-]{1,40}$/.test(id) && appById(id); const st = a && showcase[id];
    if (!st || !/^[a-f0-9]{12}\.(png|jpg|gif|webp)$/.test(file) || !(st.icon === file || (st.images || []).includes(file)) || !showOf(a).show) return err(res, 404, 'Non trovato.');
    fs.readFile(path.join(showDir, id, file), (e, buf) => e ? err(res, 404, 'Non trovato.') : send(res, 200, buf, { 'content-type': IMG_CT[file.split('.')[1]], 'cache-control': 'public, max-age=300' }));
  }


  // ---- accesso per singolo evento alle app a richiesta: chi ha link e PIN dell'evento apre solo le app attivate per quell'evento ----
  const evSecretFile = path.join(dataDir, 'ev-secret');
  let evSecret; try { evSecret = fs.readFileSync(evSecretFile); } catch { evSecret = crypto.randomBytes(32); try { fs.writeFileSync(evSecretFile, evSecret, { mode: 0o600 }); } catch {} }
  const EV_COOKIE = 'hub_ev', EV_TTL = 12 * 3600e3;
  const b64u = (b) => Buffer.from(b).toString('base64url');
  const evSign = (o) => { const body = b64u(JSON.stringify(o)); return body + '.' + crypto.createHmac('sha256', evSecret).update(body).digest('base64url'); };
  function evRead(req) { // evento del cookie, se la firma è giusta, non è scaduto e l'evento esiste ancora
    const m = new RegExp('(?:^|;\\s*)' + EV_COOKIE + '=([A-Za-z0-9_.-]+)').exec(req.headers.cookie || ''); if (!m) return null;
    const [body, sig] = m[1].split('.'); if (!body || !sig) return null;
    const want = crypto.createHmac('sha256', evSecret).update(body).digest('base64url');
    if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
    let o; try { o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
    const ev = o && events[o.c]; if (!ev || o.x < Date.now() || isExpired(ev)) return null;
    return ev;
  }
  // percorso locale di ogni app a richiesta (dove la apre chi ha l'accesso dell'evento)
  const APP_PATHS = { timer: '/timer/', cavalieri: '/cavalieri/', montaggio: '/tools/montaggio/', player: '/tools/player/regia1.html' };
  const NGINX_GATED = new Set(['timer', 'cavalieri']); // chiuse da nginx: l'accesso per evento vale solo dopo aver aggiornato nginx (EVENT_ACCESS_NGINX=1)
  const appPath = (id) => APP_PATHS[id] || (custom.some((a) => a.id === id) ? '/u/' + id + '/' : '');
  const canLaunch = (id) => !!appPath(id) && (!NGINX_GATED.has(id) || process.env.EVENT_ACCESS_NGINX === '1');
  function appIdOfPath(p) {
    p = String(p || '').split('?')[0];
    for (const [id, base] of Object.entries(APP_PATHS)) { const dir = base.endsWith('/') ? base : base.slice(0, base.lastIndexOf('/') + 1); if (p === dir.slice(0, -1) || p.startsWith(dir)) return id; }
    const m = /^\/u\/([a-z0-9-]{1,40})(?:\/|$)/.exec(p); return m ? m[1] : '';
  }
  function evAllows(req, appId) { // il cookie dell'evento apre l'app solo se è attivata per quell'evento adesso
    if (!appId) return false;
    const ev = evRead(req); if (!ev) return false;
    const a = allApps().find((x) => x.id === appId);
    return !!a && a.access === 'servizio' && (ev.services || []).includes(appId);
  }
  const goTickets = new Map(); // biglietti usa-e-getta (60 secondi) per passare dal portale evento all'app
  setInterval(() => { const t = Date.now(); for (const [k, v] of goTickets) if (t - v.at > 60e3) goTickets.delete(k); }, 30000).unref();
  function appOrigin(req) {
    const host = String(req.headers.host || ''); const h = host.toLowerCase().startsWith('eventi.') ? 'app.' + host.slice(7) : host;
    return (isSecure(req) ? 'https://' : 'http://') + h;
  }
  function handleGo(req, res, url) {
    const t = url.pathname.slice('/go/'.length); const g = goTickets.get(t); goTickets.delete(t);
    const ev = g && events[g.code];
    if (!g || Date.now() - g.at > 60e3 || !ev || isExpired(ev) || !(ev.services || []).includes(g.app) || !canLaunch(g.app)) { res.writeHead(302, { location: '/' }); return res.end(); }
    const cookie = `${EV_COOKIE}=${evSign({ c: ev.code, x: Date.now() + EV_TTL })}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${EV_TTL / 1000}${isSecure(req) ? '; Secure' : ''}`;
    res.writeHead(302, { location: appPath(g.app), 'set-cookie': cookie, 'cache-control': 'no-store' }); return res.end();
  }

  // ---- messaggi di servizio del Player (regia ⇄ schermi remoti): sostituiscono Ably, tutto passa dal nostro server ----
  const RT_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', RT_TTL = 24 * 3600e3, RT_MAX_SESSIONS = 100, RT_MAX_CLIENTS = 20;
  const rt = new Map(); // codice -> { exp, clients: Set<res>, n, sec }
  const rtMiss = new Map(); // ip -> { n, until }: chi prova codici inesistenti viene fermato
  const rtNew = () => Array.from(crypto.randomBytes(8), (b) => RT_CHARS[b % 32]).join('');
  const rtMissed = (ip) => { const r = rtMiss.get(ip) || { n: 0, until: 0, t: Date.now() }; if (Date.now() - r.t > 600e3) { r.n = 0; r.t = Date.now(); } r.n++; if (r.n > 20) r.until = Date.now() + 600e3; rtMiss.set(ip, r); };
  const rtBlocked = (ip) => { const r = rtMiss.get(ip); return !!r && r.until > Date.now(); };
  setInterval(() => {
    const now = Date.now();
    for (const [c, r] of rt) { if (r.exp < now) { for (const cl of r.clients) { try { cl.end(); } catch {} } rt.delete(c); } else for (const cl of r.clients) { try { cl.write(': hb\n\n'); } catch {} } }
    for (const [ip, r] of rtMiss) if (r.until < now && now - r.t > 600e3) rtMiss.delete(ip);
  }, 20000).unref();

  // ---- app caricate dallo staff (Impostazioni → App): una pagina .html oppure una cartella .zip con index.html ----
  const APP_MAX_MB = 200, APP_FILES_MAX = 1000, APP_TOTAL_MAX = 400 * 1048576;
  const ACCESS_IDS = ['public', 'servizio', 'staff'];
  const slugOf = (n) => String(n).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'app';
  function appFilesFrom(fname, buf) {
    const ext = path.extname(fname).slice(1).toLowerCase();
    if (ext === 'html' || ext === 'htm') return { files: { 'index.html': buf } };
    if (ext !== 'zip') return { error: 'Carica un file .html oppure una cartella compressa .zip.' };
    let raw;
    try { raw = unzipSync(new Uint8Array(buf), { filter: (f) => f.originalSize <= 150 * 1048576 }); } catch { return { error: 'Il file zip non è valido o ha file troppo grandi.' }; }
    const files = {}; let total = 0, n = 0;
    for (const [name0, data] of Object.entries(raw)) {
      const name = name0.replace(/\\/g, '/').replace(/^\.\//, '');
      if (name.endsWith('/') || name.startsWith('__MACOSX/') || path.basename(name) === '.DS_Store') continue;
      if (name.startsWith('/') || name.includes('\0') || name.split('/').some((x) => x === '..' || x === '')) return { error: 'Percorso non valido nello zip: ' + clip(name, 80) };
      const e = path.extname(name).slice(1).toLowerCase();
      if (!APP_EXT.has(e)) return { error: 'Tipo di file non consentito nello zip: ' + clip(name, 80) };
      total += data.length; n++;
      if (n > APP_FILES_MAX || total > APP_TOTAL_MAX) return { error: 'Lo zip contiene troppi file o è troppo grande.' };
      files[name] = Buffer.from(data);
    }
    const names = Object.keys(files);
    if (!names.length) return { error: 'Lo zip è vuoto.' };
    if (!files['index.html']) { // cartella unica che contiene tutto: la tolgo
      const tops = new Set(names.map((x) => x.split('/')[0]));
      if (tops.size === 1) { const t = [...tops][0] + '/'; if (files[t + 'index.html']) { const f2 = {}; for (const k of names) f2[k.slice(t.length)] = files[k]; return { files: f2 }; } }
      return { error: 'Nello zip manca il file index.html (la pagina da cui parte l\'app).' };
    }
    return { files };
  }
  function handleAppUpload(req, res) {
    let bb;
    try { bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: APP_MAX_MB * 1048576, fields: 8, fieldSize: 1000 } }); }
    catch { return err(res, 400, 'Richiesta non valida.'); }
    const fields = {}, chunks = []; let fname = '', size = 0, tooBig = false, done = false;
    const fail = (c, m) => { if (done) return; done = true; err(res, c, m); };
    bb.on('field', (k, v) => { fields[k] = v; });
    bb.on('file', (_n, stream, info) => {
      fname = clip(path.basename(String(info.filename || '').replace(/\\/g, '/')), 200);
      stream.on('data', (c) => { size += c.length; if (!tooBig) chunks.push(c); });
      stream.on('limit', () => { tooBig = true; chunks.length = 0; });
    });
    bb.on('error', () => fail(400, 'Caricamento interrotto.'));
    bb.on('close', () => setTimeout(() => {
      if (done) return;
      const name = clip(String(fields.name || '').trim(), 60), note = clip(String(fields.note || '').trim(), 160);
      if (!name) return fail(400, 'Scrivi il nome dell\'app.');
      if (!CATEGORIES.some((c) => c.id === fields.category)) return fail(400, 'Scegli la categoria.');
      if (!ACCESS_IDS.includes(fields.access)) return fail(400, 'Scegli chi può usarla.');
      if (tooBig) return fail(413, 'File troppo grande (massimo ' + APP_MAX_MB + ' MB).');
      if (!fname || !size) return fail(400, 'Nessun file ricevuto.');
      const r = appFilesFrom(fname, Buffer.concat(chunks));
      if (r.error) return fail(415, r.error);
      let id = slugOf(name); const taken = (x) => APPS.some((a) => a.id === x) || custom.some((a) => a.id === x);
      for (let i = 2; taken(id); i++) id = slugOf(name).slice(0, 36) + '-' + i;
      const tmp = path.join(appsDir, '.tmp-' + crypto.randomBytes(6).toString('hex')), dest = path.join(appsDir, id);
      try {
        for (const [rel, buf] of Object.entries(r.files)) {
          const f = path.normalize(path.join(tmp, rel));
          if (!f.startsWith(tmp + path.sep)) throw new Error('percorso');
          fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf, { mode: 0o640 });
        }
        fs.renameSync(tmp, dest);
      } catch { fs.rmSync(tmp, { recursive: true, force: true }); return fail(500, 'Non sono riuscito a salvare l\'app.'); }
      const rec = { id, name, note, category: fields.category, access: fields.access, size: Object.values(r.files).reduce((n, b) => n + b.length, 0), at: new Date().toISOString() };
      custom.push(rec); saveCustom(); done = true;
      send(res, 201, { app: customList().find((a) => a.id === id) });
    }, 20));
    req.pipe(bb);
  }

  function handleAppReplace(req, res, rec) {
    let bb; try { bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: APP_MAX_MB * 1048576, fields: 2 } }); } catch { return err(res, 400, 'Richiesta non valida.'); }
    const chunks = []; let fname = '', tooBig = false, done = false;
    const fail = (c, m) => { if (done) return; done = true; err(res, c, m); };
    bb.on('file', (_n, stream, info) => { fname = clip(path.basename(String(info.filename || '').replace(/\\/g, '/')), 200); stream.on('data', (c) => { if (!tooBig) chunks.push(c); }); stream.on('limit', () => { tooBig = true; chunks.length = 0; }); });
    bb.on('error', () => fail(400, 'Caricamento interrotto.'));
    bb.on('close', () => setTimeout(() => {
      if (done) return;
      if (tooBig) return fail(413, 'File troppo grande (massimo ' + APP_MAX_MB + ' MB).');
      if (!fname || !chunks.length) return fail(400, 'Nessun file ricevuto.');
      const r = appFilesFrom(fname, Buffer.concat(chunks)); if (r.error) return fail(415, r.error);
      const tmp = path.join(appsDir, '.tmp-' + crypto.randomBytes(6).toString('hex')), dest = path.join(appsDir, rec.id), old = path.join(appsDir, '.old-' + crypto.randomBytes(6).toString('hex'));
      try {
        for (const [rel, buf] of Object.entries(r.files)) { const f = path.normalize(path.join(tmp, rel)); if (!f.startsWith(tmp + path.sep)) throw new Error('percorso'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf, { mode: 0o640 }); }
        if (fs.existsSync(dest)) fs.renameSync(dest, old);
        fs.renameSync(tmp, dest); fs.rmSync(old, { recursive: true, force: true });
      } catch { fs.rmSync(tmp, { recursive: true, force: true }); if (!fs.existsSync(dest) && fs.existsSync(old)) fs.renameSync(old, dest); return fail(500, 'Non sono riuscito a sostituire i file (la versione precedente è rimasta).'); }
      const c = custom.find((x) => x.id === rec.id); c.size = Object.values(r.files).reduce((n, b) => n + b.length, 0); c.at = new Date().toISOString(); saveCustom();
      done = true; send(res, 200, { app: customList().find((x) => x.id === rec.id) });
    }, 20));
    req.pipe(bb);
  }
  function serveCustom(req, res, url) {
    const m = /^\/u\/([a-z0-9-]{1,40})(\/.*)?$/.exec(url.pathname);
    const a = m && custom.find((x) => x.id === m[1]);
    if (!a) return err(res, 404, 'Non trovato.');
    if (a.access !== 'public' && !auth.fromReq(req) && !(a.access === 'servizio' && evAllows(req, a.id))) { res.writeHead(302, { location: '/admin' }); return res.end(); } // non gratuita: solo staff, o chi ha l'accesso dell'evento per quest'app
    if (!m[2]) { res.writeHead(301, { location: '/u/' + a.id + '/' }); return res.end(); }
    let rel = decodeURIComponent(m[2]); if (rel.endsWith('/')) rel += 'index.html';
    const base = path.join(appsDir, a.id), file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep)) return err(res, 403, 'Vietato.');
    fs.readFile(file, (e, buf) => {
      if (e) return err(res, 404, 'Non trovato.');
      send(res, 200, buf, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': a.access === 'public' ? 'no-cache' : 'private, no-cache' });
    });
  }

  function serveStatic(req, res, url) {
    let p = url.pathname;
    if (p.startsWith('/u/')) return serveCustom(req, res, url);
    if (p.startsWith('/go/')) return handleGo(req, res, url);
    if (p.startsWith('/tools/') && !auth.fromReq(req) && !evAllows(req, appIdOfPath(p))) { res.writeHead(302, { location: '/admin' }); return res.end(); } // strumenti non gratuiti: solo con accesso staff
    const em = /^\/e\/([A-Za-z0-9]+)\/?$/.exec(p);
    if (em) { res.writeHead(302, { location: '/e.html?c=' + em[1].toUpperCase() }); return res.end(); }
    else if (p === '/nuovo') { res.writeHead(302, { location: '/#eventi' }); return res.end(); }
    else if (p === '/') p = String(req.headers.host || '').toLowerCase().startsWith('app.') ? '/app.html' : '/index.html'; // app.…: catalogo pubblico; gli altri indirizzi: area dello staff
    else if (p === '/admin') p = '/index.html'; // app.…/admin: lo staff vede tutte le app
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
    const reqUrl = req.url || '';
    const wide = reqUrl.startsWith('/tools/') || reqUrl.startsWith('/u/') || reqUrl.startsWith('/remoto/');
    const wasm = reqUrl.startsWith('/u/') ? " 'wasm-unsafe-eval'" : '';
    res.setHeader('content-security-policy', wide
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'" + wasm + " blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'"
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
  const host = process.env.HOST || '0.0.0.0'; // dietro nginx: HOST=127.0.0.1, così la porta non è raggiungibile direttamente da fuori
  const hub = createHubServer({ port, host });
  hub.listen().then((p) => {
    console.log(`Hub Vision acceso su http://${host}:${p}`);
    if (!process.env.ADMIN_PIN) console.log('Attenzione: ADMIN_PIN non impostato, la creazione di nuovi eventi è disattivata.');
  });
}
