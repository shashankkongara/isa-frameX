// Isa: the background side. Holds the settings and keys, talks to the model providers, and answers the
// panel over a port. Keys never go to the page: the panel only ever gets "••••" and the last four characters.
(function (root) {
  'use strict';
  var api = root.browser || root.chrome, ISA = root.ISA;
  var DEFAULTS = { provider: 'gemini', models: { gemini: 'gemini-3.8-flash', ollama: '', anthropic: 'claude-opus-5-5', openai: 'gpt-6.2-sol' },
    keys: {}, bases: {}, search: true, inspector: true, voice: true, button: true };

  function load() {
    return new Promise(function (resolve) {
      try {
        var p = api.storage.local.get('isaSettings', function (o) { if (!p || !p.then) resolve(merge(o && o.isaSettings)); });
        if (p && p.then) p.then(function (o) { resolve(merge(o && o.isaSettings)); }, function () { resolve(merge(null)); });
      } catch (e) { resolve(merge(null)); }
    });
  }
  function merge(s) {
    s = s || {};
    return { provider: ISA.providers.PROVIDERS[s.provider] ? s.provider : DEFAULTS.provider,
      models: Object.assign({}, DEFAULTS.models, s.models), keys: Object.assign({}, s.keys), bases: Object.assign({}, s.bases),
      search: s.search !== false, inspector: s.inspector !== false, voice: s.voice !== false, button: s.button !== false };
  }
  function save(s) { try { api.storage.local.set({ isaSettings: s }); } catch (e) { /* storage unavailable */ } }

  function okImage(i) { return i && /^image\/(jpeg|png|webp)$/.test(i.mime) && typeof i.data === 'string' && i.data.length < 3000000 ? { mime: i.mime, data: i.data } : null; }
  function okAudio(a) { return typeof a === 'string' && a.length > 2000 && a.length < 2500000 ? { mime: 'audio/wav', data: a } : null; }
  function mask(k) { return k ? '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022' + String(k).slice(-4) : ''; }
  function publicView(s) {
    var keys = {};
    Object.keys(ISA.providers.PROVIDERS).forEach(function (p) { keys[p] = mask(s.keys[p]); });
    var list = {};
    Object.keys(ISA.providers.PROVIDERS).forEach(function (p) { list[p] = { name: ISA.providers.PROVIDERS[p].name, needsKey: ISA.providers.PROVIDERS[p].needsKey, models: ISA.providers.PROVIDERS[p].models }; });
    return { provider: s.provider, models: s.models, keys: keys, search: s.search, inspector: s.inspector, voice: s.voice, button: s.button, providers: list,
      modelName: ISA.providers.displayName(s.models[s.provider]), breakModes: ISA.brain.BREAK_MODES,
      ready: !ISA.providers.PROVIDERS[s.provider].needsKey || !!s.keys[s.provider] };
  }

  api.runtime.onMessage.addListener(function (msg, sender, respond) {
    if (!msg || !msg.isa) return;
    load().then(function (s) {
      if (msg.isa === 'settings') return respond(publicView(s));
      if (msg.isa === 'set') {
        var c = msg.patch || {};
        if (c.provider && ISA.providers.PROVIDERS[c.provider]) s.provider = c.provider;
        if (c.model != null) s.models[s.provider] = String(c.model).slice(0, 120);
        // The Baseline page saves a key for a provider without making it the one Isa uses.
        if (c.keyFor && ISA.providers.PROVIDERS[c.keyFor] && c.key != null) { var kf = String(c.key).trim().slice(0, 400); if (kf) s.keys[c.keyFor] = kf; else delete s.keys[c.keyFor]; save(s); return respond(publicView(s)); }
        if (c.key != null) { var k = String(c.key).trim().slice(0, 400); if (k) s.keys[s.provider] = k; else delete s.keys[s.provider]; }
        if (c.search != null) s.search = !!c.search;
        if (c.inspector != null) s.inspector = !!c.inspector;
        if (c.voice != null) s.voice = !!c.voice;
        if (c.button != null) s.button = !!c.button;
        // Test hook: point a provider at another address (the stub server). Only local addresses are taken.
        if (c.base != null) { if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(c.base)) s.bases[s.provider] = c.base; else delete s.bases[s.provider]; }
        save(s);
        return respond(publicView(s));
      }
      if (msg.isa === 'fill') {
        // Fill screen belongs to fill.js on the same tab: pass the request on and hand back its state.
        try {
          var done = function (r) { respond(r && r.state ? { state: r.state, zoom: r.zoomNow } : null); };
          var q = api.tabs.sendMessage(sender.tab.id, { cmd: msg.changes ? 'set' : 'get', changes: msg.changes }, { frameId: 0 }, function (r) { void api.runtime.lastError; if (!q || !q.then) done(r); });
          if (q && q.then) q.then(done, function () { respond(null); });
        } catch (e) { respond(null); }
        return;
      }
      if (msg.isa === 'shot') {
        // A picture of the tab as the viewer sees it, for videos a page script may not read (protected video).
        try {
          var shot = function (url) { void api.runtime.lastError; respond(url ? { url: url } : null); };
          var sp = api.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 85 }, function (u) { if (!sp || !sp.then) shot(u); });
          if (sp && sp.then) sp.then(shot, function () { respond(null); });
        } catch (e) { respond(null); }
        return;
      }
      if (msg.isa === 'stt') {
        if (!s.keys.gemini || typeof msg.audio !== 'string' || msg.audio.length > 2500000) return respond(null);
        return ISA.providers.transcribe({ audio: msg.audio, hint: String(msg.hint || ''), key: s.keys.gemini, base: s.bases.gemini, model: s.provider === 'gemini' ? s.models.gemini : '' })
          .then(function (t) { respond({ text: t }); }, function () { respond(null); });
      }
      if (msg.isa === 'tts') {
        // A natural voice needs a Gemini key (whichever provider answers). Without one the panel uses the computer's voice.
        if (!s.keys.gemini) return respond(null);
        return ISA.providers.speak({ text: String(msg.text || ''), key: s.keys.gemini, base: s.bases.gemini })
          .then(function (a) { respond(a); }, function () { respond(null); });
      }
      if (msg.isa === 'models') {
        return ISA.providers.listModels({ provider: s.provider, key: s.keys[s.provider], base: s.bases[s.provider] })
          .then(function (list) { respond({ models: list }); }, function (e) { respond({ models: ISA.providers.PROVIDERS[s.provider].models, error: e.message }); });
      }
      respond(null);
    });
    return true;
  });

  // The Baseline page (assignment.html): runs the task set on two models here, where the keys are, and reports
  // each step back so the page can show the reply streaming in and fill the table.
  api.runtime.onConnect.addListener(function (port) {
    if (port.name !== 'bench' || !ISA.baseline) return;
    var ctl = null, open = true;
    function send(m) { if (open) try { port.postMessage(m); } catch (e) { open = false; } }
    port.onDisconnect.addListener(function () { open = false; if (ctl) ctl.abort(); });
    port.onMessage.addListener(function (msg) {
      if (!msg) return;
      if (msg.t === 'stop') { if (ctl) ctl.abort(); return; }
      if (msg.t !== 'run' || !Array.isArray(msg.models)) return;
      if (ctl) ctl.abort();
      var mine = ctl = new AbortController();
      load().then(function (s) {
        var models = msg.models.slice(0, 4).filter(function (m) { return m && ISA.providers.PROVIDERS[m.provider] && m.model; }).map(function (m) {
          return { provider: m.provider, model: String(m.model).slice(0, 120), key: s.keys[m.provider], base: s.bases[m.provider] };
        });
        var missing = models.filter(function (m) { return ISA.providers.PROVIDERS[m.provider].needsKey && !m.key; });
        if (missing.length) return send({ t: 'error', message: 'Add your ' + ISA.providers.PROVIDERS[missing[0].provider].name + ' key first.' });
        return ISA.baseline.run({ models: models, tasks: msg.tasks, breakMode: msg.breakMode || '', signal: mine.signal, gap: msg.gap || 0 }, function (type, d) {
          send({ t: type, data: type === 'row' ? Object.assign({}, d, { attempts: d.attempts.map(function (a) { return { ok: a.ok, error: a.error, raw: String(a.raw || '').slice(0, 4000), damaged: a.damaged }; }) }) : d });
        }).then(function (out) { send({ t: 'done', summary: out.summary, markdown: ISA.baseline.markdown(out.summary), csv: ISA.baseline.csv(out.rows) }); });
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return send({ t: 'stopped' });
        send({ t: 'error', message: (e && e.message) || 'The run failed.' });
      });
    });
  });

  api.runtime.onConnect.addListener(function (port) {
    if (port.name !== 'isa') return;
    var abort = null, open = true, waitingLook = null, saying = null;
    function send(m) { if (open) try { port.postMessage(m); } catch (e) { open = false; } }
    port.onDisconnect.addListener(function () { open = false; if (abort) abort.abort(); if (saying) saying.abort(); });
    port.onMessage.addListener(function (msg) {
      if (!msg) return;
      if (msg.t === 'stop') { if (abort) abort.abort(); return; }
      if (msg.t === 'frame') { if (waitingLook && waitingLook.id === msg.id) { var w = waitingLook; waitingLook = null; w.done(okImage(msg.image)); } return; }
      if (msg.t === 'say') {
        // Isa's voice, streamed to the panel as it is made. No Gemini key, or any failure: the panel uses the computer's voice.
        if (saying) saying.abort();
        var sayCtl = saying = new AbortController(), sid = msg.id;
        load().then(function (s) {
          if (!s.keys.gemini) throw new Error('no key');
          return ISA.providers.speakStream({ text: String(msg.text || ''), key: s.keys.gemini, base: s.bases.gemini, signal: sayCtl.signal }, function (data, rate) { send({ t: 'audio', id: sid, data: data, rate: rate }); });
        }).then(function () { send({ t: 'audioEnd', id: sid, ok: true }); }, function (e) { if (!(e && e.name === 'AbortError')) send({ t: 'audioEnd', id: sid, ok: false }); });
        return;
      }
      if (msg.t === 'hush') { if (saying) saying.abort(); return; }
      if (msg.t !== 'ask') return;
      if (abort) abort.abort();
      var mine = abort = new AbortController(), id = msg.id;
      load().then(function (s) {
        var model = s.models[s.provider], audio = okAudio(msg.audio), question = String(msg.question || '').slice(0, 4000);
        // A spoken question. Gemini listens to the recording itself while answering (one request). Other
        // providers can't, so with a Gemini key the recording is written out first; without one the browser's
        // own words are used.
        var ready = Promise.resolve();
        if (audio && s.provider !== 'gemini') {
          var rec = audio; audio = null;
          if (s.keys.gemini) ready = ISA.providers.transcribe({ audio: rec.data, hint: String(msg.hint || ''), key: s.keys.gemini, base: s.bases.gemini, signal: mine.signal })
            .then(function (t) { if (t) { question = t; send({ t: 'heard', id: id, text: t }); } }, function (e) { if (e && e.name === 'AbortError') throw e; });
        }
        return ready.then(function () {
          if (!question && !audio) { send({ t: 'done', id: id, result: { ok: true, reply: { answer: 'I didn\'t catch that.', moments: [], actions: [], follow_ups: [] }, sources: [], attempts: [], model: ISA.providers.displayName(model) } }); return; }
          return ISA.brain.ask({
            question: question, context: msg.context || {}, audio: audio,
            history: (msg.history || []).map(function (h) { return { q: h.q, a: h.a, image: okImage(h.image) }; }),
            breakMode: msg.breakMode || '', image: okImage(msg.image),
            // The model asked to see the frame: the panel takes the picture and sends it back.
            look: function () {
              return new Promise(function (done) {
                waitingLook = { id: id, done: done };
                send({ t: 'look', id: id });
                setTimeout(function () { if (waitingLook && waitingLook.id === id) { waitingLook = null; done(null); } }, 6000);
              });
            },
            call: function (messages, onDelta, onReset) {
              return ISA.providers.chat({ provider: s.provider, model: model, key: s.keys[s.provider], base: s.bases[s.provider],
                system: ISA.brain.SYSTEM, messages: messages, schema: audio ? ISA.schema.VOICE_SCHEMA : ISA.schema.REPLY_SCHEMA, search: s.search, signal: mine.signal, onReset: onReset, onEvent: function (what) { send({ t: 'stage', id: id, what: what }); } }, onDelta);
            }
          }, function (type, data) { send({ t: type, id: id, answer: data.answer, error: data.error }); })
            .then(function (result) { if (mine.signal.aborted) return send({ t: 'stopped', id: id }); result.model = ISA.providers.displayName(model); send({ t: 'done', id: id, result: result }); });
        });
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return send({ t: 'stopped', id: id });
        send({ t: 'error', id: id, message: e && e.isa ? e.message : 'Something went wrong. Try again.' });
      });
    });
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
