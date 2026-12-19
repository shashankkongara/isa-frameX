// The Baseline page: pick two models, run the twelve baseline tasks on each (in the background worker, where the
// keys are), watch every reply stream in, and get the table of success, valid JSON, latency and cost.
(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome, P = ISA.providers.PROVIDERS;
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  var DEFAULT = [{ provider: 'gemini', model: 'gemini-3.8-flash' }, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }];
  var STORE = 'isaBaselinePicks';
  var settings = null, port = null, rows = [], last = null, total = 24;

  function send(m) { return new Promise(function (r) { try { var p = api.runtime.sendMessage(m, function (x) { void api.runtime.lastError; if (!p || !p.then) r(x); }); if (p && p.then) p.then(r, function () { r(null); }); } catch (e) { r(null); } }); }

  var models = Array.prototype.slice.call(document.querySelectorAll('.model'));
  models.forEach(function (box) {
    var sel = box.querySelector('.prov'), name = box.querySelector('.name'), other = box.querySelector('.other');
    Object.keys(P).forEach(function (k) { var o = el('option', null, P[k].name); o.value = k; sel.appendChild(o); });
    sel.addEventListener('change', function () { keys(); fillModels(box, ''); save(); });
    name.addEventListener('change', function () { other.hidden = name.value !== '?'; if (!other.hidden) other.focus(); save(); });
    other.addEventListener('change', save);
  });
  function modelOf(b) { var n = b.querySelector('.name').value; return n === '?' ? b.querySelector('.other').value.trim() : n; }
  function picks() { return models.map(function (b) { return { provider: b.querySelector('.prov').value, model: modelOf(b) }; }); }
  // The menu lists the models this key can use (or the models Ollama has), plus "Other" for any model id.
  function fillModels(box, want) {
    var prov = box.querySelector('.prov').value, name = box.querySelector('.name'), other = box.querySelector('.other');
    var put = function (list) {
      name.textContent = '';
      if (want && list.indexOf(want) === -1) list = [want].concat(list);
      list.forEach(function (m) { var o = el('option', null, ISA.providers.displayName(m) + (ISA.providers.displayName(m) === m ? '' : '  ·  ' + m)); o.value = m; name.appendChild(o); });
      var o = el('option', null, 'Other model…'); o.value = '?'; name.appendChild(o);
      name.value = want || list[0] || '?'; other.hidden = name.value !== '?';
      save();
    };
    put((P[prov].models || []).slice());
    send({ isa: 'models', provider: prov }).then(function (r) {
      if (box.querySelector('.prov').value !== prov || !r || !r.models || !r.models.length) return;
      put(r.models.slice(), name.value === '?' ? '' : name.value || want);
    });
  }
  function save() { try { var o = {}; o[STORE] = picks(); api.storage.local.set(o); } catch (e) { /* no storage */ } }

  // One key line for each provider the two models need. A saved key shows only its last four characters.
  function keys() {
    var box = $('keys'); box.textContent = '';
    var need = {}; picks().forEach(function (m) { if (P[m.provider] && P[m.provider].needsKey) need[m.provider] = 1; });
    Object.keys(need).forEach(function (p) {
      var line = el('div', 'key'), have = settings && settings.keys && settings.keys[p];
      line.appendChild(el('span', null, P[p].name + ' key'));
      var input = el('input', 'secret'); input.type = 'text'; input.name = 'isa-key-' + p; input.autocomplete = 'off'; input.placeholder = have ? 'Saved ' + have : 'Paste your key';
      var b = el('button', null, 'Save');
      b.addEventListener('click', function () {
        send({ isa: 'set', patch: { keyFor: p, key: input.value } }).then(function (s) { if (s) settings = s; input.value = ''; keys(); models.forEach(function (bx) { if (bx.querySelector('.prov').value === p) fillModels(bx, modelOf(bx)); }); });
      });
      line.appendChild(input); line.appendChild(b);
      if (have) line.appendChild(el('span', 'saved', '✓'));
      box.appendChild(line);
    });
    if (picks().some(function (m) { return m.provider === 'ollama'; })) {
      box.appendChild(el('div', 'why', 'Ollama: start it with OLLAMA_ORIGINS="chrome-extension://*" ollama serve, and pull the model first.'));
    }
  }

  Promise.all([send({ isa: 'settings' }), new Promise(function (r) { try { var p = api.storage.local.get(STORE, function (o) { if (!p || !p.then) r(o); }); if (p && p.then) p.then(r, function () { r({}); }); } catch (e) { r({}); } })]).then(function (got) {
    settings = got[0];
    var saved = (got[1] && got[1][STORE]) || DEFAULT;
    models.forEach(function (b, i) { var m = saved[i] || DEFAULT[i]; b.querySelector('.prov').value = P[m.provider] ? m.provider : 'gemini'; fillModels(b, m.model || DEFAULT[i].model); });
    var brk = $('brk');
    Object.keys((settings && settings.breakModes) || {}).forEach(function (k) { var o = el('option', null, settings.breakModes[k]); o.value = k; brk.appendChild(o); });
    keys();
  });

  function state(t, err) { $('state').textContent = t; $('state').className = err ? 'err' : ''; }
  function running(on) { $('run').disabled = on; $('stop').disabled = !on; models.forEach(function (b) { b.querySelectorAll('select,input').forEach(function (x) { x.disabled = on; }); }); }

  $('run').addEventListener('click', function () {
    var m = picks();
    if (m.some(function (x) { return !x.model; })) return state('Choose both models.', true);
    rows = []; last = null; total = m.length * 12;
    $('live').hidden = false; $('results').hidden = false; $('prog').style.width = '0';
    $('stream').textContent = ''; $('raw').textContent = ''; $('note').textContent = ''; $('sum').tBodies[0].textContent = ''; $('foot').textContent = '';
    table(m);
    running(true); state('Running');
    port = api.runtime.connect({ name: 'bench' });
    port.onMessage.addListener(onMsg);
    port.onDisconnect.addListener(function () { port = null; running(false); });
    port.postMessage({ t: 'run', models: m, breakMode: $('brk').value, gap: Number($('gap').value) });
  });
  $('stop').addEventListener('click', function () { if (port) port.postMessage({ t: 'stop' }); });

  function onMsg(msg) {
    var d = msg.data || {};
    if (msg.t === 'start') {
      $('now').textContent = (d.index + 1) + ' of ' + d.total + ' · ' + ISA.providers.displayName(d.model) + ' · ' + d.name;
      $('prog').style.width = (d.index / d.total * 100) + '%';
      $('stream').textContent = ''; $('raw').textContent = ''; $('stream').className = 'stream'; $('note').textContent = '';
    }
    // The answer as it arrives, read out of the JSON while it is still incomplete.
    if (msg.t === 'stream' && d.type === 'delta') $('stream').textContent = d.answer || '';
    if (msg.t === 'stream' && d.type === 'raw') { $('raw').textContent += d.text; $('raw').scrollTop = 1e6; }
    if (msg.t === 'stream' && d.type === 'rawReset') $('raw').textContent = '';
    if (msg.t === 'stream' && d.type === 'retry') { $('note').textContent = 'Rejected: ' + d.error + ' Asking again with this error.'; $('stream').textContent = ''; $('raw').textContent = ''; }
    if (msg.t === 'wait') $('note').textContent = 'Rate limited. Waiting ' + d.seconds + ' s, then the same task again.';
    if (msg.t === 'row') { rows.push(d); cell(d); $('prog').style.width = (rows.length / total * 100) + '%'; $('stream').className = 'stream idle'; }
    if (msg.t === 'done') { last = msg; summary(msg.summary); finish('Done'); }
    if (msg.t === 'stopped') { if (msg.summary && msg.summary.length) { last = msg; summary(msg.summary); finish('Stopped. The table shows the ' + rows.length + ' tasks that finished.'); } else finish('Stopped'); }
    if (msg.t === 'error') { state(msg.message, true); finish(''); }
  }
  function finish(t) { if (t) state(t); running(false); $('stream').className = 'stream idle'; if (port) { try { port.disconnect(); } catch (e) { /* gone */ } port = null; } }

  // The per task grid: one row per task, one column per model.
  function table(m) {
    var head = $('tasks').tHead.rows[0];
    while (head.cells.length > 1) head.deleteCell(1);
    m.forEach(function (x) { head.appendChild(el('th', null, ISA.providers.displayName(x.model))); });
    var body = $('tasks').tBodies[0]; body.textContent = '';
    // Task names come with the first rows; until then the rows are numbered.
    for (var i = 0; i < 12; i++) { var tr = el('tr'); tr.appendChild(el('td', null, '')); m.forEach(function () { tr.appendChild(el('td', null, '·')); }); body.appendChild(tr); }
  }
  function cell(r) {
    var mi = picks().findIndex(function (x) { return x.model === r.model && x.provider === r.provider; });
    var ti = ['recap', 'quote', 'pause', 'seek', 'speed', 'captions', 'find', 'nocaps', 'skip', 'spanish', 'mute', 'explain'].indexOf(r.task);
    var tr = $('tasks').tBodies[0].rows[ti]; if (!tr) return;
    tr.cells[0].textContent = r.name;
    var td = tr.cells[mi + 1]; td.textContent = '';
    var det = el('details'), sum = el('summary');
    sum.appendChild(el('span', r.ok ? 'ok' : 'no', r.ok ? '✓' : '✗'));
    if (r.retried) sum.appendChild(el('span', 'rt', ' retried'));
    sum.appendChild(el('span', 'why', ' ' + (r.ms != null ? (r.ms / 1000).toFixed(1) + ' s' : '') + (r.why ? ' · ' + r.why : '')));
    det.appendChild(sum);
    r.attempts.forEach(function (a, i) {
      det.appendChild(el('div', 'why', 'Reply ' + (i + 1) + ': ' + (a.ok ? 'valid' : 'rejected, ' + a.error) + (a.damaged ? ' (damaged on purpose)' : '')));
      det.appendChild(el('pre', null, a.raw || '(empty)'));
    });
    td.appendChild(det);
  }
  function summary(list) {
    var B = ISA.baseline || null, body = $('sum').tBodies[0]; body.textContent = '';
    var pct = function (x) { return Math.round(x * 100) + '%'; }, secs = function (ms) { return ms == null ? 'n/a' : (ms / 1000).toFixed(1) + ' s'; };
    var usd = function (x) { return x == null ? 'n/a' : x === 0 ? '$0' : x < 0.01 ? '$' + x.toFixed(4) : '$' + x.toFixed(3); };
    list.forEach(function (s) {
      var tr = el('tr');
      [s.name, pct(s.success), pct(s.validFirst), pct(s.validFinal), secs(s.firstMsMedian) + ' / ' + secs(s.msMedian), usd(s.cost) + ' · ' + s.tokensIn + ' in, ' + s.tokensOut + ' out'].forEach(function (t) { tr.appendChild(el('td', null, t)); });
      body.appendChild(tr);
    });
    $('foot').textContent = 'Cost is tokens times the paid list price (Gemini 3.8 Flash $0.75 in / $3.75 out per million tokens until Dec 31, 2026; Gemini 3.5 Flash-Lite $0.30 / $2.50; Ollama $0). On Gemini\'s free tier you pay nothing. Search is off for the baseline.';
    void B;
  }
  // ---------- JSON lab: one question, shown at every step ----------
  $('schema').textContent = JSON.stringify(ISA.schema.REPLY_SCHEMA, null, 2);
  ['Take me to the part about sea stars.', 'Pause the video.', 'Where do they talk about the octopus?', 'Turn on Spanish subtitles.', 'Catch me up on what I missed.'].forEach(function (t) {
    var b = el('button', null, t); b.addEventListener('click', function () { $('q').value = t; labAsk(); }); $('tries').appendChild(b);
  });
  var labPort = null, labRaw = '';
  function stamp(sec) { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  function addCheck(ok, title, detail, sent, shown) {
    var c = el('div', 'check ' + (ok ? 'good' : 'bad'));
    c.appendChild(el('b', null, title)); if (detail) c.appendChild(el('div', null, detail));
    // A reply damaged by Break replies streamed in fine; this is the damaged copy that was checked.
    if (shown) { c.appendChild(el('div', 'why', 'The reply as checked, after the damage:')); c.appendChild(el('pre', 'raw', shown)); }
    if (sent) c.appendChild(el('div', 'sent', 'Sent back to the model: ' + sent));
    $('checks').appendChild(c);
  }
  function row(k, v) { $('uses').appendChild(el('div', 'k', k)); var d = el('div'); if (typeof v === 'string') d.textContent = v; else v.forEach(function (n) { d.appendChild(n); }); $('uses').appendChild(d); }
  function labAsk() {
    var q = $('q').value.trim(); if (!q) return;
    var m = picks()[Number($('labModel').value)];
    $('labOut').hidden = false; $('labRaw').textContent = ''; $('checks').textContent = ''; $('uses').textContent = ''; labRaw = '';
    $('ask').disabled = true;
    if (labPort) try { labPort.disconnect(); } catch (e) { /* gone */ }
    var p = labPort = api.runtime.connect({ name: 'bench' }), n = 0;
    p.onMessage.addListener(function (msg) {
      if (msg.t === 'request') { n++; if (n > 1) { $('labRaw').textContent += '\n\n── request ' + n + ' ──\n'; } }
      if (msg.t === 'raw') { $('labRaw').textContent += msg.text; $('labRaw').scrollTop = 1e6; }
      if (msg.t === 'rawReset') $('labRaw').textContent = '';
      if (msg.t === 'retry') addCheck(false, 'Reply ' + n + ': rejected', msg.error, msg.message);
      if (msg.t === 'error') { addCheck(false, 'Failed', msg.message); done(); }
      if (msg.t === 'answer') {
        var r = msg.result, last = r.attempts[r.attempts.length - 1];
        if (r.attempts.length > 1 || !r.ok) $('checks').textContent = '';
        r.attempts.forEach(function (a, i) { addCheck(a.ok, 'Reply ' + (i + 1) + ': ' + (a.ok ? 'valid' : 'rejected') + (a.damaged ? ' (damaged on purpose by Break replies)' : ''), a.ok ? 'Every field present with the right type, actions allowed, times inside the video.' : a.error, a.sent, a.damaged ? a.raw : ''); });
        if (!r.ok) addCheck(false, 'No valid reply after one retry', 'Isa shows "' + r.error + '" and does nothing.');
        var info = (r.ms != null ? (r.ms / 1000).toFixed(1) + ' s' : '') + (r.firstMs != null ? ', first text after ' + (r.firstMs / 1000).toFixed(1) + ' s' : '') + (r.usage ? ' · ' + r.usage.input + ' tokens in, ' + r.usage.output + ' out' : '') + (r.cost != null ? ' · ' + (r.cost < 0.01 ? '$' + r.cost.toFixed(5) : '$' + r.cost.toFixed(3)) : '');
        if (info) $('checks').appendChild(el('div', 'why', info));
        if (r.ok && r.reply) {
          var x = r.reply;
          row('answer', 'Shown in the chat: ' + x.answer);
          row('moments', x.moments.length ? x.moments.map(function (mm) { return el('span', 'pill t', stamp(mm.seconds) + '  ' + mm.label); }).concat([el('div', 'why', 'Clickable times: a click jumps the video there.')]) : 'none');
          row('actions', x.actions.length ? x.actions.map(function (a) { return el('span', 'pill', a.type + (a.type === 'seek' ? ' → ' + stamp(a.value) : a.value ? ' ' + a.value : '') + (a.text ? ' "' + a.text + '"' : '')); }).concat([el('div', 'why', 'Done on the player right away, only after the check passes.')]) : 'none');
          row('follow_ups', x.follow_ups.length ? x.follow_ups.map(function (f) { return el('span', 'pill', f); }).concat([el('div', 'why', 'Shown as chips under the answer.')]) : 'none');
        }
        done();
      }
      if (msg.t === 'stopped') done();
    });
    function done() { $('ask').disabled = false; try { p.disconnect(); } catch (e) { /* gone */ } if (labPort === p) labPort = null; }
    p.postMessage({ t: 'one', model: m, question: q, breakMode: $('brk').value });
  }
  $('ask').addEventListener('click', labAsk);
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter') labAsk(); });

  $('copy').addEventListener('click', function () {
    if (!last) return;
    navigator.clipboard.writeText(last.markdown).then(function () { $('copied').textContent = 'Copied as a Markdown table'; setTimeout(function () { $('copied').textContent = ''; }, 2000); });
  });
  $('dl').addEventListener('click', function () {
    if (!last) return;
    var a = el('a'); a.href = URL.createObjectURL(new Blob([last.csv], { type: 'text/csv' })); a.download = 'isa-baseline.csv'; a.click();
  });
})();
