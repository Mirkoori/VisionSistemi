/* Accesso dello staff: nome utente e password, poi il codice dell'app (verifica in due passaggi).
   Funziona solo con il server nuovo (VPS). Sul vecchio servizio resta il PIN. */
import { $, esc, API, copyText } from './util.js?v=mxrecdwn';

export async function authState() {
  try {
    const r = await fetch(API + '/auth/me', { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.accounts === 'boolean' ? j : null;
  } catch { return null; }
}

/** chiamata alle funzioni degli account; j.error è già in italiano */
export async function authCall(method, sub, body, adminMark = '1') {
  const r = await fetch(API + '/auth' + sub, { method, headers: { 'x-admin-pin': adminMark, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, ...j };
}

async function qrSvg(text) {
  const { default: qrcode } = await import('./vendor/qrcode.js?v=mxrecdwn');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 5, margin: 3, scalable: true, alt: 'Codice QR per l\'app di verifica' });
}
const group = (s) => s.replace(/(.{4})/g, '$1 ').trim();

export function loginScreen({ app, vlogo, msg, onDone }) {
  let pending = '';
  const shell = (inner, m, cls = '') => {
    app.innerHTML = '<div class="hero plain">' + vlogo() + '<h1 class="big">Hub<br>Vision</h1><p class="sub">Area riservata allo staff</p></div><div class="list">' + inner +
      '<p class="msg' + (cls ? ' ' + cls : '') + '" id="lm" role="status">' + esc(m || '') + '</p></div>';
  };
  const setMsg = (t, cls = 'err') => { const el = $('#lm'); if (el) { el.className = 'msg ' + cls; el.textContent = t; } };

  const stepPassword = (m) => {
    shell('<form class="card" id="lf" autocomplete="on"><label for="lu">Nome utente</label><input id="lu" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>' +
      '<label for="lp">Password</label><input id="lp" name="password" type="password" autocomplete="current-password" required>' +
      '<div class="btns"><button class="btn primary" type="submit">Continua</button></div></form>', m, m ? 'err' : '');
    $('#lu').focus();
    $('#lf').addEventListener('submit', async (e) => {
      e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
      const r = await authCall('POST', '/login', { user: $('#lu').value, password: $('#lp').value }, '');
      b.disabled = false;
      if (!r.ok) return setMsg(r.error || 'Errore.');
      pending = r.pending;
      if (r.step === 'setup') stepSetup(r); else stepCode();
    });
  };

  const codeForm = (label, hint) => '<form class="card" id="cf" autocomplete="off"><label for="cc">' + label + '</label>' +
    '<input id="cc" name="one-time-code" inputmode="text" autocomplete="one-time-code" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="20" required style="font-size:22px;letter-spacing:.2em">' +
    '<p class="msg" style="min-height:0;margin:6px 0 0;font-weight:500;color:var(--muted)">' + hint + '</p>' +
    '<div class="btns" style="margin-top:8px"><button class="btn primary" type="submit">Entra</button><button class="btn" type="button" id="cb">Indietro</button></div></form>';

  const bindCode = () => {
    $('#cc').focus();
    $('#cb').addEventListener('click', () => stepPassword(''));
    $('#cf').addEventListener('submit', async (e) => {
      e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
      const r = await authCall('POST', '/totp', { pending, code: $('#cc').value }, '');
      b.disabled = false;
      if (r.restart) return stepPassword(r.error);
      if (!r.ok) { setMsg(r.error || 'Errore.'); $('#cc').select(); return; }
      if (r.recovery) return stepRecovery(r);
      onDone(r);
    });
  };

  const stepCode = () => { shell(codeForm('Codice di verifica', 'Il codice a 6 cifre della tua app. Se non hai il telefono, scrivi uno dei codici di recupero.')); bindCode(); };

  const stepSetup = async (r) => {
    shell('<div class="card"><h3>Prima volta: attiva la verifica in due passaggi</h3>' +
      '<p class="msg" style="min-height:0;margin:0 0 8px;font-weight:500">1. Sul telefono apri un\'app di verifica (Google Authenticator, Microsoft Authenticator, Aegis…) e aggiungi un account con questo codice QR.</p>' +
      '<div id="qr" style="max-width:220px;margin:8px auto;background:#fff;padding:4px"></div>' +
      '<p class="msg" style="min-height:0;margin:8px 0 0;font-weight:500">Se non puoi leggere il QR, scrivi nell\'app questa chiave a mano:</p>' +
      '<p style="font-family:monospace;font-size:15px;word-break:break-all;margin:4px 0 0" id="sk">' + esc(group(r.secret)) + '</p>' +
      '<p class="msg" style="min-height:0;margin:10px 0 0;font-weight:500">2. Scrivi qui sotto il codice a 6 cifre che mostra l\'app.</p></div>' +
      codeForm('Codice a 6 cifre', 'Subito dopo ti do 10 codici di recupero: servono se perdi il telefono.'));
    bindCode();
    try { $('#qr').innerHTML = await qrSvg(r.uri); } catch { $('#qr').remove(); }
  };

  const stepRecovery = (r) => {
    const txt = r.recovery.join('\n');
    shell('<div class="card"><h3>Codici di recupero</h3><p class="msg" style="min-height:0;margin:0 0 8px;font-weight:500">Scrivili o stampali e tienili in un posto sicuro, lontano dal telefono. Ognuno vale una volta sola e <strong>non si possono rileggere</strong>: se li perdi e perdi il telefono, l\'altro account dello staff può azzerare la verifica.</p>' +
      '<pre id="rc" style="font-size:17px;line-height:1.7;margin:8px 0;white-space:pre-wrap">' + esc(txt) + '</pre>' +
      '<div class="btns"><button class="btn" type="button" id="rcopy">Copia</button></div>' +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-weight:600"><input type="checkbox" id="rok" style="width:auto"> Li ho salvati</label>' +
      '<div class="btns" style="margin-top:8px"><button class="btn primary" type="button" id="rgo" disabled>Continua</button></div></div>');
    $('#rok').addEventListener('change', () => { $('#rgo').disabled = !$('#rok').checked; });
    $('#rcopy').addEventListener('click', async (e) => { const ok = await copyText(txt); e.target.textContent = ok ? 'Copiati' : 'Copia a mano'; });
    $('#rgo').addEventListener('click', () => onDone(r));
  };

  stepPassword(msg);
}
