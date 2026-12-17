/* Impostazioni: PIN staff, durata dei materiali e limiti di spazio. Solo sul server nuovo (VPS). */
import { $, esc, API } from './util.js?v=mxrdwlgs';
import { authCall } from './accesso.js?v=mxrdwlgs';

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
  const head = (sub) => hero('var(--c1)', '06 · Impostazioni', 'Impostazioni', sub, true).replace('data-go=""', 'data-go=""');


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

  async function open() {
    app.innerHTML = head('Caricamento…') + '<div class="list"></div>';
    let s;
    try { s = await call('GET'); } catch (x) { if (!x.locked) app.innerHTML = head('') + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; return; }
    const L = s.limits;
    const disk = s.disk ? '<p class="msg" style="font-weight:500;margin:0 0 4px">Spazio libero sul server: <strong>' + fmt(s.disk.freeBytes) + '</strong> su ' + fmt(s.disk.totalBytes) + '. Materiali degli eventi: ' + fmt(s.usedBytes) + '.</p>' +
      '<div style="height:8px;background:var(--bg);border-radius:4px;overflow:hidden"><div style="height:100%;width:' + Math.min(100, Math.round(((s.disk.totalBytes - s.disk.freeBytes) / s.disk.totalBytes) * 100)) + '%;background:var(--ink)"></div></div>' : '<p class="msg" style="font-weight:500">Spazio sul disco non disponibile.</p>';
    app.innerHTML = head('Account, conservazione e limiti') + '<div class="list">' +
      '<div class="card"><h3>Spazio</h3>' + disk + '</div>' +
      '<div class="card"><h3>Materiali e limiti</h3>' +
      '<label for="sd">Giorni di conservazione dopo l\'evento</label><input id="sd" inputmode="numeric" value="' + esc(L.retentionDays) + '">' +
      '<label for="sf">Dimensione massima di un file (GB)</label><input id="sf" inputmode="decimal" value="' + gb(L.maxFileMb) + '">' +
      '<label for="sq">Spazio massimo per evento (GB)</label><input id="sq" inputmode="decimal" value="' + gb(L.eventQuotaMb) + '">' +
      '<p class="msg" style="min-height:0;margin:6px 0 0;font-weight:500;color:var(--muted)">I giorni valgono per gli eventi creati da ora in poi. I limiti valgono subito.</p>' +
      '<div class="btns" style="margin-top:8px"><button class="btn primary" type="button" id="ssave">Salva</button></div><p class="msg" id="smsg" role="status"></p></div>' +
      '<div class="card" id="acc"><h3>Account staff</h3><p class="empty">Carico…</p></div>' +
      (s.accounts ? '' :       '<div class="card"><h3>PIN staff</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">' + (s.pinFromHub ? 'Il PIN è stato impostato da qui.' : 'Ora vale il PIN scritto nel file di configurazione del server.') + ' Cambiandolo, il vecchio smette di funzionare.</p>' +
      '<label for="sp">Nuovo PIN (da 6 a 40 caratteri)</label><input id="sp" type="password" autocomplete="new-password">' +
      '<div class="btns" style="margin-top:8px"><button class="btn" type="button" id="spin">Cambia PIN</button></div><p class="msg" id="pmsg" role="status"></p></div>') +
      '<div class="card"><h3>Calendario</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">' + (s.calendar ? 'Collegato a Google Calendar.' : 'Non ancora collegato.') + ' Si gestisce dal wallet Calendario.</p><div class="btns"><a class="btn" href="#calendario">Vai al Calendario</a></div></div></div>';
    loadAccounts(s.accounts);
    $('#ssave').addEventListener('click', async () => {
      const m = $('#smsg'); m.className = 'msg'; m.textContent = 'Salvo…';
      const d = Number($('#sd').value), f = toMb($('#sf').value), q = toMb($('#sq').value);
      if (!Number.isInteger(d) || d < 1 || !(f >= 1) || !(q >= 1)) { m.className = 'msg err'; m.textContent = 'Controlla i numeri: giorni interi, GB maggiori di zero.'; return; }
      if (f > q) { m.className = 'msg err'; m.textContent = 'Un file non può essere più grande dello spazio dell\'evento.'; return; }
      try { await call('PUT', { limits: { retentionDays: d, maxFileMb: f, eventQuotaMb: q } }); m.className = 'msg ok'; m.textContent = 'Salvato.'; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
    if ($('#spin')) $('#spin').addEventListener('click', async () => {
      const m = $('#pmsg'), np = $('#sp').value;
      if (np.length < 6) { m.className = 'msg err'; m.textContent = 'Servono almeno 6 caratteri.'; return; }
      try { await call('PUT', { newPin: np }); sessionStorage.setItem('hub:admin', np); m.className = 'msg ok'; m.textContent = 'PIN cambiato. Segnalo da qualche parte: non si può rileggere.'; $('#sp').value = ''; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
  }
  return { open };
}
