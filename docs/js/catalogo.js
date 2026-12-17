/* Catalogo pubblico delle app gratuite (app.visionsistemi.it). Il server manda solo quelle pubbliche. */
import { esc, icons, API } from './util.js?v=mxrem5bo';

const app = document.getElementById('app');
const cols = ['c2', 'c3', 'c1', 'c4', 'c5'];
const head = '<div class="hero plain"><div class="topbar"><a class="tag" href="https://www.visionsistemi.com" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;font-size:15px;letter-spacing:.1em">Vision Sistemi Srl</a></div>' +
  '<h1 class="big">App</h1><p class="sub">Strumenti gratuiti per chi organizza eventi</p></div>';

(async function () {
  let apps = [];
  try { const r = await fetch(API + '/apps', { cache: 'no-store' }); apps = (await r.json()).apps || []; } catch { /* resta l'elenco vuoto */ }
  apps = apps.filter((a) => a.access === 'public'); // per sicurezza: qui si mostrano solo le gratuite
  app.innerHTML = head + (apps.length
    ? '<nav class="stack">' + apps.map((a, i) => '<a class="wcard ' + cols[i % cols.length] + (i === apps.length - 1 ? ' last' : '') + '" href="' + esc(a.url) + '" target="_blank" rel="noopener"><div class="top"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><h2>' + esc(a.name) + '</h2>' + icons.arrow + '</div><p class="s">' + esc(a.note) + '</p></a>').join('') + '</nav>'
    : '<div class="list"><div class="card"><p class="empty">Nessuna app disponibile al momento.</p></div></div>') +
    '<div class="list"><div class="card"><h3>Serve altro per il tuo evento?</h3><p>Timer di sala, regia con più schermi e altri strumenti si attivano su richiesta, dentro il link del tuo evento. Scrivici su <a href="https://www.visionsistemi.com" target="_blank" rel="noopener">visionsistemi.com</a>.</p></div></div>';
})();
