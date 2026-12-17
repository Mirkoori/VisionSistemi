/* Impostazioni: PIN staff, durata dei materiali e limiti di spazio. Solo sul server nuovo (VPS). */
import { $, esc, API, icons } from './util.js';
import { authCall } from './accesso.js';

const gb = (mb) => String(Math.round((mb / 1024) * 100) / 100).replace('.', ',');
const toMb = (v) => Math.round(Number(String(v).replace(',', '.')) * 1024);
const fmt = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1048576) + ' MB');

export function createImpostazioni({ app, hero, getAdmin, onLocked, onAccountsOn }) {
  async function call(method, body) {
    const r = await fetch(API + '/settings', { method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'PIN non corretto.'); throw Object.assign(new Error('PIN'), { locked: true }); }
    if (r.status === 404) throw new Error('Queste impostazioni sono disponibili solo sul server nuovo (VPS).');
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  }
  const head = (sub, title = 'Impostazioni', back = '') => hero('var(--c1)', 'Impostazioni', title, sub, true).replace('data-go=""', 'data-go="' + back + '"');


  async function loadAccounts(on) {
    const box = $('#acc'); if (!box) return;
    const r = await authCall('GET', '/accounts', null, getAdmin() || '1');
    if (r.status === 404) { box.innerHTML = '<h3>Account staff</h3><p class="msg" style="min-height:0">Disponibili solo sul server nuovo (VPS).</p>'; return; }
    if (r.status === 401) { onLocked(r.error || 'Accedi per continuare.'); return; }
    if (!r.ok) { box.innerHTML = '<h3>Account staff</h3><p class="msg err">' + esc(r.error || 'Errore.') + '</p>'; return; }
    const small = 'style="min-height:0;margin:0 0 8px;font-weight:500;color:var(--muted)"';
    const rows = r.accounts.map((a) => {
      const me = a.id === r.me;
      return '<div class="row" style="align-items:flex-start;flex-wrap:wrap"><div class="t"><b>' + esc(a.name) + (me ? ' (tu)' : '') + '</b><small>' + esc(a.user) + ' · ' +
        (a.twoFactor ? 'verifica attiva · ' + a.recoveryLeft + ' codici di recupero' : 'verifica da attivare al prossimo accesso') + '</small></div>' +
        (me ? '' : '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" type="button" data-r2="' + a.id + '">Azzera verifica</button><button class="btn small" type="button" data-pw="' + a.id + '">Nuova password</button><button class="btn small danger" type="button" data-del="' + a.id + '">Elimina</button></div>') +
        '<div data-pwbox="' + a.id + '" hidden style="width:100%;margin-top:8px"><input type="password" autocomplete="new-password" placeholder="Nuova password (almeno 12 caratteri)" data-pwin="' + a.id + '"><div class="btns" style="margin-top:6px"><button class="btn small primary" type="button" data-pwsave="' + a.id + '">Salva</button></div></div></div>';
    }).join('');
    box.innerHTML = '<h3>Account staff</h3>' +
      (on ? '<p class="msg" ' + small + '>Si entra con nome utente, password e codice dell\'app. Se uno di voi perde il telefono, l\'altro azzera la verifica da qui.</p>' + rows
          : '<p class="msg" ' + small + '><strong>Non ancora attivi.</strong> Ora si entra con il PIN. Crea il tuo account: appena esiste, il PIN smette di funzionare e si entra solo con account, password e codice. Poi crea l\'account dell\'altra persona.</p>') +
      '<form id="accf" autocomplete="off" style="margin-top:8px"><label for="an">Nome</label><input id="an" placeholder="Mirko"><label for="au">Nome utente (minuscolo, senza spazi)</label><input id="au" autocapitalize="none" spellcheck="false" placeholder="mirko">' +
      '<label for="ap2">Password (almeno 12 caratteri)</label><input id="ap2" type="password" autocomplete="new-password"><div class="btns" style="margin-top:8px"><button class="btn" type="submit">' + (on ? 'Aggiungi account' : 'Crea il primo account') + '</button></div><p class="msg" id="amsg" role="status"></p></form>' +
      (on && r.me ? '<h3 style="margin-top:16px">La tua password</h3><form id="mpf" autocomplete="off"><label for="mo">Password attuale</label><input id="mo" type="password" autocomplete="current-password"><label for="mn">Nuova password (almeno 12 caratteri)</label><input id="mn" type="password" autocomplete="new-password">' +
        '<div class="btns" style="margin-top:8px"><button class="btn" type="submit">Cambia password</button></div><p class="msg" id="mmsg" role="status"></p></form>' : '');
    const say = (id, t, cls) => { const m = $('#' + id); if (m) { m.className = 'msg ' + (cls || 'err'); m.textContent = t; } };
    $('#accf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const x = await authCall('POST', '/accounts', { name: $('#an').value, user: $('#au').value, password: $('#ap2').value }, getAdmin() || '1');
      if (!x.ok) return say('amsg', x.error || 'Errore.');
      if (!on) return onAccountsOn('Account creato. Il PIN non vale più: entra con il nuovo account (la prima volta attivi anche la verifica in due passaggi).');
      say('amsg', 'Account creato. Al primo accesso attiverà la verifica in due passaggi.', 'ok'); setTimeout(() => loadAccounts(true), 900);
    });
    const mp = $('#mpf');
    if (mp) mp.addEventListener('submit', async (e) => {
      e.preventDefault();
      const x = await authCall('POST', '/password', { old: $('#mo').value, password: $('#mn').value }, getAdmin() || '1');
      if (!x.ok) return say('mmsg', x.error || 'Errore.');
      onLocked('Password cambiata. Accedi di nuovo.');
    });
    const arm = (b, txt, fn) => { if (!b.dataset.arm) { b.dataset.arm = '1'; const o = b.textContent; b.textContent = txt; setTimeout(() => { delete b.dataset.arm; b.textContent = o; }, 3500); return; } fn(); };
    box.querySelectorAll('[data-r2]').forEach((b) => b.addEventListener('click', () => arm(b, 'Sicuro?', async () => {
      const x = await authCall('POST', '/accounts/' + b.dataset.r2 + '/reset2fa', {}, getAdmin() || '1');
      if (!x.ok) return say('amsg', x.error || 'Errore.'); loadAccounts(true);
    })));
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => arm(b, 'Elimina?', async () => {
      const x = await authCall('DELETE', '/accounts/' + b.dataset.del, null, getAdmin() || '1');
      if (!x.ok) return say('amsg', x.error || 'Errore.'); loadAccounts(true);
    })));
    box.querySelectorAll('[data-pw]').forEach((b) => b.addEventListener('click', () => { const bx = box.querySelector('[data-pwbox="' + b.dataset.pw + '"]'); bx.hidden = !bx.hidden; }));
    box.querySelectorAll('[data-pwsave]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.pwsave, x = await authCall('POST', '/accounts/' + id + '/password', { password: box.querySelector('[data-pwin="' + id + '"]').value }, getAdmin() || '1');
      if (!x.ok) return say('amsg', x.error || 'Errore.'); say('amsg', 'Password reimpostata. Quell\'account deve rientrare.', 'ok'); box.querySelector('[data-pwbox="' + id + '"]').hidden = true;
    }));
  }

  const wallet = (cls, n, title, note, href, last) => '<a class="wcard ' + cls + (last ? ' last' : '') + '" href="' + href + '"><div class="top"><span class="n">' + n + '</span><h2>' + esc(title) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(note) + '</p></a>';
  const when = (iso) => new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const muted = 'style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)"';

  async function open(sub = '') {
    app.innerHTML = head('Caricamento…') + '<div class="list"></div>';
    let s;
    try { s = await call('GET'); } catch (x) { if (!x.locked) app.innerHTML = head('') + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; return; }
    const L = s.limits, B = s.backup || { found: false };
    if (sub === 'sicurezza') return sicurezza(s);
    if (sub === 'materiali') return materiali(s, L);
    if (sub === 'server') return server(s, B);
    if (sub === 'app') return appsPage();
    if (sub.startsWith('app/')) return appEdit(sub.slice(4));
    if (sub === 'footer') return footerPage();
    const free = s.disk ? Math.round((s.disk.freeBytes / s.disk.totalBytes) * 100) : null;
    const bk = !B.found ? 'copie non ancora attive' : !B.last ? 'nessuna copia ancora' : B.ok ? 'ultima copia ' + (B.ageHours < 24 ? 'di oggi' : 'di ieri') : 'copia vecchia: controlla';
    app.innerHTML = head('Account, materiali e server') + '<nav class="stack">' +
      wallet('c5', '01', 'Account e sicurezza', s.accounts ? 'Account personali · verifica in due passaggi · accessi' : 'Ora si entra con il PIN: crea gli account', '#impostazioni/sicurezza') +
      wallet('c1', '02', 'Eventi e materiali', 'Conservazione ' + L.retentionDays + ' giorni · limiti dei file', '#impostazioni/materiali') +
      wallet('c3', '03', 'Server e backup', (free !== null ? free + '% di spazio libero · ' : '') + bk, '#impostazioni/server') +
      wallet('c4', '04', 'App', 'Carica nuove app · scegli categoria e chi può usarle', '#impostazioni/app') +
      wallet('c3', '05', 'Dati aziendali', 'Il piè di pagina con ragione sociale, P.IVA, contatti', '#impostazioni/footer') +
      wallet('c2', '06', 'Calendario', s.calendar ? 'Collegato a Google Calendar' : 'Non ancora collegato', '#calendario', true) + '</nav>';
  }


  // App caricate dallo staff: una pagina .html o una cartella .zip con index.html. Finiscono nella categoria scelta della pagina Applicazioni.
  const CATS = [['tools', 'Tools'], ['synth', 'Synthesizer'], ['av', 'Audio/Video']];
  const LEVELS = [['public', 'Gratis · la vede chiunque'], ['servizio', 'A richiesta · la attivi evento per evento'], ['staff', 'Solo staff']];
  const opts = (list, cur) => list.map(([v, l]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
  async function appCall(method, sub, body) {
    const r = await fetch(API + '/apps/custom' + sub, { method, headers: { 'x-admin-pin': getAdmin() || '1', ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}) }, body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'Accedi di nuovo.'); throw Object.assign(new Error('401'), { locked: true }); }
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  }
  async function sj(method, path, body) { // chiamata generica alle API delle app/vetrina (JSON o file)
    const r = await fetch(API + path, { method, headers: { 'x-admin-pin': getAdmin() || '1', ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}) }, body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'Accedi di nuovo.'); throw Object.assign(new Error('401'), { locked: true }); }
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  }
  const LV_SHORT = { public: 'Gratis', servizio: 'A richiesta', staff: 'Solo staff' };
  const CAT_SHORT = { tools: 'Tools', synth: 'Synthesizer', av: 'Audio/Video' };

  // Modifica di una singola app (di serie o caricata): scheda vetrina, immagini, e per quelle caricate anche dati e file.
  async function appEdit(id) {
    app.innerHTML = head('Carico…', 'Modifica app', 'impostazioni/app') + '<div class="list"><div class="card"><p class="empty">Carico…</p></div></div>';
    let a;
    const load = async () => { const j = await sj('GET', '/showcase'); a = j.apps.find((x) => x.id === id); };
    try { await load(); } catch (x) { if (!x.locked) app.innerHTML = head('', 'Modifica app', 'impostazioni/app') + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; return; }
    if (!a) { app.innerHTML = head('', 'Modifica app', 'impostazioni/app') + '<div class="list"><div class="card"><p class="msg err">App non trovata.</p></div></div>'; return; }
    const v = a.v;
    const chk = (i, l, on) => '<label style="display:flex;gap:8px;align-items:center;margin:8px 0;font-weight:600"><input type="checkbox" id="' + i + '"' + (on ? ' checked' : '') + ' style="width:auto"> ' + l + '</label>';
    app.innerHTML = head(a.name, 'Modifica app', 'impostazioni/app') + '<div class="list">' +
      '<div class="card"><h3>Scheda vetrina</h3><p class="msg" ' + muted + '>Quello che vede chi apre la pagina pubblica delle app.</p>' +
      chk('vs', 'Mostra nella pagina pubblica', v.show) + chk('vf', 'In evidenza (in alto, in grande)', v.featured) +
      '<label for="vt">Frase breve</label><input id="vt" type="text" maxlength="120" value="' + esc(v.tagline) + '">' +
      '<label for="vd">Descrizione</label><textarea id="vd" maxlength="1200" rows="6">' + esc(v.description) + '</textarea>' +
      '<label for="vh">Punti di forza (uno per riga, massimo 8)</label><textarea id="vh" rows="4">' + esc((v.highlights || []).join('\n')) + '</textarea>' +
      '<label for="ve">Icona di riserva (una emoji, se non carichi un\'immagine)</label><input id="ve" type="text" maxlength="8" value="' + esc(v.emoji) + '" style="max-width:120px">' +
      '<div class="btns" style="margin-top:10px"><button class="btn primary" type="button" id="vsave">Salva la scheda</button></div><p class="msg" id="vmsg" role="status"></p></div>' +
      '<div class="card"><h3>Icona e immagini</h3><p class="msg" ' + muted + '>Icona quadrata e fino a 6 immagini (schermate dell\'app). PNG, JPG, WEBP o GIF, massimo 3 MB l\'una.</p>' +
      '<div class="row" style="flex-wrap:wrap"><div class="t"><b>Icona</b>' + (a.iconUrl ? '<img src="' + esc(a.iconUrl) + '" alt="" style="width:64px;height:64px;border-radius:14px;object-fit:cover;display:block;margin-top:6px">' : '<small>Nessuna: uso la emoji o la lettera.</small>') + '</div>' +
      '<div class="btns"><input type="file" id="fi" accept="image/png,image/jpeg,image/webp,image/gif" style="max-width:200px">' + (a.iconUrl ? '<button class="btn small danger" type="button" id="fidel">Togli</button>' : '') + '</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">' + a.imgs.map((m) => '<div style="position:relative"><img src="' + esc(m.url) + '" alt="" style="height:90px;border-radius:8px;display:block"><button class="btn small danger" type="button" data-imgdel="' + esc(m.name) + '" style="position:absolute;top:4px;right:4px">✕</button></div>').join('') + '</div>' +
      '<div class="btns"><input type="file" id="fs" accept="image/png,image/jpeg,image/webp,image/gif" style="max-width:220px"><button class="btn small" type="button" id="fsadd">+ Aggiungi immagine</button></div><p class="msg" id="imsg" role="status"></p></div>' +
      (a.custom
        ? '<div class="card"><h3>Dati dell\'app</h3><label for="an2">Nome</label><input id="an2" type="text" maxlength="60" value="' + esc(a.name) + '">' +
          '<label for="ad2">Descrizione breve</label><input id="ad2" type="text" maxlength="160" value="' + esc(a.note || '') + '">' +
          '<label for="ac2">Categoria</label><select id="ac2">' + opts(CATS, a.category) + '</select><label for="al2">Chi può usarla</label><select id="al2">' + opts(LEVELS, a.access) + '</select>' +
          '<div class="btns" style="margin-top:10px"><button class="btn primary" type="button" id="asave">Salva</button><a class="btn" href="' + esc(a.url) + '" target="_blank" rel="noopener">Apri l\'app</a></div><p class="msg" id="amsg" role="status"></p></div>' +
          '<div class="card"><h3>Sostituisci i file</h3><p class="msg" ' + muted + '>Carica la nuova versione (.html o .zip): nome, testi, immagini e impostazioni restano come sono. Ora: ' + (a.size >= 1048576 ? (a.size / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(a.size / 1024)) + ' KB') + '.</p>' +
          '<input type="file" id="rf" accept=".html,.htm,.zip"><div class="btns" style="margin-top:10px"><button class="btn primary" type="button" id="rup">Sostituisci</button></div><p class="msg" id="rmsg" role="status"></p></div>' +
          '<div class="card"><h3>Elimina</h3><p class="msg" ' + muted + '>Toglie l\'app dal server insieme alla sua scheda. Non si può annullare.</p><div class="btns"><button class="btn danger" type="button" id="adel">Elimina l\'app</button></div></div>'
        : '<div class="card"><h3>Dati dell\'app</h3><p class="msg" ' + muted + '>Questa è un\'app di serie: nome, categoria e livello di accesso li cambio io nel programma. Dimmi cosa vuoi modificare.</p></div>') + '</div>';
    const say = (id, m, cls) => { const e = $('#' + id); if (e) { e.className = 'msg ' + (cls || 'err'); e.textContent = m; } };
    const run = async (msgId, fn, okText) => { try { await fn(); if (okText) say(msgId, okText, 'ok'); } catch (x) { if (!x.locked) say(msgId, x.message); } };
    $('#vsave').onclick = () => run('vmsg', () => sj('PUT', '/showcase/' + id, { show: $('#vs').checked, featured: $('#vf').checked, tagline: $('#vt').value, description: $('#vd').value, emoji: $('#ve').value, highlights: $('#vh').value.split('\n').map((x) => x.trim()).filter(Boolean) }), 'Salvato.');
    const upImg = (inputId, path, msg) => run(msg, async () => { const f = $('#' + inputId).files[0]; if (!f) throw new Error('Scegli un\'immagine.'); const fd = new FormData(); fd.append('file', f); await sj('POST', path, fd); await appEdit(id); });
    $('#fi').onchange = () => upImg('fi', '/showcase/' + id + '/icon', 'imsg');
    $('#fsadd').onclick = () => upImg('fs', '/showcase/' + id + '/image', 'imsg');
    const fd1 = $('#fidel'); if (fd1) fd1.onclick = () => run('imsg', async () => { await sj('DELETE', '/showcase/' + id + '/icon'); await appEdit(id); });
    app.querySelectorAll('[data-imgdel]').forEach((b) => { b.onclick = () => run('imsg', async () => { await sj('DELETE', '/showcase/' + id + '/image/' + b.dataset.imgdel); await appEdit(id); }); });
    if (a.custom) {
      $('#asave').onclick = () => run('amsg', () => sj('PATCH', '/apps/custom/' + id, { name: $('#an2').value, note: $('#ad2').value, category: $('#ac2').value, access: $('#al2').value }), 'Salvato.');
      $('#rup').onclick = () => run('rmsg', async () => { const f = $('#rf').files[0]; if (!f) throw new Error('Scegli il file.'); const fd = new FormData(); fd.append('file', f); $('#rup').disabled = true; try { await sj('POST', '/apps/custom/' + id + '/files', fd); } finally { $('#rup').disabled = false; } await appEdit(id); say('rmsg', 'Sostituita. Ricarica la pagina dell\'app per vedere la nuova versione.', 'ok'); });
      const del = $('#adel'); del.onclick = () => { if (!del.dataset.arm) { del.dataset.arm = '1'; del.textContent = 'Sicuro? Tocca ancora'; setTimeout(() => { delete del.dataset.arm; del.textContent = 'Elimina l\'app'; }, 3500); return; } run('amsg', async () => { await sj('DELETE', '/apps/custom/' + id); location.hash = '#impostazioni/app'; }); };
    }
  }

  async function appsPage() {
    app.innerHTML = head('Carica una nuova app e scegli dove va', 'App', 'impostazioni') + '<div class="list">' +
      '<div class="card"><h3>Carica una nuova app</h3>' +
      '<p class="msg" ' + muted + '>Una pagina <b>.html</b> oppure una cartella compressa <b>.zip</b> che contiene <b>index.html</b>. Solo contenuti web (pagine, immagini, audio, video).</p>' +
      '<label for="an">Nome</label><input id="an" type="text" maxlength="60" autocomplete="off">' +
      '<label for="ad">Descrizione (una riga)</label><input id="ad" type="text" maxlength="160" autocomplete="off">' +
      '<label for="ac">Categoria</label><select id="ac">' + opts(CATS, 'tools') + '</select>' +
      '<label for="al">Chi può usarla</label><select id="al">' + opts(LEVELS, 'staff') + '</select>' +
      '<label for="af">File</label><input id="af" type="file" accept=".html,.htm,.zip">' +
      '<div class="btns" style="margin-top:10px"><button class="btn primary" type="button" id="aup">Carica</button></div><p class="msg" id="aumsg" role="status"></p></div>' +
      '<div class="card" id="alist"><h3>Tutte le app</h3><p class="empty">Carico…</p></div></div>';
    const say = (t, cls) => { const m = $('#aumsg'); m.className = 'msg ' + (cls || 'err'); m.textContent = t; };
    $('#aup').addEventListener('click', async () => {
      const f = $('#af').files[0];
      if (!$('#an').value.trim()) return say('Scrivi il nome dell\'app.');
      if (!f) return say('Scegli il file da caricare.');
      const fd = new FormData(); fd.append('name', $('#an').value); fd.append('note', $('#ad').value); fd.append('category', $('#ac').value); fd.append('access', $('#al').value); fd.append('file', f);
      $('#aup').disabled = true; say('Carico…', '');
      try { const j = await appCall('POST', '', fd); say('Caricata: ' + j.app.name + '. La trovi in Applicazioni.', 'ok'); $('#an').value = ''; $('#ad').value = ''; $('#af').value = ''; await list(); }
      catch (x) { if (!x.locked) say(x.message); } finally { $('#aup').disabled = false; }
    });
    async function list() {
      const box = $('#alist'); let j;
      try { j = await sj('GET', '/showcase'); } catch (x) { if (!x.locked) box.innerHTML = '<h3>Tutte le app</h3><p class="msg err">' + esc(x.message) + '</p>'; return; }
      box.innerHTML = '<h3>Tutte le app</h3><p class="msg" ' + muted + '>Tocca <b>Modifica</b> per cambiare testi, immagini, categoria e file di un\'app, senza eliminarla.</p>' + j.apps.map((a) =>
        '<div class="row"><div class="t"><b>' + esc(a.name) + '</b><small>' + esc(CAT_SHORT[a.category] || '') + ' · ' + esc(LV_SHORT[a.access] || '') + ' · ' + (a.v.show ? 'In vetrina' : 'Non in vetrina') + (a.custom ? '' : ' · di serie') + '</small></div>' +
        '<div class="btns"><a class="btn small" href="#impostazioni/app/' + esc(a.id) + '">Modifica</a></div></div>').join('');
    }
    list();
  }


  // Piè di pagina con i dati aziendali: campi fissi + voci aggiuntive a piacere
  const FOOT_FIELDS = [['name', 'Nome / ragione sociale'], ['address', 'Indirizzo'], ['piva', 'Partita IVA'], ['cf', 'Codice fiscale'], ['rea', 'REA'], ['pec', 'PEC'], ['tel', 'Telefono'], ['email', 'Email'], ['site', 'Sito web (https://…)'], ['privacy', 'Link alla privacy (https://…)']];
  async function footerPage() {
    app.innerHTML = head('Compaiono in fondo a tutte le pagine dell\'hub', 'Dati aziendali', 'impostazioni') + '<div class="list"><div class="card" id="fcard"><p class="empty">Carico…</p></div></div>';
    let f;
    try { f = (await (await fetch(API + '/footer')).json()).footer; } catch { f = null; }
    const box = $('#fcard'); if (!f) { box.innerHTML = '<p class="msg err">Non riesco a leggere i dati.</p>'; return; }
    const extraRow = (e) => '<div class="row" data-x style="gap:6px"><input type="text" data-xl maxlength="40" placeholder="Nome voce (es. Capitale sociale)" value="' + esc(e.l || '') + '"><input type="text" data-xv maxlength="120" placeholder="Valore" value="' + esc(e.v || '') + '"><button class="btn small danger" type="button" data-xd>✕</button></div>';
    box.innerHTML = '<h3>Dati dell\'azienda</h3>' + FOOT_FIELDS.map(([k, l]) => '<label for="f_' + k + '">' + esc(l) + '</label><input id="f_' + k + '" type="text" maxlength="200" autocomplete="off" value="' + esc(f[k] || '') + '">').join('') +
      '<h3 style="margin-top:16px">Altre voci</h3><p class="msg" ' + muted + '>Aggiungi quello che serve (capitale sociale, codice SDI, iscrizione albo…). Massimo 8.</p><div id="fx">' + (f.extra || []).map(extraRow).join('') + '</div>' +
      '<div class="btns" style="margin-top:10px"><button class="btn small" type="button" id="fadd">+ Aggiungi voce</button><button class="btn primary" type="button" id="fsave">Salva</button></div><p class="msg" id="fmsg" role="status"></p>';
    const say = (t, cls) => { const m = $('#fmsg'); m.className = 'msg ' + (cls || 'err'); m.textContent = t; };
    const wire = () => box.querySelectorAll('[data-xd]').forEach((b) => { b.onclick = () => b.closest('[data-x]').remove(); });
    wire();
    $('#fadd').onclick = () => { if (box.querySelectorAll('[data-x]').length >= 8) return say('Massimo 8 voci.'); $('#fx').insertAdjacentHTML('beforeend', extraRow({})); wire(); };
    $('#fsave').onclick = async () => {
      const body = { extra: [...box.querySelectorAll('[data-x]')].map((r) => ({ l: r.querySelector('[data-xl]').value, v: r.querySelector('[data-xv]').value })) };
      FOOT_FIELDS.forEach(([k]) => { body[k] = $('#f_' + k).value; });
      try {
        const r = await fetch(API + '/footer', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-admin-pin': getAdmin() || '1' }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401) return onLocked(j.error || 'Accedi di nuovo.');
        if (!r.ok) return say(j.error || 'Errore.');
        say('Salvato. Compare in fondo a tutte le pagine.', 'ok');
      } catch { say('Non riesco a salvare.'); }
    };
  }

  function sicurezza(s) {
    app.innerHTML = head('Chi può entrare e chi è entrato', 'Account e sicurezza', 'impostazioni') + '<div class="list">' +
      '<div class="card" id="acc"><h3>Account staff</h3><p class="empty">Carico…</p></div>' +
      (s.accounts ? '' : '<div class="card"><h3>PIN staff</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">' + (s.pinFromHub ? 'Il PIN è stato impostato da qui.' : 'Ora vale il PIN scritto nel file di configurazione del server.') + ' Cambiandolo, il vecchio smette di funzionare.</p>' +
      '<label for="sp">Nuovo PIN (da 6 a 40 caratteri)</label><input id="sp" type="password" autocomplete="new-password">' +
      '<div class="btns" style="margin-top:8px"><button class="btn" type="button" id="spin">Cambia PIN</button></div><p class="msg" id="pmsg" role="status"></p></div>') +
      (s.accounts ? '<div class="card" id="act"><h3>Accessi</h3><p class="empty">Carico…</p></div>' : '') + '</div>';
    loadAccounts(s.accounts);
    if (s.accounts) loadActivity();
    if ($('#spin')) $('#spin').addEventListener('click', async () => {
      const m = $('#pmsg'), np = $('#sp').value;
      if (np.length < 6) { m.className = 'msg err'; m.textContent = 'Servono almeno 6 caratteri.'; return; }
      try { await call('PUT', { newPin: np }); sessionStorage.setItem('hub:admin', np); m.className = 'msg ok'; m.textContent = 'PIN cambiato. Segnalo da qualche parte: non si può rileggere.'; $('#sp').value = ''; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
  }

  async function loadActivity() {
    const box = $('#act'); if (!box) return;
    const r = await authCall('GET', '/activity', null, getAdmin() || '1');
    if (!r.ok) { box.innerHTML = '<h3>Accessi</h3><p class="msg err">' + esc(r.error || 'Errore.') + '</p>'; return; }
    const ses = (r.sessions || []).map((x) => '<div class="row"><div class="t"><b>' + esc(x.name) + (x.current ? ' · questo dispositivo' : '') + '</b><small>' + esc(x.user) + ' · ultimo uso ' + esc(when(x.seen)) + ' · entrato ' + esc(when(x.at)) + '</small></div></div>').join('');
    const log = (r.log || []).map((l) => { const i = l.indexOf(' '); return '<div style="font-size:12px;line-height:1.5;border-top:1px solid var(--line);padding:4px 0"><b>' + esc(when(l.slice(0, i))) + '</b> ' + esc(l.slice(i + 1)) + '</div>'; }).join('');
    box.innerHTML = '<h3>Accessi</h3><p class="msg" ' + muted + '>Sessioni aperte adesso. Si chiudono da sole dopo 12 ore senza usarle.</p>' + (ses || '<p class="empty">Nessuna.</p>') +
      '<div class="btns" style="margin-top:8px"><button class="btn small danger" type="button" id="revoke">Esci da tutti i dispositivi</button></div>' +
      '<h3 style="margin-top:16px">Ultimi eventi</h3>' + (log || '<p class="empty">Ancora nulla.</p>');
    $('#revoke').addEventListener('click', async (e) => {
      const b = e.target; if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = 'Sicuro?'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Esci da tutti i dispositivi'; }, 3500); return; }
      const x = await authCall('POST', '/sessions/revoke', {}, getAdmin() || '1'); if (x.ok) onLocked('Sessioni chiuse. Accedi di nuovo.');
    });
  }

  function materiali(s, L) {
    app.innerHTML = head('Quanto restano i file e quanto possono pesare', 'Eventi e materiali', 'impostazioni') + '<div class="list">' + 
      '<div class="card"><h3>Materiali e limiti</h3>' +
      '<label for="sd">Giorni di conservazione dopo l\'evento</label><input id="sd" inputmode="numeric" value="' + esc(L.retentionDays) + '">' +
      '<label for="sf">Dimensione massima di un file (GB)</label><input id="sf" inputmode="decimal" value="' + gb(L.maxFileMb) + '">' +
      '<label for="sq">Spazio massimo per evento (GB)</label><input id="sq" inputmode="decimal" value="' + gb(L.eventQuotaMb) + '">' +
      '<p class="msg" style="min-height:0;margin:6px 0 0;font-weight:500;color:var(--muted)">I giorni valgono per gli eventi creati da ora in poi. I limiti valgono subito.</p>' +
      '<div class="btns" style="margin-top:8px"><button class="btn primary" type="button" id="ssave">Salva</button></div><p class="msg" id="smsg" role="status"></p></div>' + '</div>';
    $('#ssave').addEventListener('click', async () => {
      const m = $('#smsg'); m.className = 'msg'; m.textContent = 'Salvo…';
      const d = Number($('#sd').value), f = toMb($('#sf').value), q = toMb($('#sq').value);
      if (!Number.isInteger(d) || d < 1 || !(f >= 1) || !(q >= 1)) { m.className = 'msg err'; m.textContent = 'Controlla i numeri: giorni interi, GB maggiori di zero.'; return; }
      if (f > q) { m.className = 'msg err'; m.textContent = 'Un file non può essere più grande dello spazio dell\'evento.'; return; }
      try { await call('PUT', { limits: { retentionDays: d, maxFileMb: f, eventQuotaMb: q } }); m.className = 'msg ok'; m.textContent = 'Salvato.'; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
  }

  function server(s, B) {
    const disk = s.disk ? '<p class="msg" style="font-weight:500;margin:0 0 4px">Spazio libero sul server: <strong>' + fmt(s.disk.freeBytes) + '</strong> su ' + fmt(s.disk.totalBytes) + '. Materiali degli eventi: ' + fmt(s.usedBytes) + '.</p>' +
      '<div style="height:8px;background:var(--bg);border-radius:4px;overflow:hidden"><div style="height:100%;width:' + Math.min(100, Math.round(((s.disk.totalBytes - s.disk.freeBytes) / s.disk.totalBytes) * 100)) + '%;background:var(--ink)"></div></div>' : '<p class="msg" style="font-weight:500">Spazio sul disco non disponibile.</p>';
    const warn = s.disk && s.disk.freeBytes / s.disk.totalBytes < 0.1;
    const backup = !B.found ? '<p class="msg" ' + muted + '>Non trovo la cartella delle copie. È normale in prova: sul server si crea con l\'installazione.</p>'
      : !B.last ? '<p class="msg err">Nessuna copia ancora: la prima parte alle 3:30.</p>'
      : '<p class="msg' + (B.ok ? ' ok' : ' err') + '" style="min-height:0;margin:0 0 6px;font-weight:600">Ultima copia: ' + esc(B.last) + ' (' + (B.ageHours < 1 ? 'meno di un\'ora fa' : B.ageHours + ' ore fa') + ')' + (B.ok ? '' : ' · troppo vecchia, controlla il lavoro notturno') + '</p>' +
        '<p class="msg" ' + muted + '>Copie conservate: ' + B.count + ' (14 giorni). Dati dell\'ultima copia: ' + fmt(B.bytes) + ' (i materiali caricati sono copiati a parte, senza occupare spazio doppio).</p>';
    app.innerHTML = head('Spazio, copie di sicurezza e stato', 'Server e backup', 'impostazioni') + '<div class="list">' +
      '<div class="card"><h3>Spazio</h3>' + disk + (warn ? '<p class="msg err">Lo spazio sta finendo: libera materiali vecchi o amplia il disco.</p>' : '') + '</div>' +
      '<div class="card"><h3>Copie di sicurezza</h3>' + backup + '<p class="msg" ' + muted + '>Ogni notte alle 3:30. Le copie stanno sullo stesso server: per un guasto grave serve anche una copia altrove (<b>OFFSITE</b> nel file di configurazione).</p></div>' +
      '<div class="card"><h3>Programma</h3><p class="msg" ' + muted + '>In funzione da ' + (s.server ? s.server.uptimeHours : '?') + ' ore · Node ' + esc(s.server ? s.server.node : '?') + '</p></div></div>';
  }
  return { open };
}
