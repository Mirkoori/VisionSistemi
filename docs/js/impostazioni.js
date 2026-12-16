/* Impostazioni: PIN staff, durata dei materiali e limiti di spazio. Solo sul server nuovo (VPS). */
import { $, esc, API } from './util.js?v=mxqau6tj';

const gb = (mb) => String(Math.round((mb / 1024) * 100) / 100).replace('.', ',');
const toMb = (v) => Math.round(Number(String(v).replace(',', '.')) * 1024);
const fmt = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1048576) + ' MB');

export function createImpostazioni({ app, hero, getAdmin, onLocked }) {
  async function call(method, body) {
    const r = await fetch(API + '/settings', { method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'PIN non corretto.'); throw Object.assign(new Error('PIN'), { locked: true }); }
    if (r.status === 404) throw new Error('Queste impostazioni sono disponibili solo sul server nuovo (VPS).');
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  }
  const head = (sub) => hero('var(--c1)', '06 · Impostazioni', 'Impostazioni', sub, true).replace('data-go=""', 'data-go=""');

  async function open() {
    app.innerHTML = head('Caricamento…') + '<div class="list"></div>';
    let s;
    try { s = await call('GET'); } catch (x) { if (!x.locked) app.innerHTML = head('') + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; return; }
    const L = s.limits;
    const disk = s.disk ? '<p class="msg" style="font-weight:500;margin:0 0 4px">Spazio libero sul server: <strong>' + fmt(s.disk.freeBytes) + '</strong> su ' + fmt(s.disk.totalBytes) + '. Materiali degli eventi: ' + fmt(s.usedBytes) + '.</p>' +
      '<div style="height:8px;background:var(--bg);border-radius:4px;overflow:hidden"><div style="height:100%;width:' + Math.min(100, Math.round(((s.disk.totalBytes - s.disk.freeBytes) / s.disk.totalBytes) * 100)) + '%;background:var(--ink)"></div></div>' : '<p class="msg" style="font-weight:500">Spazio sul disco non disponibile.</p>';
    app.innerHTML = head('PIN, conservazione e limiti') + '<div class="list">' +
      '<div class="card"><h3>Spazio</h3>' + disk + '</div>' +
      '<div class="card"><h3>Materiali e limiti</h3>' +
      '<label for="sd">Giorni di conservazione dopo l\'evento</label><input id="sd" inputmode="numeric" value="' + esc(L.retentionDays) + '">' +
      '<label for="sf">Dimensione massima di un file (GB)</label><input id="sf" inputmode="decimal" value="' + gb(L.maxFileMb) + '">' +
      '<label for="sq">Spazio massimo per evento (GB)</label><input id="sq" inputmode="decimal" value="' + gb(L.eventQuotaMb) + '">' +
      '<p class="msg" style="min-height:0;margin:6px 0 0;font-weight:500;color:var(--muted)">I giorni valgono per gli eventi creati da ora in poi. I limiti valgono subito.</p>' +
      '<div class="btns" style="margin-top:8px"><button class="btn primary" type="button" id="ssave">Salva</button></div><p class="msg" id="smsg" role="status"></p></div>' +
      '<div class="card"><h3>PIN staff</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">' + (s.pinFromHub ? 'Il PIN è stato impostato da qui.' : 'Ora vale il PIN scritto nel file di configurazione del server.') + ' Cambiandolo, il vecchio smette di funzionare.</p>' +
      '<label for="sp">Nuovo PIN (da 6 a 40 caratteri)</label><input id="sp" type="password" autocomplete="new-password">' +
      '<div class="btns" style="margin-top:8px"><button class="btn" type="button" id="spin">Cambia PIN</button></div><p class="msg" id="pmsg" role="status"></p></div>' +
      '<div class="card"><h3>Calendario</h3><p class="msg" style="min-height:0;margin:0 0 6px;font-weight:500;color:var(--muted)">' + (s.calendar ? 'Collegato a Google Calendar.' : 'Non ancora collegato.') + ' Si gestisce dal wallet Calendario.</p><div class="btns"><a class="btn" href="#calendario">Vai al Calendario</a></div></div></div>';
    $('#ssave').addEventListener('click', async () => {
      const m = $('#smsg'); m.className = 'msg'; m.textContent = 'Salvo…';
      const d = Number($('#sd').value), f = toMb($('#sf').value), q = toMb($('#sq').value);
      if (!Number.isInteger(d) || d < 1 || !(f >= 1) || !(q >= 1)) { m.className = 'msg err'; m.textContent = 'Controlla i numeri: giorni interi, GB maggiori di zero.'; return; }
      if (f > q) { m.className = 'msg err'; m.textContent = 'Un file non può essere più grande dello spazio dell\'evento.'; return; }
      try { await call('PUT', { limits: { retentionDays: d, maxFileMb: f, eventQuotaMb: q } }); m.className = 'msg ok'; m.textContent = 'Salvato.'; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
    $('#spin').addEventListener('click', async () => {
      const m = $('#pmsg'), np = $('#sp').value;
      if (np.length < 6) { m.className = 'msg err'; m.textContent = 'Servono almeno 6 caratteri.'; return; }
      try { await call('PUT', { newPin: np }); sessionStorage.setItem('hub:admin', np); m.className = 'msg ok'; m.textContent = 'PIN cambiato. Segnalo da qualche parte: non si può rileggere.'; $('#sp').value = ''; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
  }
  return { open };
}
