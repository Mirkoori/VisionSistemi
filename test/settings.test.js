import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHubServer } from '../server.js';
import { totpAt } from '../auth.js';

async function setup(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-set-'));
  const hub = createHubServer({ port: 0, host: '127.0.0.1', dataDir, adminPin: 'segreto', backupDir: path.join(dataDir, 'nessuna-copia'), ...opts });
  const base = `http://127.0.0.1:${await hub.listen()}`;
  return { hub, base, dataDir, close: async () => { await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}
const A = { 'x-admin-pin': 'segreto' };
const settings = async (s, h = A) => (await fetch(s.base + '/api/settings', { headers: h })).json();

test('stato delle copie: assente, vuota, recente e vecchia', async () => {
  const bdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
  const s = await setup({ backupDir: path.join(bdir, 'manca') });
  assert.equal((await settings(s)).backup.found, false);
  await s.close();
  const s2 = await setup({ backupDir: bdir });
  assert.deepEqual({ ...(await settings(s2)).backup }, { found: true, count: 0, last: null });
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  fs.mkdirSync(path.join(bdir, day(1))); fs.writeFileSync(path.join(bdir, day(1), 'events.json'), 'x'.repeat(2000));
  fs.mkdirSync(path.join(bdir, 'uploads-' + day(1))); // le cartelle dei materiali non contano come "giorno"
  let b = (await settings(s2)).backup;
  assert.equal(b.last, day(1)); assert.equal(b.count, 1); assert.equal(b.bytes, 2000); assert.equal(b.ok, true);
  const old = new Date(Date.now() - 4 * 86400000); fs.utimesSync(path.join(bdir, day(1)), old, old);
  b = (await settings(s2)).backup; assert.equal(b.ok, false); assert.ok(b.ageHours >= 90);
  await s2.close(); fs.rmSync(bdir, { recursive: true, force: true });
});

test('la pagina server mostra anche da quanto è acceso il programma', async () => {
  const s = await setup(); const j = await settings(s);
  assert.match(j.server.node, /^v\d+/); assert.ok(j.server.uptimeHours >= 0);
  await s.close();
});

test('accessi recenti e sessioni aperte; "esci da tutti" chiude tutto', async () => {
  const s = await setup();
  const post = (p, body, h = {}) => fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) });
  await post('/api/auth/accounts', { user: 'mirko', name: 'Mirko', password: 'una password lunga 1' }, A);
  const signIn = async () => {
    const l = await (await post('/api/auth/login', { user: 'mirko', password: 'una password lunga 1' })).json();
    const secret = l.secret || JSON.parse(fs.readFileSync(path.join(s.dataDir, 'accounts.json'), 'utf8'))[0].totp.secret;
    const t = await post('/api/auth/totp', { pending: l.pending, code: totpAt(secret, Math.floor(Date.now() / 30000) + (l.secret ? 0 : 1)) });
    return t.headers.get('set-cookie').split(';')[0];
  };
  await post('/api/auth/login', { user: 'mirko', password: 'sbagliata sbagliata' });
  const c1 = await signIn(), c2 = await signIn();
  const act = await (await fetch(s.base + '/api/auth/activity', { headers: { cookie: c1 } })).json();
  assert.equal(act.sessions.length, 2); assert.equal(act.sessions.filter((x) => x.current).length, 1);
  assert.ok(act.log[0].includes('accesso riuscito') && act.log.some((l) => l.includes('password errata')));
  assert.ok(!JSON.stringify(act).match(/[a-f0-9]{64}/)); // nessun cookie nelle risposte
  assert.equal((await post('/api/auth/sessions/revoke', {}, { cookie: c1 })).status, 403); // serve anche l'intestazione di difesa
  assert.equal((await post('/api/auth/sessions/revoke', {}, { cookie: c1, 'x-admin-pin': '1' })).status, 200);
  for (const c of [c1, c2]) assert.equal((await fetch(s.base + '/api/events', { headers: { cookie: c } })).status, 401);
  await s.close();
});
