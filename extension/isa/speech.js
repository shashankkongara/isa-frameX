// Isa: voice. Listening uses the browser's speech recognition; speaking plays audio made by the provider
// (a natural voice) and falls back to the computer's own voice when there is none.
(function (root) {
  'use strict';

  function Recognition() { return root.SpeechRecognition || root.webkitSpeechRecognition || null; }
  function canListen() { return !!Recognition(); }

  // Records the microphone next to the recognition, so the model can hear the question itself, and gives the orb
  // a real loudness. Resolves to { stop() -> Promise of a base64 WAV (16 kHz mono) or '' } or null.
  function recorder(onLevel, onQuiet, quiet) {
    quiet = (quiet || 2000) / 1000;
    var md = root.navigator && root.navigator.mediaDevices, AC = root.AudioContext || root.webkitAudioContext, MR = root.MediaRecorder;
    if (!md || !md.getUserMedia || !AC || !MR) return Promise.resolve(null);
    return md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).then(function (stream) {
      var ac = new AC(), src = ac.createMediaStreamSource(stream), an = ac.createAnalyser(), buf = new Float32Array(1024);
      var parts = [], spoke = 0, quietFor = 0, shown = 0, t0 = Date.now(), last = t0, mr;
      an.fftSize = 1024; src.connect(an);
      try { mr = new MR(stream); mr.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); }; mr.start(); } catch (e) { mr = null; }
      // Loudness 20 times a second. Speech, then a short quiet: the person has finished.
      var tick = setInterval(function () {
        an.getFloatTimeDomainData(buf);
        var sum = 0; for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        var rms = Math.sqrt(sum / buf.length), now = Date.now(), dt = (now - last) / 1000; last = now;
        // Eased, so the orb breathes with the voice instead of twitching with every syllable.
        shown += (Math.min(1, rms * 9) - shown) * 0.35;
        if (onLevel) onLevel(shown);
        if (rms > 0.018) { spoke++; quietFor = 0; } else if (spoke > 3) { quietFor += dt; if (quietFor > quiet && onQuiet) { var q = onQuiet; onQuiet = null; q(); } }
        if (now - t0 > 40000 && onQuiet) { var q2 = onQuiet; onQuiet = null; q2(); }
      }, 50);
      function close() { try { src.disconnect(); stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* already closed */ } }
      return {
        stop: function () {
          clearInterval(tick);
          var enough = spoke >= 3 && mr;
          if (!enough) { try { if (mr && mr.state !== 'inactive') mr.stop(); } catch (e) { /* stopped */ } close(); try { ac.close(); } catch (e) { /* closed */ } return Promise.resolve(''); }
          return new Promise(function (resolve) {
            var done = function (v) { try { ac.close(); } catch (e) { /* closed */ } resolve(v); };
            mr.onstop = function () {
              close();
              new root.Blob(parts, { type: mr.mimeType || 'audio/webm' }).arrayBuffer().then(function (ab) { return ac.decodeAudioData(ab); }).then(function (audio) {
                var d = audio.getChannelData(0);
                done(d.length > audio.sampleRate * 0.3 ? wav([d], d.length, audio.sampleRate) : '');
              }).catch(function () { done(''); });
            };
            try { mr.stop(); } catch (e) { close(); done(''); }
            setTimeout(function () { done(''); }, 2500);
          });
        }
      };
    }, function () { return null; });
  }
  // 16 kHz, 16-bit, mono WAV as base64.
  function wav(chunks, total, rate) {
    var step = rate / 16000, n = Math.floor(total / step), flat = new Float32Array(total), off = 0;
    chunks.forEach(function (c) { flat.set(c, off); off += c.length; });
    var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = function (at, s) { for (var i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      // Each output sample is the average of the input samples it covers (a simple low-pass before the drop to 16 kHz).
      var a = Math.floor(i * step), b = Math.min(total, Math.floor((i + 1) * step)), s = 0;
      for (var k = a; k < b; k++) s += flat[k];
      s = Math.max(-1, Math.min(1, b > a ? s / (b - a) : 0));
      v.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true);
    }
    var bytes = new Uint8Array(buf), out = '';
    for (var j = 0; j < bytes.length; j += 8190) out += String.fromCharCode.apply(null, bytes.subarray(j, j + 8190));
    return root.btoa(out);
  }

  // o: { lang?, quiet (ms of silence that ends it, default 2500), record?, onText(text), onLevel?(0..1), onEnd(text, why, wav) }
  // why: 'done', 'cancelled', 'denied' (no microphone permission), 'failed'. wav: the recording, when one was made.
  // Returns { finish() -> end now and hand over what was heard, cancel() }.
  function listen(o) {
    var R = Recognition(); if (!R) return null;
    var rec = new R(), heard = '', interim = '', over = false, timer = 0, why = 'done', tape = null;
    if (o.record) recorder(o.onLevel, function () { end('done'); }, o.quiet).then(function (t) { if (over) { if (t) t.stop(); } else tape = t; });
    rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    try { rec.lang = o.lang || root.navigator.language || 'en-US'; } catch (e) { /* default language */ }
    function text() { return (heard + ' ' + interim).replace(/\s+/g, ' ').trim(); }
    function end(reason) {
      if (over) return; over = true; clearTimeout(timer);
      try { rec.onresult = rec.onerror = rec.onend = null; rec.abort(); } catch (e) { /* already stopped */ }
      var words = reason === 'done' ? text() : '', t = tape; tape = null;
      Promise.resolve(t ? t.stop() : '').then(function (audio) { o.onEnd(words, reason, reason === 'done' ? audio : ''); });
    }
    // Speech ends after a pause: each new word pushes the end back.
    function arm() { clearTimeout(timer); timer = setTimeout(function () { end('done'); }, o.record && tape ? (o.quiet || 2000) + 1200 : Math.max(1500, o.quiet || 2500)); }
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

  // Plays 16-bit mono PCM that arrives in pieces, back to back with no gaps. push() each piece, end() after the
  // last one. onLevel(0..1) follows the loudness. `done` resolves when the last piece has been heard (or stop()).
  function player(onLevel) {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try { ctx = ctx || new AC(); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { return null; }
    var an = ctx.createAnalyser(), data = new Uint8Array(256), raf = 0, next = 0, live = 0, ended = false, over = false, finish, carry = '';
    var sources = [], done = new Promise(function (r) { finish = r; });
    an.fftSize = 256; an.connect(ctx.destination);
    function meter() {
      an.getByteTimeDomainData(data);
      var peak = 0; for (var k = 0; k < data.length; k++) peak = Math.max(peak, Math.abs(data[k] - 128));
      if (onLevel) onLevel(Math.min(1, peak / 70));
      raf = root.requestAnimationFrame(meter);
    }
    function close() { if (over) return; over = true; root.cancelAnimationFrame(raf); if (onLevel) onLevel(0); try { an.disconnect(); } catch (e) { /* gone */ } finish(); }
    return {
      pieces: 0,
      push: function (b64, rate) {
        if (over) return;
        try {
          // A piece can end in the middle of a sample: the odd byte waits for the next piece.
          var bin = carry + root.atob(b64); carry = bin.length % 2 ? bin.slice(-1) : ''; var n = bin.length >> 1;
          if (!n) return;
          var buf = ctx.createBuffer(1, n, rate || 24000), ch = buf.getChannelData(0);
          for (var i = 0; i < n; i++) { var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); ch[i] = (v >= 32768 ? v - 65536 : v) / 32768; }
          var src = ctx.createBufferSource(); src.buffer = buf; src.connect(an);
          // The first piece starts a moment from now; each later one starts exactly where the last one stops.
          if (next < ctx.currentTime + 0.03) next = ctx.currentTime + (this.pieces ? 0.03 : 0.06);
          src.start(next); next += buf.duration; live++; this.pieces++; sources.push(src);
          src.onended = function () { live--; if (ended && live <= 0) close(); };
          if (!raf) meter();
        } catch (e) { /* a bad piece is skipped */ }
      },
      end: function () { ended = true; if (live <= 0) close(); },
      stop: function () { sources.forEach(function (s) { try { s.onended = null; s.stop(); } catch (e) { /* ended */ } }); close(); },
      done: done
    };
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

  var api = { canListen: canListen, listen: listen, plain: plain, playPcm: playPcm, player: player, sayLocal: sayLocal };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.speech = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
