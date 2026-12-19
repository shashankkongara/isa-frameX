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
      modelName: ISA.providers.displayName(s.models[s.provider]), breakModes: ISA.brain.BREAK_MODES, prices: ISA.baseline ? ISA.baseline.PRICES : {},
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
          var q = api.tabs.sendMessage(sender.tab.id, { cmd: msg.changes ? 'set' : 'get', changes: msg.changes, light: true }, { frameId: 0 }, function (r) { void api.runtime.lastError; if (!q || !q.then) done(r); });
          if (q && q.then) q.then(done, function () { respond(null); });
        } catch (e) { respond(null); }
        return;
      }
      if (msg.isa === 'shot') {
        // A picture of the tab as the viewer sees it, for videos a page script may not read (protected video).
        // captureVisibleTab targets the active tab, which may change during capture.
        var tab = sender.tab;
        if (!tab || !tab.active) return respond(null);
        function active() {
          return api.tabs.query({ active: true, windowId: tab.windowId }).then(function (tabs) {
            return tabs.length === 1 && tabs[0].id === tab.id;
          });
        }
        Promise.resolve().then(active).then(function (ok) {
          if (!ok) return null;
          return api.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 });
        }).then(function (url) {
          return url && active().then(function (ok) { return ok ? { url: url } : null; });
        }).then(respond, function () { respond(null); });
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
        var mp = ISA.providers.PROVIDERS[msg.provider] ? msg.provider : s.provider;
        return ISA.providers.listModels({ provider: mp, key: s.keys[mp], base: s.bases[mp] })
          .then(function (list) { respond({ models: list }); }, function (e) { respond({ models: ISA.providers.PROVIDERS[mp].models, error: e.message }); });
      }
      respond(null);
    });
    return true;
  });

  // Compare: the same question, context and frame go to two models at once. Each answer streams into its own
  // column with its time, tokens, cost and JSON check. Nothing is done to the player from here.
  api.runtime.onConnect.addListener(function (port) {
    if (port.name !== 'compare') return;
    var ctl = null, open = true, waitingLook = null;
    function send(m) { if (open) try { port.postMessage(m); } catch (e) { open = false; } }
    port.onDisconnect.addListener(function () { open = false; if (ctl) ctl.abort(); });
    port.onMessage.addListener(function (msg) {
      if (!msg) return;
      if (msg.t === 'stop') { if (ctl) ctl.abort(); return; }
      if (msg.t === 'frame') { if (waitingLook && waitingLook.id === msg.id) { var w = waitingLook; waitingLook = null; w.done(okImage(msg.image)); } return; }
      if (msg.t !== 'ask' || !Array.isArray(msg.models)) return;
      if (ctl) ctl.abort();
      var mine = ctl = new AbortController(), id = msg.id, looking = null;
      var lookOnce = function () {
        if (!looking) looking = new Promise(function (done) {
          waitingLook = { id: id, done: done };
          send({ t: 'look', id: id });
          setTimeout(function () { if (waitingLook && waitingLook.id === id) { waitingLook = null; done(null); } }, 6000);
        });
        return looking;
      };
      load().then(function (s) {
        var image = okImage(msg.image), question = String(msg.question || '').slice(0, 2000);
        var history = (msg.history || []).slice(-6).map(function (h) { return { q: String(h.q || ''), a: String(h.a || '') }; });
        msg.models.slice(0, 2).forEach(function (m, side) {
          var P = m && ISA.providers.PROVIDERS[m.provider], model = m && String(m.model || '').slice(0, 120);
          var fail = function (text) { send({ t: 'done', id: id, side: side, result: { ok: false, error: text, attempts: [] } }); };
          if (!P || !model) return fail('Choose a model.');
          if (P.needsKey && !s.keys[m.provider]) return fail('Add your ' + P.name + ' key in Settings.');
          ISA.brain.ask({ question: question, context: msg.context || {}, image: image, history: history,
            // A model that asks to see the frame gets it: one picture taken by the panel, shared by both sides.
            look: function () { return image ? Promise.resolve(image) : lookOnce(); },
            call: function (messages, onDelta, onReset) {
              return ISA.providers.chat({ provider: m.provider, model: model, key: s.keys[m.provider], base: s.bases[m.provider], system: ISA.brain.SYSTEM,
                messages: messages, schema: ISA.schema.REPLY_SCHEMA, search: false, signal: mine.signal, onReset: onReset }, onDelta);
            } }, function (type, d) { send({ t: type, id: id, side: side, answer: d.answer, error: d.error }); })
            .then(function (res) {
              if (mine.signal.aborted) return send({ t: 'done', id: id, side: side, result: { ok: false, error: 'Stopped.', attempts: [] } });
              var p = ISA.baseline ? ISA.baseline.price(m.provider, model) : null;
              send({ t: 'done', id: id, side: side, result: { ok: res.ok, reply: res.reply || null, error: res.error || '', ms: res.ms, firstMs: res.firstMs, usage: res.usage,
                cost: p && res.usage && res.usage.known !== false ? (res.usage.input * p.input + res.usage.output * p.output) / 1e6 : null,
                attempts: (res.attempts || []).map(function (a) { return { ok: a.ok, error: a.error || '', raw: String(a.raw || '').slice(0, 6000), request: a.request }; }), model: model } });
            }, function (e) {
              fail(e && e.name === 'AbortError' ? 'Stopped.' : (e && e.isa ? e.message : (e && e.message) || 'That failed.'));
            });
        });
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
                system: ISA.brain.SYSTEM, messages: messages, schema: audio ? ISA.schema.VOICE_SCHEMA : ISA.schema.REPLY_SCHEMA, search: s.search && !(msg.context && msg.context.scope), signal: mine.signal, onReset: onReset, onEvent: function (what) { send({ t: 'stage', id: id, what: what }); } }, onDelta);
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
