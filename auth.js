// Accessi dello staff: account separati, password, verifica in due passaggi (TOTP, RFC 6238) e codici di recupero.
// Tutto sta in file nella cartella dei dati (permessi 0600). Nessuna password o codice viene mai scritto nel registro.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32enc(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; val &= (1 << bits) - 1; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function b32dec(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; val &= (1 << bits) - 1; } }
  return Buffer.from(out);
}
export function totpAt(secretB32, step) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32dec(secretB32)).update(buf).digest();
  const o = h[19] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Passo (di 30 s) a cui corrisponde il codice, con tolleranza di un passo; -1 se non corrisponde. */
export function totpMatch(secret, code, now = Date.now()) {
  const step = Math.floor(now / 30000); let hit = -1;
  for (const d of [-1, 0, 1]) if (same(totpAt(secret, step + d), code)) hit = step + d;
  return hit;
}

const SESSION_IDLE_MS = 12 * 3600_000, SESSION_MAX_MS = 7 * 86400_000;
const MAX_FAILS = 6, LOCK_MS = 15 * 60_000;
const rid = () => crypto.randomBytes(16).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const hashPw = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + salt + '$' + crypto.scryptSync(pw, salt, 32).toString('hex'); };
const checkPw = (pw, stored) => { const [, salt, h] = String(stored).split('$'); const x = crypto.scryptSync(String(pw ?? ''), salt, 32); const y = Buffer.from(h, 'hex'); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const recHash = (c) => sha('rec:' + String(c).toLowerCase().replace(/[^a-z0-9]/g, ''));
const newRecoveryCodes = () => Array.from({ length: 10 }, () => { const s = b32enc(crypto.randomBytes(7)).slice(0, 10).toLowerCase(); return s.slice(0, 5) + '-' + s.slice(5); });

export function createAuth({ dataDir, issuer = 'Hub Vision' }) {
  const accFile = path.join(dataDir, 'accounts.json'), sesFile = path.join(dataDir, 'sessions.json'), logFile = path.join(dataDir, 'access.log');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const write = (f, obj) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj), { mode: 0o600 }); fs.renameSync(t, f); };
  let accounts = readJson(accFile, []); if (!Array.isArray(accounts)) accounts = [];
  let sessions = readJson(sesFile, {}); // sha256(cookie) -> { uid, at, seen }
  const saveAcc = () => write(accFile, accounts), saveSes = () => write(sesFile, sessions);
  const pending = new Map(); // accesso a metà (password giusta, manca il codice)
  const fails = new Map();   // per nome utente (esista o no): stesso comportamento per chi tenta a caso
  const DUMMY = hashPw('x'.repeat(16));

  function log(line) { try { fs.appendFileSync(logFile, new Date().toISOString() + ' ' + line.replace(/[\r\n]+/g, ' ').slice(0, 300) + '\n', { mode: 0o600 }); } catch { /* il registro non deve fermare nessuno */ } }
  const pub = (a) => ({ id: a.id, user: a.user, name: a.name, twoFactor: !!a.totp?.on, recoveryLeft: (a.rec || []).length, createdAt: a.createdAt });
  const byId = (id) => accounts.find((a) => a.id === id);
  const lockedFor = (k) => { const f = fails.get(k); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0; };
  function bump(k) { const f = fails.get(k) || { n: 0, until: 0 }; f.n++; if (f.n >= MAX_FAILS) { f.until = Date.now() + LOCK_MS; f.n = 0; } fails.set(k, f); }
  function prune() {
    const now = Date.now(); let ch = false;
    for (const [h, s] of Object.entries(sessions)) if (now - s.at > SESSION_MAX_MS || now - s.seen > SESSION_IDLE_MS || !byId(s.uid)) { delete sessions[h]; ch = true; }
    for (const [k, p] of pending) if (p.exp < now) pending.delete(k);
    if (ch) saveSes();
  }
  prune();
  const revoke = (uid) => { for (const [h, s] of Object.entries(sessions)) if (s.uid === uid) delete sessions[h]; saveSes(); };
  function startSession(acc) { const tok = crypto.randomBytes(32).toString('hex'); sessions[sha(tok)] = { uid: acc.id, at: Date.now(), seen: Date.now() }; saveSes(); return tok; }

  return {
    hasAccounts: () => accounts.length > 0,
    list: () => accounts.map(pub),
    log,
    cookieName: 'hub_session',
    /** account della richiesta, se ha un accesso valido */
    fromReq(req) {
      const m = /(?:^|;\s*)hub_session=([a-f0-9]{64})/.exec(req.headers.cookie || ''); if (!m) return null;
      const h = sha(m[1]), s = sessions[h]; if (!s) return null;
      const now = Date.now();
      if (now - s.at > SESSION_MAX_MS || now - s.seen > SESSION_IDLE_MS) { delete sessions[h]; saveSes(); return null; }
      s.seen = now; return byId(s.uid) || null;
    },
    create({ user, name, password }) {
      user = String(user || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,32}$/.test(user)) return { error: 'Il nome utente deve avere da 3 a 32 caratteri: lettere, numeri, punto, trattino.' };
      if (accounts.some((a) => a.user === user)) return { error: 'Esiste già un account con questo nome utente.' };
      if (String(password || '').length < 12 || String(password).length > 200) return { error: 'La password deve avere almeno 12 caratteri.' };
      const a = { id: rid().slice(0, 12), user, name: String(name || user).trim().slice(0, 60) || user, pass: hashPw(String(password)), totp: null, rec: [], createdAt: new Date().toISOString() };
      accounts.push(a); saveAcc(); return { account: pub(a) };
    },
    /** primo passo: nome utente e password. Se giuste, serve ancora il codice. */
    login(user, password) {
      user = String(user || '').trim().toLowerCase().slice(0, 64);
      const wait = lockedFor(user); if (wait) return { error: 'locked', wait };
      const acc = accounts.find((a) => a.user === user);
      let ok = false; try { ok = checkPw(password, acc ? acc.pass : DUMMY) && !!acc; } catch { ok = false; }
      if (!ok) { bump(user); return { error: 'bad' }; }
      const token = rid() + rid(); const p = { uid: acc.id, exp: Date.now() + 5 * 60_000, tries: 0 };
      if (acc.totp?.on) { pending.set(token, p); return { pending: token, step: 'totp' }; }
      p.secret = b32enc(crypto.randomBytes(20)); pending.set(token, p);
      const q = (s) => encodeURIComponent(s);
      return { pending: token, step: 'setup', secret: p.secret, uri: `otpauth://totp/${q(issuer)}:${q(acc.user)}?secret=${p.secret}&issuer=${q(issuer)}&algorithm=SHA1&digits=6&period=30` };
    },
    /** secondo passo: codice dell'app (o di recupero). Se giusto parte l'accesso. */
    verify(pendingToken, code) {
      const p = pending.get(pendingToken); if (!p || p.exp < Date.now()) { pending.delete(pendingToken); return { error: 'expired' }; }
      const acc = byId(p.uid); if (!acc) { pending.delete(pendingToken); return { error: 'expired' }; }
      const wait = lockedFor(acc.user); if (wait) return { error: 'locked', wait };
      code = String(code || '').trim().replace(/\s+/g, '');
      const fail = () => { bump(acc.user); if (++p.tries >= 5) pending.delete(pendingToken); return { error: 'bad', user: acc.user }; };
      let recovery = null, usedRecovery = false;
      if (p.secret) {
        const step = totpMatch(p.secret, code); if (!/^\d{6}$/.test(code) || step < 0) return fail();
        acc.totp = { secret: p.secret, on: true, last: step };
        recovery = newRecoveryCodes(); acc.rec = recovery.map(recHash);
      } else if (/^\d{6}$/.test(code)) {
        const step = totpMatch(acc.totp.secret, code); if (step < 0 || step <= (acc.totp.last || 0)) return fail();
        acc.totp.last = step;
      } else {
        const h = recHash(code), i = (acc.rec || []).indexOf(h); if (code.length < 8 || i < 0) return fail();
        acc.rec.splice(i, 1); usedRecovery = true;
      }
      pending.delete(pendingToken); fails.delete(acc.user); saveAcc();
      return { token: startSession(acc), account: pub(acc), recovery, usedRecovery };
    },
    /** ultime righe del registro accessi e sessioni aperte (senza mai mostrare i cookie) */
    activity(req) {
      let lines = [];
      try {
        const st = fs.statSync(logFile), len = Math.min(st.size, 65536), buf = Buffer.alloc(len), fd = fs.openSync(logFile, 'r');
        fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
        lines = buf.toString('utf8').split('\n').filter(Boolean); if (st.size > len) lines.shift(); // la prima riga può essere tagliata
        lines = lines.slice(-40).reverse();
      } catch { /* ancora nessun accesso */ }
      const m = /(?:^|;\s*)hub_session=([a-f0-9]{64})/.exec(req.headers.cookie || ''), cur = m ? sha(m[1]) : '', now = Date.now();
      const open = Object.entries(sessions).filter(([, x]) => now - x.at <= SESSION_MAX_MS && now - x.seen <= SESSION_IDLE_MS && byId(x.uid))
        .map(([h, x]) => ({ user: byId(x.uid).user, name: byId(x.uid).name, at: new Date(x.at).toISOString(), seen: new Date(x.seen).toISOString(), current: h === cur }))
        .sort((a, b) => b.seen.localeCompare(a.seen));
      return { log: lines, sessions: open };
    },
    revokeAll(uid) { revoke(uid); return { ok: true }; },
    logout(req) {
      const m = /(?:^|;\s*)hub_session=([a-f0-9]{64})/.exec(req.headers.cookie || ''); if (m && sessions[sha(m[1])]) { delete sessions[sha(m[1])]; saveSes(); }
    },
    changeOwn(acc, oldPw, newPw) {
      if (!checkPw(oldPw, acc.pass)) return { error: 'La password attuale non è corretta.' };
      return this.setPassword(acc.id, newPw);
    },
    setPassword(id, newPw) {
      const a = byId(id); if (!a) return { error: 'Account non trovato.' };
      if (String(newPw || '').length < 12 || String(newPw).length > 200) return { error: 'La nuova password deve avere almeno 12 caratteri.' };
      a.pass = hashPw(String(newPw)); saveAcc(); revoke(id); return { ok: true };
    },
    /** chi ha perso il telefono e i codici: l'altro account azzera la verifica, al prossimo accesso si rifà */
    reset2fa(id) { const a = byId(id); if (!a) return { error: 'Account non trovato.' }; a.totp = null; a.rec = []; saveAcc(); revoke(id); return { ok: true, user: a.user }; },
    remove(id, selfId) {
      const a = byId(id); if (!a) return { error: 'Account non trovato.' };
      if (id === selfId) return { error: 'Non puoi eliminare l\'account con cui sei entrato.' };
      if (accounts.length <= 1) return { error: 'Deve restare almeno un account.' };
      accounts = accounts.filter((x) => x.id !== id); saveAcc(); revoke(id); return { ok: true, user: a.user };
    },
  };
}
