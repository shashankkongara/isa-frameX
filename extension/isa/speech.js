// Isa: voice. Listening uses the browser's speech recognition; speaking plays audio made by the provider
// (a natural voice) and falls back to the computer's own voice when there is none.
(function (root) {
  'use strict';

  function Recognition() { return root.SpeechRecognition || root.webkitSpeechRecognition || null; }
  function canListen() { return !!Recognition(); }

  // o: { lang?, quiet (ms of silence that ends it, default 2500), onText(text), onEnd(text, why) }
  // why: 'done', 'cancelled', 'denied' (no microphone permission), 'failed'.
  // Returns { finish() -> end now and hand over what was heard, cancel() }.
  function listen(o) {
    var R = Recognition(); if (!R) return null;
    var rec = new R(), heard = '', interim = '', over = false, timer = 0, why = 'done';
    rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    try { rec.lang = o.lang || root.navigator.language || 'en-US'; } catch (e) { /* default language */ }
    function text() { return (heard + ' ' + interim).replace(/\s+/g, ' ').trim(); }
    function end(reason) {
      if (over) return; over = true; clearTimeout(timer);
      try { rec.onresult = rec.onerror = rec.onend = null; rec.abort(); } catch (e) { /* already stopped */ }
      o.onEnd(reason === 'done' ? text() : '', reason);
    }
    // Speech ends after a pause: each new word pushes the end back.
    function arm() { clearTimeout(timer); timer = setTimeout(function () { end('done'); }, o.quiet || 2500); }
    rec.onresult = function (e) {
      interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i], t = r[0] ? r[0].transcript : '';
        if (r.isFinal) heard += ' ' + t; else interim += t;
      }
      o.onText(text());
      if (text()) arm();
    };
    rec.onerror = function (e) {
      var c = e && e.error;
      if (c === 'no-speech' || c === 'aborted') return;       // onend follows
      why = c === 'not-allowed' || c === 'service-not-allowed' ? 'denied' : 'failed';
    };
    rec.onend = function () { end(why === 'done' ? 'done' : why); };
    try { rec.start(); } catch (e) { setTimeout(function () { end('failed'); }, 0); }
    // Nothing said at all: give up after eight seconds.
    timer = setTimeout(function () { end('done'); }, 8000);
    return { finish: function () { end('done'); }, cancel: function () { end('cancelled'); } };
  }

  // What gets read out: the answer without list marks or bold stars.
  function plain(text) {
    return String(text || '').replace(/\*\*/g, '').replace(/^\s*[-*•]\s+/gm, '').replace(/\s*\n+\s*/g, '. ').replace(/\.\s*\./g, '.').trim();
  }

  var ctx = null;
  // Plays 16-bit mono PCM (base64). onLevel(0..1) follows the loudness. Returns { stop(), done }.
  function playPcm(b64, rate, onLevel) {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume();
      var bin = root.atob(b64), n = bin.length >> 1;
      if (n < 200) return null;
      var buf = ctx.createBuffer(1, n, rate || 24000), ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) { var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); ch[i] = (v >= 32768 ? v - 65536 : v) / 32768; }
      var src = ctx.createBufferSource(), an = ctx.createAnalyser(), data = new Uint8Array(256), raf = 0, finish;
      an.fftSize = 256; src.buffer = buf; src.connect(an); an.connect(ctx.destination);
      var done = new Promise(function (r) { finish = r; });
      var meter = function () {
        an.getByteTimeDomainData(data);
        var peak = 0; for (var k = 0; k < data.length; k++) peak = Math.max(peak, Math.abs(data[k] - 128));
        if (onLevel) onLevel(Math.min(1, peak / 70));
        raf = root.requestAnimationFrame(meter);
      };
      src.onended = function () { root.cancelAnimationFrame(raf); if (onLevel) onLevel(0); finish(); };
      src.start(); meter();
      return { stop: function () { try { src.stop(); } catch (e) { /* ended */ } }, done: done };
    } catch (e) { return null; }
  }

  // The computer's own voice, picking the most natural one it has for the language.
  function sayLocal(text, onLevel) {
    var syn = root.speechSynthesis; if (!syn || !root.SpeechSynthesisUtterance) return null;
    var u = new root.SpeechSynthesisUtterance(text), lang = (root.navigator.language || 'en-US');
    var voices = syn.getVoices().filter(function (v) { return v.lang && v.lang.slice(0, 2) === lang.slice(0, 2); });
    var rank = function (v) { return (/natural|premium|enhanced|neural/i.test(v.name) ? 8 : 0) + (/Google|Ava|Samantha|Allison|Zoe|Evan/i.test(v.name) ? 4 : 0) + (v.lang === lang ? 2 : 0) + (v.localService ? 0 : 1); };
    voices.sort(function (a, b) { return rank(b) - rank(a); });
    if (voices[0]) u.voice = voices[0];
    u.rate = 1.02;
    var finish, done = new Promise(function (r) { finish = r; }), beat = 0;
    u.onboundary = function () { if (onLevel) { onLevel(0.8); clearTimeout(beat); beat = setTimeout(function () { onLevel(0.15); }, 140); } };
    u.onend = u.onerror = function () { clearTimeout(beat); if (onLevel) onLevel(0); finish(); };
    try { syn.cancel(); syn.speak(u); } catch (e) { return null; }
    return { stop: function () { try { syn.cancel(); } catch (e) { /* nothing playing */ } finish(); }, done: done };
  }

  var api = { canListen: canListen, listen: listen, plain: plain, playPcm: playPcm, sayLocal: sayLocal };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.speech = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
