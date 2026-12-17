/* Piè di pagina con i dati aziendali (richiesti per legge). I dati si modificano da Impostazioni → Dati aziendali. */
(function () {
  var FALLBACK = { name: 'Vision Sistemi di Matteo Perboni', address: 'Via Renato Prati 21-23, 41126 Modena (MO)', piva: '03019110364', rea: '351004', tel: '+39 059 333897', site: 'https://www.visionsistemi.com', extra: [] };
  function safe(u) { return /^(https?:\/\/|\/)/.test(u || '') ? u : ''; }
  function render(c) {
    var f = document.getElementById('vs-footer');
    if (!f) { f = document.createElement('footer'); f.id = 'vs-footer'; f.className = 'vs-footer'; document.body.appendChild(f); }
    f.textContent = '';
    var b = document.createElement('b'); b.textContent = c.name || ''; f.appendChild(b);
    function span(t) { if (!t) return; var s = document.createElement('span'); s.textContent = t; f.appendChild(s); }
    function link(href, t) { href = safe(href); if (!href) return; var a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t; f.appendChild(a); }
    span(c.address);
    if (c.piva) span('P.IVA ' + c.piva);
    if (c.cf) span('C.F. ' + c.cf);
    if (c.rea) span('REA ' + c.rea);
    if (c.pec) span('PEC ' + c.pec);
    if (c.tel) span('Tel. ' + c.tel);
    if (c.email && /^[^\s<>@]+@[^\s<>@]+$/.test(c.email)) { var m = document.createElement('a'); m.href = 'mailto:' + c.email; m.textContent = c.email; f.appendChild(m); } else if (c.email) span(c.email);
    (c.extra || []).forEach(function (e) { span([e.l, e.v].filter(Boolean).join(' ')); });
    if (c.site) link(c.site, String(c.site).replace(/^https?:\/\//, ''));
    if (c.privacy) link(c.privacy, 'Privacy');
  }
  function build() {
    render(FALLBACK);
    var api = (window.HUB_API || '/api');
    fetch(api + '/footer', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.footer) render(j.footer); }).catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
