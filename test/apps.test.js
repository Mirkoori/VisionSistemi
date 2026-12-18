import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHubServer } from '../server.js';
import { totpAt } from '../auth.js';

async function setup(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-apps-'));
  const hub = createHubServer({ port: 0, host: '127.0.0.1', dataDir, adminPin: 'segreto', ...opts });
  const port = await hub.listen(); const base = `http://127.0.0.1:${port}`;
  // fetch con Host a scelta (fetch non lo permette): richiesta http diretta
  const get = (p, host, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers: { host, ...headers } }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve({ status: r.statusCode, body: b, headers: r.headers })); }).on('error', reject);
  });
  return { hub, base, get, dataDir, close: async () => { await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}
const A = { 'x-admin-pin': 'segreto', 'content-type': 'application/json' };
const mk = async (s) => (await fetch(s.base + '/api/events', { method: 'POST', headers: A, body: JSON.stringify({ name: 'Congresso', date: '2030-01-01', venue: 'Sala' }) })).json();

test('catalogo: il pubblico vede solo le app gratuite, lo staff tutte', async () => {
  const s = await setup();
  const pub = await (await fetch(s.base + '/api/apps')).json();
  assert.equal(pub.staff, false); assert.deepEqual(pub.apps.map((a) => a.id), ['rider']);
  assert.ok(!JSON.stringify(pub).includes('timer') && !JSON.stringify(pub).includes('montaggio'));
  const bad = await (await fetch(s.base + '/api/apps', { headers: { 'x-admin-pin': 'no' } })).json();
  assert.deepEqual(bad.apps.map((a) => a.id), ['rider']);
  const all = await (await fetch(s.base + '/api/apps', { headers: { 'x-admin-pin': 'segreto' } })).json();
  assert.equal(all.staff, true);
  assert.deepEqual(all.apps.map((a) => a.access).filter((x, i, l) => l.indexOf(x) === i).sort(), ['public', 'servizio', 'staff']);
  assert.ok(all.apps.find((a) => a.id === 'ppt-playlist').help.length > 3);
  await s.close();
});

test('catalogo con gli account: serve l\'accesso personale, il vecchio PIN non vale', async () => {
  const s = await setup();
  await fetch(s.base + '/api/auth/accounts', { method: 'POST', headers: A, body: JSON.stringify({ user: 'mirko', name: 'Mirko', password: 'una password lunga 1' }) });
  const viaPin = await (await fetch(s.base + '/api/apps', { headers: { 'x-admin-pin': 'segreto' } })).json();
  assert.equal(viaPin.staff, false);
  const l = await (await fetch(s.base + '/api/auth/login', { method: 'POST', body: JSON.stringify({ user: 'mirko', password: 'una password lunga 1' }) })).json();
  const t = await fetch(s.base + '/api/auth/totp', { method: 'POST', body: JSON.stringify({ pending: l.pending, code: totpAt(l.secret, Math.floor(Date.now() / 30000)) }) });
  const cookie = t.headers.get('set-cookie').split(';')[0];
  assert.equal((await (await fetch(s.base + '/api/apps', { headers: { cookie } })).json()).staff, true);
  await s.close();
});

test('servizi a richiesta: li attiviamo noi per evento e compaiono solo nel link di quell\'evento', async () => {
  const s = await setup();
  const e1 = await mk(s), e2 = await mk(s);
  const set = (code, services) => fetch(`${s.base}/api/events/${code}`, { method: 'PUT', headers: A, body: JSON.stringify({ services }) });
  assert.equal((await set(e1.code, ['timer', 'montaggio', 'rider', 'cavalieri', 'inesistente'])).status, 200); // solo quelle "a richiesta" restano
  const ev = (e, role) => fetch(`${s.base}/api/e/${e.code}`, { headers: { authorization: 'Bearer ' + e.links[role], 'x-pin': e.pins[role] || '' } }).then((r) => r.json());
  assert.deepEqual((await ev(e1, 'agenzia')).apps.map((a) => a.id), ['timer', 'montaggio']);
  assert.deepEqual((await ev(e1, 'tecnico')).apps.map((a) => a.id), ['timer', 'montaggio']);
  assert.deepEqual((await ev(e2, 'agenzia')).apps, []); // l'altro evento non le ha
  const list = (await (await fetch(s.base + '/api/events', { headers: A })).json()).events;
  assert.deepEqual(list.find((x) => x.code === e1.code).services, ['timer', 'montaggio']);
  assert.equal((await set(e1.code, [])).status, 200);
  assert.deepEqual((await ev(e1, 'agenzia')).apps, []);
  // senza accesso staff non si cambia nulla
  assert.equal((await fetch(`${s.base}/api/events/${e1.code}`, { method: 'PUT', headers: { 'x-admin-pin': 'no' }, body: JSON.stringify({ services: ['timer'] }) })).status, 401);
  // i contatti restano com'erano quando si aggiornano solo i servizi
  await fetch(`${s.base}/api/events/${e1.code}`, { method: 'PUT', headers: A, body: JSON.stringify({ contacts: [{ name: 'Anna', role: 'agenzia' }] }) });
  await set(e1.code, ['timer']);
  assert.equal((await (await fetch(s.base + '/api/events', { headers: A })).json()).events.find((x) => x.code === e1.code).contacts.length, 1);
  await s.close();
});

test('indirizzi: app.… mostra il catalogo pubblico, gli altri l\'area dello staff', async () => {
  const s = await setup();
  const app = await s.get('/', 'app.visionsistemi.it'); assert.match(app.body, /App · Vision Sistemi/);
  const hub = await s.get('/', 'hub.visionsistemi.it'); assert.match(hub.body, /<title>Hub Vision<\/title>/);
  const ev = await s.get('/', 'eventi.visionsistemi.it'); assert.match(ev.body, /<title>Hub Vision<\/title>/);
  const adm = await s.get('/admin', 'app.visionsistemi.it'); assert.match(adm.body, /<title>Hub Vision<\/title>/);
  assert.equal((await s.get('/e/ABC123', 'eventi.visionsistemi.it')).headers.location, '/e.html?c=ABC123');
  await s.close();
});

test('cookie condiviso tra i sottodomini solo se lo chiediamo (COOKIE_DOMAIN)', async () => {
  for (const [opts, expected] of [[{}, false], [{ cookieDomain: 'visionsistemi.it' }, true]]) {
    const s = await setup(opts);
    await fetch(s.base + '/api/auth/accounts', { method: 'POST', headers: A, body: JSON.stringify({ user: 'mirko', name: 'M', password: 'una password lunga 1' }) });
    const l = await (await fetch(s.base + '/api/auth/login', { method: 'POST', body: JSON.stringify({ user: 'mirko', password: 'una password lunga 1' }) })).json();
    const t = await fetch(s.base + '/api/auth/totp', { method: 'POST', body: JSON.stringify({ pending: l.pending, code: totpAt(l.secret, Math.floor(Date.now() / 30000)) }) });
    assert.equal(/Domain=visionsistemi\.it/.test(t.headers.get('set-cookie')), expected);
    await s.close();
  }
});

test('accesso per evento: link + PIN aprono solo le app attivate per quell\'evento, senza login staff', async () => {
  const s = await setup();
  const e1 = await mk(s), e2 = await mk(s);
  const put = (code, services) => fetch(`${s.base}/api/events/${code}`, { method: 'PUT', headers: A, body: JSON.stringify({ services }) });
  await put(e1.code, ['montaggio']); await put(e2.code, []);
  const launch = (e, role, app, pin) => fetch(`${s.base}/api/e/${e.code}/launch`, { method: 'POST', headers: { authorization: 'Bearer ' + e.links[role], 'x-pin': pin ?? e.pins[role] }, body: JSON.stringify({ app }) });
  // senza PIN o con PIN sbagliato: niente
  assert.equal((await launch(e1, 'agenzia', 'montaggio', '000000')).status, 401);
  // app non attivata per quell'evento: niente
  assert.equal((await launch(e1, 'agenzia', 'cavalieri')).status, 404);
  assert.equal((await launch(e2, 'agenzia', 'montaggio')).status, 404);
  // senza accesso evento la pagina dell'app rimanda al login
  assert.equal((await fetch(s.base + '/tools/montaggio/', { redirect: 'manual' })).status, 302);
  // con link + PIN ottengo un biglietto, usa-e-getta
  const r = await launch(e1, 'agenzia', 'montaggio'); assert.equal(r.status, 200);
  const href = new URL((await r.json()).href).pathname;
  const g = await fetch(s.base + href, { redirect: 'manual' }); assert.equal(g.status, 302);
  const ck = g.headers.get('set-cookie').split(';')[0]; assert.match(ck, /^hub_ev=/);
  assert.equal((await fetch(s.base + href, { redirect: 'manual' })).headers.get('set-cookie'), null); // già usato
  // il cookie dell'evento apre quell'app...
  assert.notEqual((await fetch(s.base + '/tools/montaggio/', { headers: { cookie: ck }, redirect: 'manual' })).status, 302);
  // ...ma non le altre, né l'area staff
  assert.equal((await fetch(s.base + '/tools/player/regia1.html', { headers: { cookie: ck }, redirect: 'manual' })).status, 302);
  assert.equal((await fetch(s.base + '/api/auth/check', { headers: { cookie: ck, 'x-original-uri': '/cavalieri/' } })).status, 401);
  assert.equal((await fetch(s.base + '/api/auth/check', { headers: { cookie: ck, 'x-original-uri': '/tools/montaggio/' } })).status, 204);
  // cookie falsificato: niente
  assert.equal((await fetch(s.base + '/tools/montaggio/', { headers: { cookie: ck.slice(0, -3) + 'xxx' }, redirect: 'manual' })).status, 302);
  // se togliamo l'app dall'evento, l'accesso cade subito
  await put(e1.code, []);
  assert.equal((await fetch(s.base + '/tools/montaggio/', { headers: { cookie: ck }, redirect: 'manual' })).status, 302);
  await s.close();
});

test('eventi: si possono eliminare da Gestione eventi (solo staff), e il link smette di funzionare', async () => {
  const s = await setup();
  const e1 = await mk(s), e2 = await mk(s);
  const del = (code, headers = A) => fetch(`${s.base}/api/events/${code}`, { method: 'DELETE', headers });
  assert.equal((await del(e1.code, { 'x-admin-pin': 'no' })).status, 401); // senza accesso staff non si cancella
  assert.equal((await del(e1.code)).status, 200);
  const list = (await (await fetch(s.base + '/api/events', { headers: A })).json()).events;
  assert.deepEqual(list.map((x) => x.code), [e2.code]); // l'altro evento resta
  const r = await fetch(`${s.base}/api/e/${e1.code}`, { headers: { authorization: 'Bearer ' + e1.links.agenzia, 'x-pin': e1.pins.agenzia } });
  assert.equal(r.status, 401); // il link dell'evento eliminato non vale più
  assert.equal((await del(e1.code)).status, 404); // già eliminato
  await s.close();
});
