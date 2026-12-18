/* Vetrina pubblica delle app (app.visionsistemi.it). Il server manda solo le schede scelte dallo staff;
   l'indirizzo c'è solo per le app gratuite. Ogni testo passa da esc(). */
import { esc, API } from './util.js';

const root = document.getElementById('app');
const COL = { tools: ['#3b82f6', '#1e40af'], synth: ['#8b5cf6', '#5b21b6'], av: ['#f97316', '#9a3412'] };
const ACC = { public: ['Gratis', 'free'], servizio: ['Nel nostro servizio', ''], staff: ['Su richiesta', ''] };
let data = { categories: [], apps: [] }, footer = null, cat = '', q = '', timer = null;

const okUrl = (u) => (typeof u === 'string' && /^(https:\/\/|\/)/.test(u) ? u : '');
const grad = (a) => { const c = COL[a.category] || COL.tools; return 'linear-gradient(135deg,' + c[0] + ',' + c[1] + ')'; };
const icon = (a, cls) => '<span class="st-ic ' + (cls || '') + '" style="background:' + grad(a) + '">' + (a.icon ? '<img src="' + esc(okUrl(a.icon)) + '" alt="" loading="lazy">' : esc(a.emoji || (a.name || '?').trim().charAt(0).toUpperCase())) + '</span>';
const badge = (a) => { const b = ACC[a.access] || ACC.staff; return '<span class="st-badge ' + b[1] + '">' + b[0] + '</span>'; };
const catName = (id) => (data.categories.find((c) => c.id === id) || { name: '' }).name;
const card = (a) => '<a class="st-card" href="#/' + esc(a.id) + '">' + icon(a) + '<h3>' + esc(a.name) + '</h3><p class="st-sub">' + esc(catName(a.category)) + '</p>' + badge(a) + '</a>';
const row = (title, list) => list.length ? '<section class="st-sec"><h2>' + esc(title) + '</h2><div class="st-row">' + list.map(card).join('') + '</div></section>' : '';

function contact() {
  const f = footer || {}; const btn = [];
  const mail = /^[^\s<>@]+@[^\s<>@]+$/.test(f.email || '') ? f.email : '';
  if (f.tel) btn.push('<a class="st-btn alt" href="tel:' + esc(String(f.tel).replace(/[^\d+]/g, '')) + '">Chiama ' + esc(f.tel) + '</a>');
  if (mail) btn.push('<a class="st-btn alt" href="mailto:' + esc(mail) + '">' + esc(mail) + '</a>');
  if (okUrl(f.site)) btn.push('<a class="st-btn alt" href="' + esc(f.site) + '" target="_blank" rel="noopener">visionsistemi.com</a>');
  return btn.join('');
}

// in alto niente logo: sulla stessa riga i filtri per categoria (a sinistra) e la ricerca (a destra)
// richiamo a Vision Sistemi al posto del logo: "vision.lab", il laboratorio di app
const brand = () => '<a class="st-brand" href="#" aria-label="vision.lab, by Vision Sistemi: tutte le app"><span class="st-bn">vision<i>.</i>lab</span><span class="st-by">by Vision Sistemi</span></a>';
const toolbar = (chips) => brand() + '<header class="st-bar">' + (chips || '<div class="st-chips"></div>') +
  '<label class="st-search"><span class="sr">Cerca un\'app</span><input id="stq" type="search" placeholder="Cerca un\'app" value="' + esc(q) + '" autocomplete="off"></label></header>';

// ordine del banner: prima le app non gratuite, poi le gratuite
const bannerList = () => { const r = { servizio: 0, staff: 1, public: 2 }; return [...data.apps].sort((a, b) => (r[a.access] ?? 1) - (r[b.access] ?? 1)); };

function slide(a, i) {
  const c = COL[a.category] || COL.tools; const shot = a.images && a.images[0] ? okUrl(a.images[0]) : '';
  const cta = a.access === 'public' && okUrl(a.url) ? '<a class="st-btn light" href="' + esc(a.url) + '" target="_blank" rel="noopener">Apri l\'app</a>' : '';
  return '<div class="st-slide' + (i === 0 ? ' on' : '') + '" data-i="' + i + '" style="background:radial-gradient(120% 140% at 85% 20%,' + c[0] + '55,transparent 60%),linear-gradient(135deg,#0d1117,' + c[1] + '66 140%)" ' + (i ? 'aria-hidden="true"' : '') + '>' +
    '<div class="st-sl-txt">' + badge(a) + '<h1>' + esc(a.name) + '</h1><p>' + esc(a.tagline) + '</p><div class="st-cta">' + cta + '<a class="st-btn ' + (cta ? 'ghost' : 'light') + '" href="#/' + esc(a.id) + '">Scopri di più</a></div></div>' +
    '<div class="st-sl-art">' + (shot ? '<img class="st-shot" src="' + esc(shot) + '" alt="Schermata di ' + esc(a.name) + '" loading="lazy">' : icon(a, 'huge')) + '</div></div>';
}

function startRotation(n) {
  clearInterval(timer); if (n < 2) return;
  const go = (k) => { const cur = root.querySelector('.st-slide.on'); const sl = root.querySelectorAll('.st-slide'); const nx = (k + n) % n; if (!cur) return; cur.classList.remove('on'); cur.setAttribute('aria-hidden', 'true'); sl[nx].classList.add('on'); sl[nx].removeAttribute('aria-hidden'); root.querySelectorAll('.st-dot').forEach((d, j) => d.setAttribute('aria-current', String(j === nx))); };
  const cur = () => +(root.querySelector('.st-slide.on') || { dataset: { i: 0 } }).dataset.i;
  root.querySelectorAll('.st-dot').forEach((d, j) => { d.onclick = () => go(j); });
  const pv = root.querySelector('#stprev'), nx = root.querySelector('#stnext'); if (pv) pv.onclick = () => go(cur() - 1); if (nx) nx.onclick = () => go(cur() + 1);
  const hero = root.querySelector('.st-hero'); let hold = false;
  hero.addEventListener('mouseenter', () => { hold = true; }); hero.addEventListener('mouseleave', () => { hold = false; });
  hero.addEventListener('focusin', () => { hold = true; }); hero.addEventListener('focusout', () => { hold = false; });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) timer = setInterval(() => { if (!hold && !document.hidden) go(cur() + 1); }, 6500);
}

function home() {
  document.title = 'App · Vision Sistemi';
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ql = norm(q).trim();
  const filt = (a) => (!cat || a.category === cat) && (!ql || norm(a.name + ' ' + a.tagline).includes(ql));
  const list = data.apps.filter(filt);
  const cats = data.categories.filter((c) => data.apps.some((a) => a.category === c.id));
  const ban = bannerList();
  const sections = ql || cat
    ? row(cat ? catName(cat) : 'Risultati', list)
    : row('Nel nostro servizio', data.apps.filter((a) => a.access === 'servizio')) + row('Su richiesta', data.apps.filter((a) => a.access === 'staff')) + row('Gratis, da usare subito', data.apps.filter((a) => a.access === 'public'));
  root.innerHTML = '<div class="st">' + toolbar((data.apps.length ? '<div class="st-chips" role="group" aria-label="Categorie"><button class="st-chip" type="button" data-cat="" aria-pressed="' + (!cat) + '">Tutte</button>' + cats.map((c) => '<button class="st-chip" type="button" data-cat="' + esc(c.id) + '" aria-pressed="' + (cat === c.id) + '">' + esc(c.name) + '</button>').join('') + '</div>' : '')) +
    (ban.length && !ql && !cat ? '<div class="st-hero" role="region" aria-roledescription="carosello" aria-label="App in evidenza">' + ban.map(slide).join('') +
      (ban.length > 1 ? '<button class="st-nav prev" id="stprev" type="button" aria-label="App precedente">‹</button><button class="st-nav next" id="stnext" type="button" aria-label="App successiva">›</button><div class="st-dots">' + ban.map((_, i) => '<button class="st-dot" type="button" aria-label="Vai all\'app ' + (i + 1) + '" aria-current="' + (i === 0) + '"></button>').join('') + '</div>' : '') + '</div>' : '') +
    (sections || '<div class="st-empty">' + (data.apps.length ? 'Nessuna app trovata.' : 'Nessuna app disponibile al momento.') + '</div>') +
    '<section class="st-sec"><div class="st-about"><img class="st-20" src="/img/vision-logo-full.png" alt="Vision Sistemi, audio video multimedia, 20 anni"><div><h2>Serve altro per il tuo evento?</h2><p class="st-desc">Timer di sala, regia con più schermi e altri strumenti si attivano su richiesta, dentro il link del tuo evento. Parlane con noi.</p><div class="st-cta">' + contact() + '</div></div></div></section></div>';
  root.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { cat = b.dataset.cat; home(); }; });
  const qi = root.querySelector('#stq');
  qi.addEventListener('input', () => { q = qi.value; const pos = qi.selectionStart; home(); const n = root.querySelector('#stq'); n.focus(); n.setSelectionRange(pos, pos); });
  startRotation(ban.length && !ql && !cat ? ban.length : 0);
}

function detail(id) {
  clearInterval(timer);
  const a = data.apps.find((x) => x.id === id);
  if (!a) { location.hash = ''; return; }
  document.title = a.name + ' · Vision Sistemi';
  const open = a.access === 'public' && okUrl(a.url) ? '<a class="st-btn" href="' + esc(a.url) + '" target="_blank" rel="noopener">Apri l\'app</a>' : '';
  const ask = a.access === 'public' ? '' : '<p class="st-desc" style="width:100%;margin:0 0 4px">' + (a.access === 'servizio' ? 'Questa app si attiva per il tuo evento: contattaci e la prepariamo noi.' : 'Disponibile su richiesta: contattaci per sapere come usarla.') + '</p>' + contact();
  root.innerHTML = '<div class="st">' + brand() +
    '<a class="st-back" href="#">← Tutte le app</a><div class="st-det"><div class="row">' + icon(a, 'huge') + '<div>' + badge(a) + '<h1>' + esc(a.name) + '</h1>' + (a.tagline ? '<p class="st-tag">' + esc(a.tagline) + '</p>' : '') + '</div></div>' +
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
