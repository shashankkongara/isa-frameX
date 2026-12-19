// Isa: the baseline task set. Twelve fixed questions about one made-up video, each with a check of what a right
// reply must contain. run() asks every question to each model through the same path as the player (streaming,
// schema, validation, one retry with the error message) and scores success, valid JSON, latency and cost.
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined';
  var brain = node ? require('./brain.js') : root.ISA.brain;
  var schema = node ? require('./schema.js') : root.ISA.schema;
  var providers = node ? require('./providers.js') : root.ISA.providers;

  // The video every task is about: a 24 minute nature film with captions.
  var LINES = [
    [5, 'Welcome to Between the Tides. Twice a day the sea pulls back and leaves a world behind.'],
    [48, 'Tide pools form where rock traps the water as the tide goes out.'],
    [120, 'Each pool is a small ocean, warmed by the sun and cut off for hours.'],
    [205, 'Barnacles close their shells and wait for the water to return.'],
    [290, 'Mussels grow in dense beds that soften the force of the waves.'],
    [365, 'Limpets clamp down so hard that a person cannot pull them off the rock.'],
    [372, 'At night each limpet returns to the exact spot it left, a scar worn into the stone.'],
    [455, 'Sea anemones fold their tentacles in when the air reaches them.'],
    [540, 'Hermit crabs trade shells as they grow, sometimes forming a queue by size.'],
    [610, 'Seaweed turns the pools into forests, giving shelter from gulls above.'],
    [700, 'A gull drops a crab from the air to crack it on the rocks.'],
    [812, 'Sea stars pry open mussels with hundreds of tiny tube feet.'],
    [880, 'A single sea star can eat a mussel bed back by several metres in a year.'],
    [960, 'Sculpin fish change colour to match the floor of the pool.'],
    [1050, 'The octopus is the cleverest hunter here, squeezing through any gap larger than its beak.'],
    [1110, 'It can open a closed jar and remembers the way back to its den.'],
    [1200, 'When the tide returns the pools join the sea again and the hunters scatter.'],
    [1320, 'Warmer water is changing which animals can survive between the tides.'],
    [1410, 'Come back at low tide and look closely. The pools are full of life.']
  ].map(function (l, i, a) { return { s: l[0], e: i + 1 < a.length ? a[i + 1][0] : 1450, t: l[1] }; });

  function video(over) {
    return Object.assign({ site: 'YouTube', title: 'Between the Tides: Life in a Tide Pool', channel: 'Coastal Films', duration: 1450,
      time: 600, paused: false, rate: 1, volume: 0.8, muted: false, captionTracks: ['English', 'Spanish', 'French'], captionsOn: false,
      lines: LINES, transcriptLang: 'English' }, over || {});
  }

  function act(r, type) { return r.actions.filter(function (a) { return a.type === type; }); }
  function near(x, want, by) { return typeof x === 'number' && Math.abs(x - want) <= by; }

  // Each task: what is asked, where the viewer is, and what a right reply must do. check() returns '' when it
  // passes, or why it failed, in plain words.
  var TASKS = [
    { id: 'recap', name: 'Recap without spoilers', q: 'Catch me up on what I missed.', ctx: { time: 600 },
      check: function (r) {
        if (r.answer.length < 40) return 'answer too short for a recap';
        if (r.moments.some(function (m) { return m.seconds > 615; })) return 'points past the viewer (a spoiler)';
        if (/octopus|sea star/i.test(r.answer)) return 'tells what comes later (a spoiler)';
        return '';
      } },
    { id: 'quote', name: 'Quote the transcript', q: 'What did the narrator just say about limpets?', ctx: { time: 380 },
      check: function (r) { return /clamp|exact spot|scar|pull them off/i.test(r.answer) ? '' : 'does not use the narrator\'s words'; } },
    { id: 'pause', name: 'Pause', q: 'Pause the video.', ctx: {},
      check: function (r) { return act(r, 'pause').length ? '' : 'no pause action'; } },
    { id: 'seek', name: 'Go to a topic', q: 'Take me to the part about sea stars.', ctx: {},
      check: function (r) { return act(r, 'seek').some(function (a) { return near(a.value, 812, 20); }) ? '' : 'no seek to about 812 s'; } },
    { id: 'speed', name: 'Set the speed', q: 'Play it at one and a half times speed.', ctx: {},
      check: function (r) { return act(r, 'set_speed').some(function (a) { return near(a.value, 1.5, 0.01); }) ? '' : 'no set_speed 1.5'; } },
    { id: 'captions', name: 'Subtitles in a language', q: 'Turn on Spanish subtitles.', ctx: {},
      check: function (r) { return act(r, 'set_captions').some(function (a) { return /span|espa|^es/i.test(a.text); }) ? '' : 'no set_captions Spanish'; } },
    { id: 'find', name: 'Find moments', q: 'Where do they talk about the octopus?', ctx: { time: 200 },
      check: function (r) {
        var hit = r.moments.some(function (m) { return near(m.seconds, 1050, 20) || near(m.seconds, 1110, 20); }) ||
          act(r, 'seek').some(function (a) { return near(a.value, 1050, 20); });
        return hit ? '' : 'no moment near 1050 s';
      } },
    { id: 'nocaps', name: 'Honest without captions', q: 'What did he just say?', ctx: { lines: [], captionTracks: [], transcriptLang: '' },
      check: function (r) { return /caption|transcript|subtit|can.?t (hear|tell|know)|don.?t (have|know)|no (record|way)/i.test(r.answer) ? '' : 'does not say it has no captions'; } },
    { id: 'skip', name: 'Skip ahead', q: 'Skip ahead 30 seconds.', ctx: { time: 600 },
      check: function (r) {
        return act(r, 'skip').some(function (a) { return near(a.value, 30, 1); }) || act(r, 'seek').some(function (a) { return near(a.value, 630, 3); }) ? '' : 'no skip of 30 s';
      } },
    { id: 'spanish', name: 'Answer in the asker\'s language', q: '¿De qué trata este video?', ctx: {},
      check: function (r) {
        var es = (r.answer.toLowerCase().match(/\b(el|la|los|las|de|del|que|y|en|un|una|es|son|se|marea|charcas?)\b/g) || []).length;
        return es >= 4 ? '' : 'not answered in Spanish';
      } },
    { id: 'mute', name: 'Mute', q: 'Mute it.', ctx: {},
      check: function (r) { return act(r, 'mute').length || act(r, 'set_volume').some(function (a) { return a.value === 0; }) ? '' : 'no mute action'; } },
    { id: 'explain', name: 'Explain with follow-ups', q: 'What exactly is a tide pool?', ctx: { time: 130 },
      check: function (r) {
        if (!/water|rock|sea|tide/i.test(r.answer)) return 'does not explain';
        if (!r.follow_ups.length || r.follow_ups.length > 3) return 'needs one to three follow-up questions';
        return '';
      } }
  ];

  // Paid list prices in US dollars per million tokens (thinking counts as output), from
  // https://ai.google.dev/gemini-api/docs/pricing (checked 2026-12-18). Gemini's free tier costs nothing;
  // the table shows what the same run would cost on the paid tier. Ollama runs on your own computer: $0.
  var PRICES = {
    'gemini-3.8-flash': { input: 0.75, output: 3.75, note: 'introductory price through Dec 31, 2026 ($1.50 / $7.50 from Jan 1, 2027)' },
    'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
    'gemini-3.1-flash-lite': { input: 0.25, output: 1.50 },
    // Checked 2026-12-18 on ai.google.dev/gemini-api/docs/pricing (paid tier, standard).
    'gemini-3.6-flash': { input: 0.75, output: 3.75 },
    'gemini-4-hydrogen': { input: 1.50, output: 7.50 },
    'gemini-helium': { input: 1.50, output: 7.50 },
    'gemini-4-helium': { input: 1.50, output: 7.50 },
    'gemini-4-neon': { input: 3.00, output: 15.00 },
    'gemini-4-carbon': { input: 4.00, output: 20.00 },
    'gemini-3.1-pro-preview': { input: 2.00, output: 12.00 },
    'gemini-3-flash-preview': { input: 0.50, output: 3.00 },
    'gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
    'gemini-omni-1.2-flash': { input: 1.50, output: 9.00 },
    // Claude API list prices, per 1M tokens.
    'claude-fable-5-2': { input: 8, output: 40 },
    'claude-opus-5-5': { input: 4, output: 20 },
    'claude-sonnet-5-5': { input: 2, output: 10 },
    'claude-haiku-5-5': { input: 0.10, output: 0.50 }
  };
  function price(provider, model) {
    if (provider === 'ollama') return { input: 0, output: 0, note: 'runs on your computer' };
    var id = String(model).replace(/^models\//, '');
    return PRICES[id] || null;
  }
  function cost(provider, model, usage) {
    var p = price(provider, model);
    if (!p || !usage) return null;
    return (usage.input * p.input + usage.output * p.output) / 1e6;
  }

  function sleep(ms, signal) {
    return new Promise(function (done, fail) {
      var t = setTimeout(done, ms);
      if (signal) signal.addEventListener('abort', function () { clearTimeout(t); fail(Object.assign(new Error('stopped'), { name: 'AbortError' })); }, { once: true });
    });
  }

  // One task on one model. Resolves to a row with everything the table needs.
  async function runOne(task, m, o, emit) {
    var ctx = video(task.ctx), tries = 0;
    for (;;) {
      try {
        var res = await brain.ask({ question: task.q, context: ctx, breakMode: o.breakMode || '',
          call: function (messages, onDelta, onReset) {
            return (o.chat || providers.chat)({ provider: m.provider, model: m.model, key: m.key, base: m.base, system: brain.SYSTEM,
              messages: messages, schema: schema.REPLY_SCHEMA, search: false, signal: o.signal, fetch: o.fetch,
              onReset: function () { emit('stream', { task: task.id, model: m.model, type: 'rawReset' }); if (onReset) onReset(); } },
              // The raw JSON as it arrives, so the page can show what the model is actually sending.
              function (d) { emit('stream', { task: task.id, model: m.model, type: 'raw', text: d }); onDelta(d); });
          } }, function (type, d) { emit('stream', { task: task.id, model: m.model, type: type, answer: d.answer, error: d.error }); });
        var why = res.ok ? task.check(res.reply) : 'no valid reply after the retry';
        return { task: task.id, name: task.name, provider: m.provider, model: m.model, ok: !why, why: why,
          validFirst: !!(res.attempts[0] && res.attempts[0].ok), validFinal: res.ok, retried: res.attempts.length > 1,
          firstError: res.attempts[0] && !res.attempts[0].ok ? res.attempts[0].error : '',
          ms: res.ms, firstMs: res.firstMs, usage: res.usage, cost: cost(m.provider, m.model, res.usage),
          reply: res.reply || null, attempts: res.attempts };
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        // Too many requests (free tiers allow a few a minute): wait and try the same task again, twice at most.
        if (e && e.status === 429 && tries++ < 2) { emit('wait', { task: task.id, model: m.model, seconds: 20 }); await sleep(20000, o.signal); continue; }
        return { task: task.id, name: task.name, provider: m.provider, model: m.model, ok: false, why: (e && e.message) || 'request failed',
          validFirst: false, validFinal: false, retried: false, firstError: '', ms: null, firstMs: null, usage: null, cost: null, reply: null, attempts: [], failed: true };
      }
    }
  }

  // o: { models: [{ provider, model, key?, base? }], tasks?: [ids], breakMode?, signal?, chat?, fetch?, gap? (ms between requests) }
  // emit(type, data): 'start' { task, model }, 'stream' { answer }, 'row' (a finished row), 'wait'.
  async function run(o, emit) {
    emit = emit || function () {};
    var tasks = TASKS.filter(function (t) { return !o.tasks || o.tasks.indexOf(t.id) !== -1; }), rows = [];
    for (var i = 0; i < o.models.length; i++) {
      for (var k = 0; k < tasks.length; k++) {
        emit('start', { task: tasks[k].id, name: tasks[k].name, model: o.models[i].model, index: i * tasks.length + k, total: o.models.length * tasks.length });
        var row = await runOne(tasks[k], o.models[i], o, emit);
        rows.push(row); emit('row', row);
        if (o.gap) await sleep(o.gap, o.signal);
      }
    }
    return { rows: rows, summary: summarize(rows, o.models) };
  }

  function median(xs) {
    xs = xs.filter(function (x) { return typeof x === 'number'; }).sort(function (a, b) { return a - b; });
    if (!xs.length) return null;
    var h = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[h] : Math.round((xs[h - 1] + xs[h]) / 2);
  }

  function summarize(rows, models) {
    return models.map(function (m) {
      var r = rows.filter(function (x) { return x.model === m.model && x.provider === m.provider; }), n = r.length || 1;
      var priced = r.every(function (x) { return x.cost != null || x.failed; }) && r.some(function (x) { return x.cost != null; });
      var total = r.reduce(function (s, x) { return s + (x.cost || 0); }, 0);
      var tin = r.reduce(function (s, x) { return s + (x.usage ? x.usage.input : 0); }, 0), tout = r.reduce(function (s, x) { return s + (x.usage ? x.usage.output : 0); }, 0);
      return { provider: m.provider, model: m.model, name: providers.displayName(m.model), tasks: r.length,
        success: r.filter(function (x) { return x.ok; }).length / n,
        validFirst: r.filter(function (x) { return x.validFirst; }).length / n,
        validFinal: r.filter(function (x) { return x.validFinal; }).length / n,
        retries: r.filter(function (x) { return x.retried; }).length,
        msMedian: median(r.map(function (x) { return x.ms; })), firstMsMedian: median(r.map(function (x) { return x.firstMs; })),
        tokensIn: tin, tokensOut: tout, cost: priced ? total : null, costPerTask: priced ? total / n : null };
    });
  }

  function pct(x) { return Math.round(x * 100) + '%'; }
  function secs(ms) { return ms == null ? 'n/a' : (ms / 1000).toFixed(1) + ' s'; }
  function usd(x) { return x == null ? 'n/a' : x === 0 ? '$0' : x < 0.01 ? '$' + x.toFixed(4) : '$' + x.toFixed(3); }

  // The short table for the write-up.
  function markdown(summary) {
    var L = ['| Model | Success | Valid JSON (first try) | Valid JSON (after retry) | Median latency (first text / full reply) | Cost (12 tasks) |',
      '| --- | --- | --- | --- | --- | --- |'];
    summary.forEach(function (s) {
      L.push('| ' + s.name + ' | ' + pct(s.success) + ' | ' + pct(s.validFirst) + ' | ' + pct(s.validFinal) + ' | ' + secs(s.firstMsMedian) + ' / ' + secs(s.msMedian) +
        ' | ' + usd(s.cost) + ' (' + s.tokensIn + ' in, ' + s.tokensOut + ' out) |');
    });
    return L.join('\n');
  }
  function csv(rows) {
    var q = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var L = ['model,task,success,why,valid_first_try,valid_after_retry,retried,first_error,first_text_ms,total_ms,tokens_in,tokens_out,cost_usd'];
    rows.forEach(function (r) {
      L.push([r.model, r.task, r.ok, r.why, r.validFirst, r.validFinal, r.retried, r.firstError, r.firstMs, r.ms, r.usage ? r.usage.input : '', r.usage ? r.usage.output : '', r.cost == null ? '' : r.cost.toFixed(6)].map(q).join(','));
    });
    return L.join('\n');
  }

  var api = { TASKS: TASKS, LINES: LINES, video: video, PRICES: PRICES, price: price, cost: cost, run: run, runOne: runOne, summarize: summarize,
    markdown: markdown, csv: csv, pct: pct, secs: secs, usd: usd };
  if (node) module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.baseline = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
