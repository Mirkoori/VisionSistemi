#!/usr/bin/env node
// Copia eventi, contatti, tecnici e materiali dal vecchio backend (Supabase) al server Node.
// Uso:  node scripts/migrate-from-supabase.mjs <indirizzo> <PIN staff> [--dest cartella-data] [--dry] [--force]
//   <indirizzo> es. https://xxxx.supabase.co/functions/v1/hub-evento
//   --dest   cartella dati del server nuovo (default ./data, sul VPS: /opt/hub-vision/data)
//   --dry    mostra cosa farebbe senza scrivere niente
//   --force  sovrascrive gli eventi già presenti con lo stesso codice
// Si può rilanciare: i file già copiati (stessa dimensione) vengono saltati.
// Vale anche tra due server Node: aggiungere /api all'indirizzo.
// Importante: fermare il server nuovo mentre si importa (sudo systemctl stop hub-vision), poi riavviarlo.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const pos = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dest');
const [base0, pin] = pos;
if (!base0 || !pin) { console.error('Uso: node scripts/migrate-from-supabase.mjs <indirizzo> <PIN staff> [--dest cartella] [--dry] [--force]'); process.exit(1); }
const base = base0.replace(/\/+$/, '');
const dest = path.resolve(opt('--dest', 'data'));
const dry = flag('--dry'), force = flag('--force');

const jget = async (url, headers) => {
  const r = await fetch(url, { headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${j.error || url}`);
  return j;
};
const atomic = (file, data) => { const t = file + '.tmp'; fs.writeFileSync(t, data); fs.renameSync(t, file); };

console.log(`Origine: ${base}\nDestinazione: ${dest}${dry ? '  (prova: non scrivo niente)' : ''}`);
const admin = { 'x-admin-pin': pin };
const { events: list } = await jget(base + '/events', admin);
console.log(`Eventi trovati: ${list.length}`);

if (!dry) fs.mkdirSync(path.join(dest, 'uploads'), { recursive: true });
const evFile = path.join(dest, 'events.json');
let existing = {};
try { existing = JSON.parse(fs.readFileSync(evFile, 'utf8')); } catch { /* nuovo */ }

let nEv = 0, nFiles = 0, nSkip = 0, nBytes = 0;
const failed = [];
for (const e of list) {
  if (existing[e.code] && !force) { console.log(`- ${e.code} ${e.name}: già presente, salto (usa --force per sovrascrivere)`); nSkip++; continue; }
  const rec = {
    code: e.code, name: e.name, date: e.date || '', venue: e.venue || '', program: '', info: e.info || {}, timerUrl: '',
    tokens: e.links, pins: e.pins, files: [], log: [], contacts: e.contacts || [], createdAt: e.createdAt, expiresAt: e.expiresAt, purged: !!e.purged,
  };
  if (!e.purged) {
    try {
      const full = await jget(`${base}/e/${e.code}`, { authorization: 'Bearer ' + e.links.tecnico, 'x-pin': e.pins.tecnico });
      rec.program = full.program || ''; rec.timerUrl = full.timerUrl || ''; rec.info = { ...rec.info, ...(full.info || {}) };
      rec.log = (full.log || []).slice().reverse();
      for (const f of full.files || []) {
        const target = path.join(dest, 'uploads', e.code, f.id);
        let have = -1; try { have = fs.statSync(target).size; } catch { /* manca */ }
        if (have === f.size) { rec.files.push(f); continue; }
        if (dry) { console.log(`    [prova] scaricherei ${f.name} (${(f.size / 1048576).toFixed(1)} MB)`); rec.files.push(f); nFiles++; nBytes += f.size; continue; }
        try {
          const r = await fetch(`${base}/e/${e.code}/files/${f.id}`, { headers: { authorization: 'Bearer ' + e.links.tecnico, 'x-pin': e.pins.tecnico } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          let body = r;
          if ((r.headers.get('content-type') || '').includes('application/json')) { const j = await r.json(); body = await fetch(j.url); if (!body.ok) throw new Error('storage HTTP ' + body.status); }
          fs.mkdirSync(path.dirname(target), { recursive: true });
          await pipeline(Readable.fromWeb(body.body), fs.createWriteStream(target + '.part'));
          fs.renameSync(target + '.part', target);
          const sz = fs.statSync(target).size;
          if (sz !== f.size) console.log(`    attenzione: ${f.name} è ${sz} byte invece di ${f.size}`);
          rec.files.push({ ...f, size: sz }); nFiles++; nBytes += sz;
          console.log(`    ${f.name} (${(sz / 1048576).toFixed(1)} MB)`);
        } catch (x) { failed.push(`${e.code}/${f.name}: ${x.message}`); console.log(`    ERRORE ${f.name}: ${x.message}`); }
      }
    } catch (x) { failed.push(`${e.code}: ${x.message}`); console.log(`    ERRORE evento ${e.code}: ${x.message}`); }
  }
  existing[e.code] = rec; nEv++;
  console.log(`- ${e.code} ${e.name}${e.purged ? ' (già concluso)' : ''}: ${rec.files.length} file`);
}

let techs = [];
try { techs = (await jget(base + '/technicians', admin)).technicians || []; console.log(`Tecnici in rubrica: ${techs.length}`); } catch (x) { console.log('Rubrica tecnici non letta: ' + x.message); }

if (!dry) {
  atomic(evFile, JSON.stringify(existing));
  const tf = path.join(dest, 'technicians.json');
  let cur = []; try { cur = JSON.parse(fs.readFileSync(tf, 'utf8')); } catch { /* nuova */ }
  const ids = new Set(cur.map((t) => t.id));
  atomic(tf, JSON.stringify([...cur, ...techs.filter((t) => !ids.has(t.id))]));
}
console.log(`\nFatto${dry ? ' (prova)' : ''}: ${nEv} eventi, ${nFiles} file (${(nBytes / 1048576).toFixed(1)} MB), ${nSkip} già presenti.`);
console.log('Il calendario non si copia: l\'indirizzo iCal è segreto. Incollalo di nuovo dal wallet Calendario.');
if (failed.length) { console.log(`\nProblemi (${failed.length}):\n` + failed.map((x) => '  ' + x).join('\n')); process.exit(2); }
