/* Wallet Calendario: copia di sola lettura di Google Calendar (via indirizzo iCal), con avviso sugli accavallamenti. */
import { $, esc, API } from './util.js?v=mx3iyekv';

export function createCalendario({ app, hero, getAdmin, getEvents, onLocked }) {
  const call = async (method, body, qs = '') => {
    const r = await fetch(API + '/calendar' + qs, { method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'PIN non corretto.'); throw Object.assign(new Error('PIN'), { locked: true }); }
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j;
  };
  const tz = 'Europe/Rome';
  const dayKey = (iso) => (iso.length === 10 ? iso : new Date(iso).toLocaleDateString('sv-SE', { timeZone: tz }));
  const hhmm = (iso) => new Date(iso).toLocaleTimeString('it-IT', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const dayName = (k) => new Date(k + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
  const addDay = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ago = (iso) => { if (!iso) return 'mai'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'adesso' : m < 60 ? m + ' min fa' : Math.round(m / 60) + ' h fa'; };
  const head = () => hero('var(--c5)', '03 · Calendario', 'Calendario', 'Da Google Calendar, in sola lettura', true).replace('data-go=""', 'data-go=""');

  function connectForm(msg) {
    app.innerHTML = head() + '<div class="list"><form class="card" id="cf" autocomplete="off"><h3 style="margin-top:0">Collega Google Calendar</h3>' +
      '<ol class="help" style="margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.55;font-weight:500">' +
      '<li>Su Google Calendar (da computer) apri le impostazioni del calendario da collegare.</li>' +
      '<li>Vai in "Integra calendario" e copia l\'<b>Indirizzo segreto in formato iCal</b>.</li>' +
      '<li>Incollalo qui sotto. Resta salvato solo sul server, mai nelle pagine.</li></ol>' +
      '<label for="iu">Indirizzo iCal</label><input type="url" id="iu" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" required>' +
      '<div class="btns"><button class="btn primary" type="submit">Collega</button></div><p class="msg' + (msg ? ' err' : '') + '" id="im" role="status">' + esc(msg || '') + '</p></form></div>';
    $('#cf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const m = $('#im'), b = $('#cf button'); b.disabled = true; m.className = 'msg'; m.textContent = 'Collego e leggo il calendario…';
      try { draw(await call('PUT', { url: $('#iu').value.trim() })); } catch (x) { if (!x.locked) { b.disabled = false; m.className = 'msg err'; m.textContent = x.message; } }
    });
  }

  function draw(st) {
    if (!st.connected) return connectForm('');
    const evs = st.events, ov = st.overlaps || {}, byUid = new Map(evs.map((e) => [e.uid, e]));
    const todayK = dayKey(new Date().toISOString());
    const days = new Map();
    for (const e of evs) {
      const s = dayKey(e.start); let en = dayKey(e.end); if (en < s) en = s;
      for (let k = s, i = 0; k <= en && i < 31; k = addDay(k, 1), i++) { if (k < todayK) continue; if (!days.has(k)) days.set(k, []); days.get(k).push(e); }
    }
    const keys = [...days.keys()].sort();
    const hub = getEvents().filter((e) => !e.purged && e.date);
    const nOv = Object.keys(ov).filter((u) => dayKey(byUid.get(u).start) >= todayK).length;
    app.innerHTML = head() + '<div class="list"><div class="card">' +
      '<p class="msg" style="margin:0;font-weight:700">' + (nOv ? '<span style="color:var(--bad)">' + nOv + (nOv === 1 ? ' impegno si accavalla' : ' impegni si accavallano') + '</span>' : 'Nessun accavallamento') + '</p>' +
      '<p class="msg" style="margin:6px 0 0;font-weight:500;color:var(--muted)">Aggiornato ' + esc(ago(st.syncedAt)) + '. Si aggiorna da solo; gli impegni passati spariscono.</p>' +
      (st.error ? '<p class="msg err" style="margin:6px 0 0">' + esc(st.error) + '</p>' : '') +
      '<div class="btns" style="margin-top:10px"><button class="btn small primary" type="button" id="rf">Aggiorna ora</button><button class="btn small danger" type="button" id="dc">Scollega</button></div></div>' +
      (keys.length ? keys.map((k) => '<div class="card" style="margin-top:10px"><h3 style="margin-top:0">' + esc(dayName(k)) + (k === todayK ? ' · oggi' : '') + '</h3>' +
        days.get(k).map((e) => {
          const clash = (ov[e.uid] || []).map((u) => byUid.get(u)).filter(Boolean);
          return '<div class="row" style="align-items:flex-start"><div class="t"><b>' + esc(e.title) + '</b><small>' + (e.allDay ? 'Tutto il giorno' : esc(hhmm(e.start) + ' – ' + hhmm(e.end))) + (e.location ? ' · ' + esc(e.location) : '') + '</small>' +
            (clash.length ? '<small style="display:block;color:var(--bad);font-weight:700">Si accavalla con: ' + esc(clash.map((c) => c.title).join(', ')) + '</small>' : '') + '</div></div>';
        }).join('') +
        hub.filter((h) => h.date === k).map((h) => '<div class="row"><div class="t"><small>Evento nell\'hub</small><b>' + esc(h.name) + '</b></div><a class="btn small" href="#evento/' + esc(h.code) + '">Apri</a></div>').join('') + '</div>').join('')
        : '<div class="card" style="margin-top:10px"><p class="empty">Nessun impegno nei prossimi mesi.</p></div>') + '</div>';
    $('#rf').addEventListener('click', async (ev) => { ev.target.disabled = true; ev.target.textContent = 'Aggiorno…'; try { draw(await call('GET', null, '?refresh=1')); } catch (x) { if (!x.locked) { ev.target.textContent = 'Errore'; } } });
    $('#dc').addEventListener('click', async (ev) => {
      const b = ev.target; if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = 'Scollego davvero?'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Scollega'; }, 3000); return; }
      try { await call('DELETE'); connectForm(''); } catch { /* ignora */ }
    });
  }

  async function open() {
    app.innerHTML = head() + '<div class="list"><div class="card"><p class="empty">Carico il calendario…</p></div></div>';
    try { draw(await call('GET')); } catch (x) { if (!x.locked) app.innerHTML = head() + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; }
  }
  return { open };
}
