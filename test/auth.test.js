import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHubServer } from '../server.js';
import { totpAt, b32enc } from '../auth.js';

async function setup(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-auth-'));
  const hub = createHubServer({ port: 0, host: '127.0.0.1', dataDir, adminPin: 'segreto', ...opts });
  const base = `http://127.0.0.1:${await hub.listen()}`;
  const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
  const step = () => Math.floor(Date.now() / 30000);
  // crea un account e completa il primo accesso (con attivazione della verifica in due passaggi)
  async function onboard(user, password, pinHeaders = {}) {
    const c = await post('/api/auth/accounts', { user, name: user, password }, pinHeaders);
    assert.equal(c.status, 201);
    return null;
  }
  async function signIn(user, password, code) {
    const l = await (await post('/api/auth/login', { user, password })).json();
    const t = await post('/api/auth/totp', { pending: l.pending, code: code ?? totpAt(l.secret, step()) });
    return { l, t, cookie: cookieOf(t), j: await t.json().catch(() => ({})) };
  }
  return { hub, base, dataDir, post, cookieOf, step, onboard, signIn, close: async () => { await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}
const PW = 'una password lunga 1';

test('il generatore di codici segue lo standard (valori di prova RFC 6238)', () => {
  const s = b32enc(Buffer.from('12345678901234567890'));
  assert.equal(totpAt(s, Math.floor(59 / 30)), '287082');
  assert.equal(totpAt(s, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totpAt(s, Math.floor(2000000000 / 30)), '279037');
});

test('prima degli account vale il PIN; dopo, il PIN non apre più nulla', async () => {
  const s = await setup();
  assert.deepEqual(await (await fetch(s.base + '/api/auth/me')).json(), { accounts: false, user: null });
  assert.equal((await fetch(s.base + '/api/events', { headers: { 'x-admin-pin': 'segreto' } })).status, 200);
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const r = await fetch(s.base + '/api/events', { headers: { 'x-admin-pin': 'segreto' } });
  assert.equal(r.status, 401); assert.equal((await r.json()).needLogin, true);
  await s.close();
});

test('password corta o utente non valido sono rifiutati', async () => {
  const s = await setup();
  const h = { 'x-admin-pin': 'segreto' };
  assert.equal((await s.post('/api/auth/accounts', { user: 'mirko', password: 'corta' }, h)).status, 400);
  assert.equal((await s.post('/api/auth/accounts', { user: 'a b', password: PW }, h)).status, 400);
  assert.equal((await s.post('/api/auth/accounts', { user: 'mirko', password: PW }, { 'x-admin-pin': 'no' })).status, 401);
  await s.close();
});

test('primo accesso: attiva la verifica, poi codici di recupero, sessione e uscita', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  assert.equal((await s.post('/api/auth/login', { user: 'mirko', password: 'sbagliata sbagliata' })).status, 401);
  assert.equal((await s.post('/api/auth/login', { user: 'sconosciuto', password: PW })).status, 401);
  const l = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json();
  assert.equal(l.step, 'setup'); assert.match(l.secret, /^[A-Z2-7]{32}$/); assert.match(l.uri, /^otpauth:\/\/totp\/Hub%20Vision:mirko\?secret=/);
  // codice sbagliato: niente accesso e nessun cookie
  const bad = await s.post('/api/auth/totp', { pending: l.pending, code: '000000' });
  assert.equal(bad.status, 401); assert.equal(bad.headers.get('set-cookie'), null);
  const ok = await s.post('/api/auth/totp', { pending: l.pending, code: totpAt(l.secret, s.step()) });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie'); assert.match(sc, /^hub_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict/); assert.doesNotMatch(sc, /Secure/);
  const j = await ok.json(); assert.equal(j.recovery.length, 10); assert.match(j.recovery[0], /^[a-z2-7]{5}-[a-z2-7]{5}$/);
  const cookie = s.cookieOf(ok);
  assert.equal((await fetch(s.base + '/api/events', { headers: { cookie } })).status, 200);
  assert.equal((await (await fetch(s.base + '/api/auth/me', { headers: { cookie } })).json()).user.user, 'mirko');
  // senza l'intestazione di difesa, una richiesta che modifica è rifiutata anche con il cookie giusto
  const body = JSON.stringify({ name: 'Congresso', date: '2030-01-01', venue: 'X' });
  assert.equal((await fetch(s.base + '/api/events', { method: 'POST', headers: { cookie }, body })).status, 403);
  assert.equal((await fetch(s.base + '/api/events', { method: 'POST', headers: { cookie, 'x-admin-pin': '1' }, body })).status, 201);
  // uscita: il cookie smette di valere
  await s.post('/api/auth/logout', {}, { cookie, 'x-admin-pin': '1' });
  assert.equal((await fetch(s.base + '/api/events', { headers: { cookie } })).status, 401);
  // file riservati e registro senza segreti
  assert.equal(fs.statSync(path.join(s.dataDir, 'accounts.json')).mode & 0o077, 0);
  const log = fs.readFileSync(path.join(s.dataDir, 'access.log'), 'utf8');
  assert.match(log, /accesso riuscito utente=mirko/); assert.ok(!log.includes(PW) && !log.includes(l.secret) && !log.includes(j.recovery[0]));
  await s.close();
});

test('dal secondo accesso serve il codice; lo stesso codice non vale due volte; il recupero vale una volta', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const first = await s.signIn('mirko', PW); const rec = first.j.recovery;
  const secret = (await (async () => { const l = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json(); return l; })());
  assert.equal(secret.step, 'totp'); assert.equal(secret.secret, undefined);
  // il codice già usato nel primo accesso non è accettato di nuovo
  const sec = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'accounts.json'), 'utf8'))[0].totp.secret;
  const replay = await s.post('/api/auth/totp', { pending: secret.pending, code: totpAt(sec, s.step()) });
  assert.equal(replay.status, 401);
  // il codice del passo successivo sì
  const l2 = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json();
  const next = await s.post('/api/auth/totp', { pending: l2.pending, code: totpAt(sec, s.step() + 1) });
  assert.equal(next.status, 200);
  // codice di recupero: una volta sola
  const l3 = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json();
  const r1 = await s.post('/api/auth/totp', { pending: l3.pending, code: rec[0] });
  assert.equal(r1.status, 200); assert.equal((await r1.json()).recoveryLeft, 9);
  const l4 = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json();
  assert.equal((await s.post('/api/auth/totp', { pending: l4.pending, code: rec[0] })).status, 401);
  await s.close();
});

test('dopo troppi errori l\'account si ferma per un po\', anche se non esiste', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  let last;
  for (let i = 0; i < 6; i++) last = await s.post('/api/auth/login', { user: 'mirko', password: 'sbagliata sbagliata' });
  assert.equal(last.status, 401);
  const blocked = await s.post('/api/auth/login', { user: 'mirko', password: PW }); // anche con la password giusta
  assert.equal(blocked.status, 429); assert.match((await blocked.json()).error, /15 minuti|14 minuti/);
  for (let i = 0; i < 6; i++) await s.post('/api/auth/login', { user: 'fantasma', password: 'x' });
  assert.equal((await s.post('/api/auth/login', { user: 'fantasma', password: 'x' })).status, 429);
  await s.close();
});

test('due account: l\'altro azzera la verifica, nessuno elimina se stesso o l\'ultimo', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const a = await s.signIn('mirko', PW);
  const H = { cookie: a.cookie, 'x-admin-pin': '1' };
  assert.equal((await s.post('/api/auth/accounts', { user: 'socio', name: 'Socio', password: 'altra password 22' }, H)).status, 201);
  const list = await (await fetch(s.base + '/api/auth/accounts', { headers: H })).json();
  const me = list.me, soc = list.accounts.find((x) => x.user === 'socio').id;
  assert.equal(list.accounts.find((x) => x.user === 'mirko').twoFactor, true);
  assert.equal((await s.post(`/api/auth/accounts/${me}/reset2fa`, {}, H)).status, 400); // non per se stessi
  const b = await s.signIn('socio', 'altra password 22'); assert.equal(b.t.status, 200);
  assert.equal((await s.post(`/api/auth/accounts/${soc}/reset2fa`, {}, H)).status, 200);
  assert.equal((await fetch(s.base + '/api/events', { headers: { cookie: b.cookie } })).status, 401); // sessione del socio chiusa
  assert.equal((await (await s.post('/api/auth/login', { user: 'socio', password: 'altra password 22' })).json()).step, 'setup'); // rifà l'attivazione
  assert.equal((await fetch(`${s.base}/api/auth/accounts/${me}`, { method: 'DELETE', headers: H })).status, 400);
  assert.equal((await fetch(`${s.base}/api/auth/accounts/${soc}`, { method: 'DELETE', headers: H })).status, 200);
  await s.close();
});

test('cambio password: serve quella attuale e chiude le sessioni', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const a = await s.signIn('mirko', PW); const H = { cookie: a.cookie, 'x-admin-pin': '1' };
  assert.equal((await s.post('/api/auth/password', { old: 'no no no no no', password: 'nuova password lunga' }, H)).status, 400);
  assert.equal((await s.post('/api/auth/password', { old: PW, password: 'corta' }, H)).status, 400);
  assert.equal((await s.post('/api/auth/password', { old: PW, password: 'nuova password lunga' }, H)).status, 200);
  assert.equal((await fetch(s.base + '/api/events', { headers: { cookie: a.cookie } })).status, 401);
  assert.equal((await s.post('/api/auth/login', { user: 'mirko', password: PW })).status, 401);
  assert.equal((await s.post('/api/auth/login', { user: 'mirko', password: 'nuova password lunga' })).status, 200);
  await s.close();
});

test('dietro HTTPS (proxy fidato) il cookie è anche "Secure"; gli account sopravvivono al riavvio', async () => {
  const s = await setup({ trustProxy: true });
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const l = await (await s.post('/api/auth/login', { user: 'mirko', password: PW })).json();
  const ok = await s.post('/api/auth/totp', { pending: l.pending, code: totpAt(l.secret, s.step()) }, { 'x-forwarded-proto': 'https' });
  assert.match(ok.headers.get('set-cookie'), /; Secure/);
  const cookie = s.cookieOf(ok);
  await s.hub.close();
  const hub2 = createHubServer({ port: 0, host: '127.0.0.1', dataDir: s.dataDir, adminPin: 'segreto' });
  const base2 = `http://127.0.0.1:${await hub2.listen()}`;
  assert.equal((await fetch(base2 + '/api/events', { headers: { cookie } })).status, 200); // sessione ritrovata
  await hub2.close(); fs.rmSync(s.dataDir, { recursive: true, force: true });
});

test('le app non gratuite si aprono solo con l\'accesso staff (controllo per nginx e pagina /tools/)', async () => {
  const s = await setup();
  assert.equal((await fetch(s.base + '/api/auth/check')).status, 401); // senza account: chiuso
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  assert.equal((await fetch(s.base + '/api/auth/check')).status, 401);
  const r0 = await fetch(s.base + '/tools/test-sync-video/', { redirect: 'manual' });
  assert.equal(r0.status, 302); assert.equal(r0.headers.get('location'), '/admin');
  const { cookie } = await s.signIn('mirko', PW);
  assert.equal((await fetch(s.base + '/api/auth/check', { headers: { cookie } })).status, 204);
  assert.equal((await fetch(s.base + '/tools/test-sync-video/', { headers: { cookie } })).status, 200);
  await s.close();
});

test('app caricate dallo staff: caricamento, categorie, livelli di accesso e zip sicuri', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  const s = await setup();
  const J = { 'content-type': 'application/json' };
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const { cookie } = await s.signIn('mirko', PW);
  const H = { cookie, 'x-admin-pin': '1' };
  const up = async (name, file, fname, extra = {}) => {
    const fd = new FormData(); fd.append('name', name); fd.append('note', 'prova'); fd.append('category', extra.category || 'av'); fd.append('access', extra.access || 'staff');
    if (file) fd.append('file', new Blob([file]), fname);
    return fetch(s.base + '/api/apps/custom', { method: 'POST', headers: H, body: fd });
  };
  // senza accesso: chiuso
  assert.equal((await fetch(s.base + '/api/apps/custom')).status, 401);
  // pagina singola
  let r = await up('Mio Synth', '<!doctype html><title>x</title>', 'a.html', { category: 'synth', access: 'staff' });
  assert.equal(r.status, 201); const a = (await r.json()).app; assert.equal(a.id, 'mio-synth'); assert.equal(a.url, '/u/mio-synth/');
  assert.equal((await fetch(s.base + a.url, { redirect: 'manual' })).status, 302); // staff: serve l'accesso
  assert.equal((await fetch(s.base + a.url, { headers: { cookie } })).status, 200);
  // zip con cartella unica e file non consentiti / percorsi pericolosi
  const good = zipSync({ 'app/index.html': strToU8('<html>ok</html>'), 'app/s.js': strToU8('1') });
  r = await up('Da Zip', good, 'a.zip', { access: 'public' }); assert.equal(r.status, 201);
  assert.equal((await fetch(s.base + '/u/da-zip/')).status, 200); // gratuita: aperta
  assert.equal((await fetch(s.base + '/u/da-zip/s.js')).status, 200);
  assert.equal((await fetch(s.base + '/u/da-zip/..%2f..%2fconfig.json')).status >= 400, true);
  r = await up('Cattiva', zipSync({ 'index.html': strToU8('x'), 'run.php': strToU8('x') }), 'b.zip'); assert.equal(r.status, 415);
  r = await up('Cattiva2', zipSync({ 'index.html': strToU8('x'), '../fuori.html': strToU8('x') }), 'c.zip'); assert.equal(r.status, 415);
  r = await up('Senza index', zipSync({ 'pagina.html': strToU8('x') }), 'd.zip'); assert.equal(r.status, 415);
  r = await up('Tipo errato', 'x', 'e.exe'); assert.equal(r.status, 415);
  r = await up('', '<p>', 'f.html'); assert.equal(r.status, 400);
  r = await up('Mio Synth', '<p>', 'g.html'); assert.equal(r.status, 201); assert.equal((await r.json()).app.id, 'mio-synth-2'); // nome già usato
  // catalogo: lo staff le vede tutte con categoria, il pubblico solo le gratuite
  const cat = await (await fetch(s.base + '/api/apps', { headers: { cookie } })).json();
  assert.equal(cat.apps.find((x) => x.id === 'mio-synth').category, 'synth');
  const pub = await (await fetch(s.base + '/api/apps')).json();
  assert.ok(pub.apps.some((x) => x.id === 'da-zip') && !pub.apps.some((x) => x.id === 'mio-synth'));
  // cambio livello ed eliminazione
  r = await fetch(s.base + '/api/apps/custom/da-zip', { method: 'PATCH', headers: { ...J, ...H }, body: JSON.stringify({ access: 'staff', category: 'tools' }) }); assert.equal(r.status, 200);
  assert.equal((await fetch(s.base + '/u/da-zip/', { redirect: 'manual' })).status, 302);
  r = await fetch(s.base + '/api/apps/custom/da-zip', { method: 'DELETE', headers: H }); assert.equal(r.status, 200);
  assert.equal((await fetch(s.base + '/u/da-zip/', { headers: { cookie } })).status, 404);
  await s.close();
});

test('piè di pagina: lettura libera, modifica solo staff, dati validati', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const { cookie } = await s.signIn('mirko', PW);
  const H = { cookie, 'x-admin-pin': '1', 'content-type': 'application/json' };
  let r = await fetch(s.base + '/api/footer'); assert.equal(r.status, 200);
  const def = (await r.json()).footer; assert.ok(def.name.includes('Vision Sistemi') && !/srl/i.test(def.name));
  assert.equal((await fetch(s.base + '/api/footer', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  r = await fetch(s.base + '/api/footer', { method: 'PUT', headers: H, body: JSON.stringify({ ...def, pec: 'a@pec.it', extra: [{ l: 'Capitale sociale', v: '10.000' }, { l: '', v: '' }] }) });
  assert.equal(r.status, 200); const f = (await r.json()).footer; assert.equal(f.pec, 'a@pec.it'); assert.equal(f.extra.length, 1);
  assert.equal((await (await fetch(s.base + '/api/footer')).json()).footer.pec, 'a@pec.it');
  assert.equal((await fetch(s.base + '/api/footer', { method: 'PUT', headers: H, body: JSON.stringify({ ...def, site: 'javascript:alert(1)' }) })).status, 400);
  assert.equal((await fetch(s.base + '/api/footer', { method: 'PUT', headers: H, body: JSON.stringify({ ...def, name: '<b>x</b>' }) })).status, 400);
  await s.close();
});

test('vetrina: schede per tutte le app, pubblico senza indirizzi chiusi, immagini, sostituzione file senza riscaricare', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const { cookie } = await s.signIn('mirko', PW);
  const H = { cookie, 'x-admin-pin': '1' }, J = { ...H, 'content-type': 'application/json' };
  // pubblico: vede le schede mostrate; solo le gratuite hanno l'indirizzo
  let v = await (await fetch(s.base + '/api/vetrina')).json();
  const timer = v.apps.find((a) => a.id === 'timer'), rider = v.apps.find((a) => a.id === 'rider');
  assert.ok(timer && rider); assert.equal(timer.url, ''); assert.ok(rider.url.startsWith('/'));
  assert.ok(!v.apps.some((a) => a.id === 'ppt-playlist'));
  // senza accesso: niente gestione
  assert.equal((await fetch(s.base + '/api/showcase')).status, 401);
  // modifica scheda di un'app esistente
  let r = await fetch(s.base + '/api/showcase/timer', { method: 'PUT', headers: J, body: JSON.stringify({ tagline: 'Nuova frase', highlights: ['uno', 'due'], featured: false }) });
  assert.equal(r.status, 200);
  v = await (await fetch(s.base + '/api/vetrina')).json(); assert.equal(v.apps.find((a) => a.id === 'timer').tagline, 'Nuova frase');
  assert.equal((await fetch(s.base + '/api/showcase/timer', { method: 'PUT', headers: J, body: JSON.stringify({ tagline: '<script>' }) })).status, 400);
  // immagine: solo vere immagini
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const upImg = (id, kind, data, name) => { const fd = new FormData(); fd.append('file', new Blob([data]), name); return fetch(s.base + '/api/showcase/' + id + (kind === 'icon' ? '/icon' : '/image'), { method: 'POST', headers: H, body: fd }); };
  assert.equal((await upImg('timer', 'shot', 'not an image', 'a.png')).status, 415);
  r = await upImg('timer', 'shot', png, 'a.png'); assert.equal(r.status, 201);
  const imgs = (await (await fetch(s.base + '/api/vetrina')).json()).apps.find((a) => a.id === 'timer').images; assert.equal(imgs.length, 1);
  assert.equal((await fetch(s.base + imgs[0])).status, 200);
  assert.equal((await upImg('timer', 'icon', png, 'i.png')).status, 201);
  // app caricata: nascosta di default; poi mostrata; i file si sostituiscono senza eliminarla
  const fd = new FormData(); fd.append('name', 'Mia App'); fd.append('note', 'prova'); fd.append('category', 'av'); fd.append('access', 'staff'); fd.append('file', new Blob(['<p>v1</p>']), 'a.html');
  assert.equal((await fetch(s.base + '/api/apps/custom', { method: 'POST', headers: H, body: fd })).status, 201);
  assert.ok(!(await (await fetch(s.base + '/api/vetrina')).json()).apps.some((a) => a.id === 'mia-app'));
  await fetch(s.base + '/api/showcase/mia-app', { method: 'PUT', headers: J, body: JSON.stringify({ show: true }) });
  const mia = (await (await fetch(s.base + '/api/vetrina')).json()).apps.find((a) => a.id === 'mia-app'); assert.ok(mia); assert.equal(mia.url, ''); assert.equal(mia.tagline, 'prova');
  const fd2 = new FormData(); fd2.append('file', new Blob([zipSync({ 'index.html': strToU8('<p>v2</p>') })]), 'n.zip');
  r = await fetch(s.base + '/api/apps/custom/mia-app/files', { method: 'POST', headers: H, body: fd2 }); assert.equal(r.status, 200);
  assert.ok((await (await fetch(s.base + '/u/mia-app/', { headers: { cookie } })).text()).includes('v2'));
  const bad = new FormData(); bad.append('file', new Blob(['x']), 'x.exe');
  assert.equal((await fetch(s.base + '/api/apps/custom/mia-app/files', { method: 'POST', headers: H, body: bad })).status, 415);
  assert.ok((await (await fetch(s.base + '/u/mia-app/', { headers: { cookie } })).text()).includes('v2')); // restata la versione buona
  assert.equal((await fetch(s.base + '/api/apps/custom/mia-app', { method: 'PATCH', headers: J, body: JSON.stringify({ name: 'Nuovo nome', note: 'altra' }) })).status, 200);
  await s.close();
});

test('Player: la sessione la crea solo lo staff, i dispositivi entrano col codice e si scambiano i messaggi; codici inventati rifiutati', async () => {
  const s = await setup();
  await s.onboard('mirko', PW, { 'x-admin-pin': 'segreto' });
  const { cookie } = await s.signIn('mirko', PW);
  const H = { cookie, 'x-admin-pin': '1' };
  assert.equal((await fetch(s.base + '/api/rt/new', { method: 'POST' })).status, 401);
  const code = (await (await fetch(s.base + '/api/rt/new', { method: 'POST', headers: H })).json()).code;
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.equal((await fetch(s.base + '/api/rt/ABCDEFGH/stream')).status, 404);
  // due dispositivi collegati (nessun accesso staff: basta il codice)
  const ac = new AbortController();
  const open = async () => { const r = await fetch(s.base + '/api/rt/' + code + '/stream', { signal: ac.signal }); assert.equal(r.status, 200); return r.body.getReader(); };
  const a = await open(), b = await open();
  const readMsg = async (rd) => { const dec = new TextDecoder(); let buf = ''; for (;;) { const { value } = await rd.read(); buf += dec.decode(value); const m = buf.match(/data: (.*)\n\n/); if (m) return JSON.parse(m[1]); } };
  const pub = (name, data) => fetch(s.base + '/api/rt/' + code + '/pub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, data }) });
  assert.equal((await pub('offer', { sdp: { type: 'offer' } })).status, 200);
  const [ma, mb] = await Promise.all([readMsg(a), readMsg(b)]);
  assert.equal(ma.name, 'offer'); assert.equal(mb.data.sdp.type, 'offer');
  assert.equal((await pub('nome non valido!', 1)).status, 400);
  const big = await fetch(s.base + '/api/rt/' + code + '/pub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', data: 'a'.repeat(70000) }) }).then((r) => r.status, () => 'chiusa'); // troppo grande: rifiutato o connessione chiusa
  assert.ok(big === 400 || big === 'chiusa', 'messaggio enorme accettato: ' + big);
  // chi prova tanti codici inventati viene fermato
  let last = 0; for (let i = 0; i < 25; i++) last = (await fetch(s.base + '/api/rt/ZZZZZZZ' + (i % 10) + '/stream')).status;
  assert.equal(last, 429);
  ac.abort(); await s.close();
});
