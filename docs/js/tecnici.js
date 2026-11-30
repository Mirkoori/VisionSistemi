/* Contatti · Tecnici: rubrica dei tecnici che lavorano con noi, con invio del link di un evento. */
import { $, esc, API } from './util.js?v=mx3j2z8t';

export function createTecnici({ app, hero, getAdmin, getEvents, onLocked, buildMessage, waNumber, copyText }) {
  let techs = []; let send = null; // send = { id, code }
  const call = async (method, body) => {
    const r = await fetch(API + '/technicians', { method, headers: { 'x-admin-pin': getAdmin(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { onLocked(j.error || 'PIN non corretto.'); throw Object.assign(new Error('PIN'), { locked: true }); }
    if (!r.ok) throw new Error(j.error || 'Errore.');
    return j.technicians;
  };
  const head = (title, sub, back) => hero('var(--c2)', 'Tecnici', title, sub, true).replace('data-go=""', 'data-go="' + back + '"');
  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const evOptions = () => getEvents().filter((e) => !e.purged);

  async function list() {
    send = null;
    app.innerHTML = head('Tecnici', 'Chi lavora con noi', 'contatti') + '<div class="list"><div class="card"><p class="empty">Carico…</p></div></div>';
    try { techs = await call('GET'); } catch (x) { if (!x.locked) app.innerHTML = head('Tecnici', '', 'contatti') + '<div class="list"><div class="card"><p class="msg err">' + esc(x.message) + '</p></div></div>'; return; }
    drawList();
  }

  function row(t) {
    const bits = [t.title, t.phone, t.email].filter(Boolean).join(' · ');
    let h = '<div class="row" style="align-items:flex-start"><div class="t"><b>' + esc(t.name || t.email || t.phone) + '</b><small>' + esc(bits) + '</small>' + (t.note ? '<small style="display:block">' + esc(t.note) + '</small>' : '') + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><a class="btn small" href="#contatti/tecnici/' + esc(t.id) + '">Modifica</a>' +
      '<button class="btn small primary" type="button" data-tsend="' + esc(t.id) + '">Invia link</button></div></div>';
    if (send && send.id === t.id) h += panel(t);
    return h;
  }

  function panel(t) {
    const evs = evOptions();
    if (!evs.length) return '<div style="background:var(--bg);border-radius:4px;padding:12px;margin:8px 0 4px"><p class="msg" style="margin:0">Non ci sono eventi attivi: crea prima un evento.</p></div>';
    const e = evs.find((x) => x.code === send.code);
    let h = '<div style="background:var(--bg);border-radius:4px;padding:12px;margin:8px 0 4px"><label for="te">Per quale evento?</label><select id="te"><option value="">Scegli l\'evento</option>' +
      evs.map((x) => '<option value="' + esc(x.code) + '"' + (e && e.code === x.code ? ' selected' : '') + '>' + esc(x.name + (x.date ? ' · ' + x.date : '')) + '</option>').join('') + '</select>';
    if (e) {
      const m = buildMessage(e, { ...t, role: 'tecnico' });
      const chans = [];
      if (t.email) chans.push('<button class="btn small primary" type="button" data-tch="mail">Email</button>');
      if (t.phone) chans.push('<button class="btn small primary" type="button" data-tch="wa">WhatsApp</button><button class="btn small" type="button" data-tch="sms">SMS</button>');
      chans.push('<button class="btn small" type="button" data-tch="copy">Copia</button><button class="btn small" type="button" data-tch="close">Chiudi</button>');
      h += '<label for="tm">Messaggio (puoi modificarlo)</label><textarea id="tm" rows="9" style="font-size:13px">' + esc(m.body) + '</textarea>' +
        '<p class="msg" style="min-height:0;margin:4px 0 0;font-weight:500;color:var(--muted)">Un solo messaggio con link e PIN: con questo il tecnico entra come service e può caricare e scaricare i materiali.</p>' +
        '<div class="btns" style="margin-top:8px">' + chans.join('') + '</div><p class="msg" id="tmsg" role="status"></p>';
    }
    return h + '</div>';
  }

  function drawList() {
    app.innerHTML = head('Tecnici', 'Chi lavora con noi', 'contatti') + '<div class="list">' +
      '<a class="btn primary" href="#contatti/tecnici/nuovo" style="display:block;text-align:center;margin-bottom:6px">Nuovo tecnico</a>' +
      (techs.length ? '<div class="card"><input type="search" id="tq" placeholder="Cerca nome, specialità, telefono…" autocomplete="off" aria-label="Cerca"><p class="msg" id="tn" style="margin:8px 0 0;font-weight:700"></p></div>' : '') +
      '<div id="tl"></div></div>';
    const draw = () => {
      const q = norm(($('#tq') || {}).value).split(/\s+/).filter(Boolean);
      const rows = techs.filter((t) => q.every((w) => norm([t.name, t.title, t.email, t.phone, t.note].join(' ')).includes(w)));
      if ($('#tn')) $('#tn').textContent = rows.length === techs.length ? techs.length + (techs.length === 1 ? ' tecnico' : ' tecnici') : rows.length + ' di ' + techs.length;
      $('#tl').innerHTML = rows.length ? '<div class="card" style="margin-top:10px">' + rows.map(row).join('') + '</div>'
        : '<div class="card" style="margin-top:10px"><p class="empty">' + (techs.length ? 'Nessun tecnico trovato.' : 'Ancora nessun tecnico. Aggiungi chi lavora con te: poi gli mandi il link di un evento in un tocco.') + '</p></div>';
      wire();
    };
    const wire = () => {
      app.querySelectorAll('[data-tsend]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.tsend; send = send && send.id === id ? null : { id, code: '' }; draw(); }));
      const sel = $('#te'); if (sel) sel.addEventListener('change', () => { send.code = sel.value; draw(); });
      const t = send && techs.find((x) => x.id === send.id), e = t && getEvents().find((x) => x.code === send.code);
      app.querySelectorAll('[data-tch]').forEach((b) => b.addEventListener('click', async () => {
        const ch = b.dataset.tch, text = $('#tm').value, m = buildMessage(e, { ...t, role: 'tecnico' }), msg = $('#tmsg');
        if (ch === 'close') { send = null; return draw(); }
        if (ch === 'copy') { const ok = await copyText(text); msg.className = 'msg ' + (ok ? 'ok' : 'err'); msg.textContent = ok ? 'Messaggio copiato.' : 'Non riesco a copiare: selezionalo a mano.'; return; }
        window.open(ch === 'mail' ? 'mailto:' + encodeURIComponent(t.email) + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(text)
          : ch === 'wa' ? 'https://wa.me/' + waNumber(t.phone) + '?text=' + encodeURIComponent(text)
          : 'sms:' + t.phone.replace(/[^\d+]/g, '') + '?&body=' + encodeURIComponent(text), '_blank');
        send = null; draw();
      }));
    };
    const q = $('#tq'); if (q) q.addEventListener('input', draw);
    draw();
  }

  async function form(id) {
    if (!techs.length) { try { techs = await call('GET'); } catch (x) { if (x.locked) return; } }
    const cur = id && id !== 'nuovo' ? techs.find((x) => x.id === id) : null;
    if (id !== 'nuovo' && !cur) { location.hash = '#contatti/tecnici'; return; }
    const v = (k) => esc(cur ? cur[k] || '' : '');
    app.innerHTML = head(cur ? 'Modifica tecnico' : 'Nuovo tecnico', '', 'contatti/tecnici') + '<div class="list"><form class="card" id="tf" autocomplete="off">' +
      '<label>Nome</label><input type="text" name="name" maxlength="80" placeholder="Nome e cognome" value="' + v('name') + '">' +
      '<label>Specialità</label><input type="text" name="title" maxlength="80" placeholder="Es. Audio, video, luci, regia" value="' + v('title') + '">' +
      '<label>Telefono</label><input type="tel" name="phone" maxlength="30" placeholder="Telefono (anche WhatsApp)" value="' + v('phone') + '">' +
      '<label>Email</label><input type="email" name="email" maxlength="120" placeholder="Email" value="' + v('email') + '">' +
      '<label>Note</label><textarea name="note" maxlength="300" rows="3" style="min-height:80px" placeholder="Disponibilità, mezzi, altro da ricordare">' + v('note') + '</textarea>' +
      '<div class="btns"><button class="btn primary" type="submit">' + (cur ? 'Salva modifiche' : 'Salva tecnico') + '</button>' + (cur ? '<button class="btn danger" type="button" id="td">Elimina</button>' : '') + '</div><p class="msg" id="tfm" role="status"></p></form></div>';
    const m = $('#tfm');
    $('#tf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const d = new FormData(ev.target), g = (k) => String(d.get(k) || '').trim();
      const t = { name: g('name'), title: g('title'), phone: g('phone'), email: g('email'), note: g('note') };
      if (!t.name && !t.email && !t.phone) { m.className = 'msg err'; m.textContent = 'Scrivi almeno un nome, un\'email o un telefono.'; return; }
      if (t.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email)) { m.className = 'msg err'; m.textContent = 'L\'email non sembra corretta.'; return; }
      try { techs = await call('PUT', { technicians: cur ? techs.map((x) => (x.id === cur.id ? { ...x, ...t } : x)) : [...techs, t] }); location.hash = '#contatti/tecnici'; }
      catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
    const del = $('#td'); if (del) del.addEventListener('click', async () => {
      if (!del.dataset.arm) { del.dataset.arm = '1'; del.textContent = 'Elimina davvero?'; setTimeout(() => { delete del.dataset.arm; del.textContent = 'Elimina'; }, 3000); return; }
      try { techs = await call('PUT', { technicians: techs.filter((x) => x.id !== cur.id) }); location.hash = '#contatti/tecnici'; } catch (x) { if (!x.locked) { m.className = 'msg err'; m.textContent = x.message; } }
    });
  }
  return { list, form };
}
