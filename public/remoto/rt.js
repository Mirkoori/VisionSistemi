/* Messaggi di servizio tra regia e schermi remoti, fatti dal nostro server (al posto di Ably).
   Stessa interfaccia che usavano le pagine: new Ably.Realtime({}).channels.get("eventplayer-CODICE"),
   channel.publish(nome, dati), channel.subscribe(nome, fn), connection.on("connected"|"failed", fn). */
(function () {
  function Realtime() {
    var conn = { _h: {}, on: function (ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); }, _emit: function (ev) { (this._h[ev] || []).forEach(function (f) { try { f(); } catch (e) { console.error(e); } }); } };
    var channels = {};
    function get(name) {
      if (channels[name]) return channels[name];
      var code = String(name).replace(/^eventplayer-/, '').toUpperCase();
      var subs = {}, es = null, pending = [];
      function open() {
        if (es) return;
        es = new EventSource('/api/rt/' + encodeURIComponent(code) + '/stream');
        es.onopen = function () { conn._emit('connected'); };
        es.onerror = function () { if (es.readyState === 2) conn._emit('failed'); };
        es.onmessage = function (ev) {
          var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
          (subs[m.name] || []).forEach(function (f) { try { f({ name: m.name, data: m.data }); } catch (e) { console.error(e); } });
        };
      }
      var ch = {
        subscribe: function (name, fn) { (subs[name] = subs[name] || []).push(fn); open(); },
        publish: function (name, data) {
          return fetch('/api/rt/' + encodeURIComponent(code) + '/pub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name, data: data }) }).catch(function () {});
        },
      };
      setTimeout(open, 0); // il collegamento parte subito, anche prima della prima subscribe
      channels[name] = ch; return ch;
    }
    return { connection: conn, channels: { get: get }, close: function () {} };
  }
  window.Ably = { Realtime: Realtime };
})();
