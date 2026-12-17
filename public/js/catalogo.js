/* Vetrina pubblica delle app (app.visionsistemi.it). Il server manda solo le schede scelte dallo staff;
   l'indirizzo c'è solo per le app gratuite. Ogni testo passa da esc(). */
import { esc, API } from './util.js';

const root = document.getElementById('app');
const COL = { tools: 'var(--c2,#3b6ea5)', synth: 'var(--c3,#7a4fa3)', av: 'var(--c4,#c0603a)' };
const ACC = { public: ['Gratis', 'free'], servizio: ['Nel nostro servizio', ''], staff: ['Su richiesta', ''] };
let data = { categories: [], apps: [] }, footer = null, cat = '';

const okUrl = (u) => (typeof u === 'string' && /^(https:\/\/|\/)/.test(u) ? u : '');
const icon = (a, big) => '<span class="st-ic" style="background:' + (COL[a.category] || 'var(--c2,#3b6ea5)') + '">' + (a.icon ? '<img src="' + esc(okUrl(a.icon)) + '" alt="" loading="lazy">' : esc(a.emoji || (a.name || '?').trim().charAt(0).toUpperCase())) + '</span>';
const badge = (a) => { const b = ACC[a.access] || ACC.staff; return '<span class="st-badge ' + b[1] + '">' + b[0] + '</span>'; };
const card = (a, big) => '<a class="st-card' + (big ? ' big' : '') + '" href="#/' + esc(a.id) + '">' + icon(a, big) + '<div style="display:flex;flex-direction:column;gap:6px">' + badge(a) + '<h3>' + esc(a.name) + '</h3><p>' + esc(a.tagline) + '</p></div></a>';

function contact() {
  const f = footer || {}; const btn = [];
  const mail = /^[^\s<>@]+@[^\s<>@]+$/.test(f.email || '') ? f.email : '';
  if (mail) btn.push('<a class="st-btn" href="mailto:' + esc(mail) + '">Scrivici</a>');
  if (f.tel) btn.push('<a class="st-btn alt" href="tel:' + esc(String(f.tel).replace(/[^\d+]/g, '')) + '">Chiama ' + esc(f.tel) + '</a>');
  if (okUrl(f.site)) btn.push('<a class="st-btn alt" href="' + esc(f.site) + '" target="_blank" rel="noopener">visionsistemi.com</a>');
  return btn.join('');
}

function home() {
  document.title = 'App · Vision Sistemi';
  const cats = data.categories.filter((c) => data.apps.some((a) => a.category === c.id));
  const list = cat ? data.apps.filter((a) => a.category === cat) : data.apps;
  const feat = cat ? [] : list.filter((a) => a.featured);
  const rest = list.filter((a) => !feat.includes(a));
  root.innerHTML = '<div class="st"><div class="st-top"><a class="st-brand" href="https://www.visionsistemi.com" target="_blank" rel="noopener">Vision Sistemi</a></div>' +
    '<div class="st-hero"><h1>Gli strumenti per i tuoi eventi</h1><p>App gratuite da usare subito e servizi che attiviamo noi per il tuo evento: timer, regia, materiali, sintetizzatori e strumenti audio/video.</p></div>' +
    (data.apps.length ? '<div class="st-chips" role="group" aria-label="Categorie"><button class="st-chip" type="button" data-cat="" aria-pressed="' + (!cat) + '">Tutte</button>' + cats.map((c) => '<button class="st-chip" type="button" data-cat="' + esc(c.id) + '" aria-pressed="' + (cat === c.id) + '">' + esc(c.name) + '</button>').join('') + '</div>' : '') +
    (feat.length ? '<h2>In evidenza</h2><div class="st-grid">' + feat.map((a) => card(a, true)).join('') + '</div>' : '') +
    (rest.length ? '<h2>' + (cat ? esc((data.categories.find((c) => c.id === cat) || { name: 'App' }).name) : 'Tutte le app') + '</h2><div class="st-grid">' + rest.map((a) => card(a)).join('') + '</div>' : '') +
    (!data.apps.length ? '<div class="st-empty">Nessuna app disponibile al momento.</div>' : '') +
    '<h2>Serve altro per il tuo evento?</h2><div class="st-det"><p class="st-desc">Timer di sala, regia con più schermi e altri strumenti si attivano su richiesta, dentro il link del tuo evento. Parlane con noi.</p><div class="st-cta">' + contact() + '</div></div></div>';
  root.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { cat = b.dataset.cat; home(); }; });
}

function detail(id) {
  const a = data.apps.find((x) => x.id === id);
  if (!a) { location.hash = ''; return; }
  document.title = a.name + ' · Vision Sistemi';
  const open = a.access === 'public' && okUrl(a.url) ? '<a class="st-btn" href="' + esc(a.url) + '" target="_blank" rel="noopener">Apri l\'app</a>' : '';
  const ask = a.access === 'public' ? '' : '<p class="st-desc" style="width:100%;margin:0 0 4px">' + (a.access === 'servizio' ? 'Questa app si attiva per il tuo evento: contattaci e la prepariamo noi.' : 'Disponibile su richiesta: contattaci per sapere come usarla.') + '</p>' + contact();
  root.innerHTML = '<div class="st"><div class="st-top"><a class="st-brand" href="https://www.visionsistemi.com" target="_blank" rel="noopener">Vision Sistemi</a></div>' +
    '<a class="st-back" href="#">← Tutte le app</a><div class="st-det"><div class="row">' + icon(a, true) + '<div>' + badge(a) + '<h1>' + esc(a.name) + '</h1></div></div>' +
    (a.tagline ? '<p style="font-weight:700;margin:0 0 12px">' + esc(a.tagline) + '</p>' : '') +
    (a.images && a.images.length ? '<div class="st-shots">' + a.images.map((u) => '<img src="' + esc(okUrl(u)) + '" alt="Schermata di ' + esc(a.name) + '" loading="lazy">').join('') + '</div>' : '') +
    (a.description ? '<p class="st-desc">' + esc(a.description) + '</p>' : '') +
    (a.highlights && a.highlights.length ? '<ul>' + a.highlights.map((h) => '<li>' + esc(h) + '</li>').join('') + '</ul>' : '') +
    '<div class="st-cta">' + open + ask + '</div></div></div>';
  window.scrollTo(0, 0);
}

function route() { const m = location.hash.match(/^#\/([a-z0-9-]{1,40})$/); if (m) detail(m[1]); else home(); }
addEventListener('hashchange', route);

(async function () {
  try { data = await (await fetch(API + '/vetrina', { cache: 'no-store' })).json(); } catch { /* resta vuota */ }
  data.apps = (data.apps || []).filter((a) => a && a.id); data.categories = data.categories || [];
  try { footer = (await (await fetch(API + '/footer')).json()).footer; } catch { /* senza contatti */ }
  route();
})();
