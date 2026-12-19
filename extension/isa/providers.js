// Isa: the connection to the model providers. One call shape, four clients: Gemini, Ollama (a model
// running on this computer), Claude and OpenAI. Each one streams the reply and is asked for JSON that
// follows the reply schema (the provider's own "structured output" setting). The reply is still checked
// by schema.js afterwards: a provider's promise is not trusted.
(function (root) {
  'use strict';
  var S = typeof module !== 'undefined' ? require('./stream.js') : root.ISA.stream;

  var PROVIDERS = {
    gemini: { name: 'Gemini', base: 'https://generativelanguage.googleapis.com', needsKey: true,
      models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-4-neon'] },
    ollama: { name: 'Ollama', base: 'http://localhost:11434', needsKey: false, models: [] },
    anthropic: { name: 'Claude', base: 'https://api.anthropic.com', needsKey: true,
      models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
    openai: { name: 'OpenAI', base: 'https://api.openai.com', needsKey: true,
      models: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.1-terra', 'gpt-6-luna'] }
  };

  // "gemini-3.8-flash" -> "Gemini 3.8 Flash", "claude-opus-5-5" -> "Claude Opus 5.5", "llama3.2:3b" stays.
  function displayName(model) {
    var m = String(model || '').replace(/^models\//, '');
    if (/^claude-/.test(m)) {
      var p = m.split('-').slice(1), words = [], nums = [];
      p.forEach(function (x) { if (/^\d+$/.test(x)) nums.push(x); else words.push(x.charAt(0).toUpperCase() + x.slice(1)); });
      return 'Claude ' + words.join(' ') + (nums.length ? ' ' + nums.join('.') : '');
    }
    if (/^gpt-/i.test(m)) return 'GPT-' + m.slice(4).split('-').map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1); }).join(' ');
    if (/^gemini-/.test(m)) return m.split('-').map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1); }).join(' ');
    return m;
  }

  function fail(message, status) { var e = new Error(message); e.status = status || 0; e.isa = true; return e; }

  function findMessage(body) {
    try {
      var j = typeof body === 'string' ? JSON.parse(body) : body;
      if (Array.isArray(j)) j = j[0];
      var m = j && (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : '')) || j.message);
      return m ? String(m).slice(0, 300) : '';
    } catch (e) { return ''; }
  }

  function explain(provider, status, body) {
    var name = PROVIDERS[provider].name, said = findMessage(body);
    if (provider === 'ollama' && status === 403) return fail('Ollama refused this extension. Start it with OLLAMA_ORIGINS="chrome-extension://*" and try again.', status);
    if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test(said))) return fail('The ' + name + ' key was not accepted.', status);
    if (status === 404) return fail(name + ' does not know this model.' + (said ? ' ' + said : ''), status);
    if (status === 429) return fail(name + ' is rate limiting this key. Try again in a moment.', status);
    if (status >= 500) return fail(name + ' is having trouble right now. Try again.', status);
    return fail(said || name + ' returned an error (' + status + ').', status);
  }

  // POSTs `body` and feeds the response text to `reader` (an object with push/end) as it arrives.
  async function postStream(provider, url, headers, body, reader, signal, fetchFn) {
    var res;
    try {
      res = await (fetchFn || fetch)(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body), signal: signal });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw fail(provider === 'ollama' ? 'Ollama is not running on this computer.' : 'Could not reach ' + PROVIDERS[provider].name + '. Check the connection.', 0);
    }
    if (!res.ok) { var t = ''; try { t = await res.text(); } catch (e) { /* no body */ } throw explain(provider, res.status, t); }
    var rd = res.body.getReader(), dec = new TextDecoder();
    for (;;) { var r = await rd.read(); if (r.done) break; reader.push(dec.decode(r.value, { stream: true })); }
    reader.end();
  }

  // Models that refused Google Search together with JSON output (this run of the worker).
  var noSearch = {};

  function geminiBody(o, search) {
    var gen = { responseMimeType: 'application/json', responseJsonSchema: o.schema };
    // Gemini 3 and later take a thinking level; "low" is the lowest all of them accept.
    if (/gemini-([3-9]|\d\d)/.test(o.model)) gen.thinkingConfig = { thinkingLevel: 'low' };
    var body = {
      systemInstruction: { parts: [{ text: o.system }] },
      contents: o.messages.map(function (m) {
        var parts = [];
        if (m.audio) parts.push({ inlineData: { mimeType: m.audio.mime, data: m.audio.data } });
        if (m.image) parts.push({ inlineData: { mimeType: m.image.mime, data: m.image.data } });
        parts.push({ text: m.content });
        return { role: m.role === 'assistant' ? 'model' : 'user', parts: parts };
      }),
      generationConfig: gen
    };
    if (search) body.tools = [{ google_search: {} }];
    return body;
  }

  async function gemini(o, onDelta) {
    var model = String(o.model).replace(/^models\//, '');
    var url = o.base + '/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse';
    async function run(search) {
      var text = '', sources = [], seen = {}, blocked = '', errored = '', usage = null;
      var reader = S.sseEvents(function (ev) {
        var j; try { j = JSON.parse(ev.data); } catch (e) { return; }
        if (j.error) { errored = findMessage(j) || 'Gemini reported an error.'; return; }
        // Token counts come with the stream (the last count is the total); thinking is billed as output.
        if (j.usageMetadata) { var u = j.usageMetadata; usage = { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }; }
        if (j.promptFeedback && j.promptFeedback.blockReason) blocked = j.promptFeedback.blockReason;
        (j.candidates || []).forEach(function (c) {
          ((c.content && c.content.parts) || []).forEach(function (p) {
            if (p.thought || typeof p.text !== 'string') return;
            text += p.text; onDelta(p.text);
          });
          var g = c.groundingMetadata;
          if (g && (g.webSearchQueries || g.groundingChunks) && o.onEvent) o.onEvent('search');
          if (g) (g.groundingChunks || []).forEach(function (ch) {
            if (ch.web && ch.web.uri && !seen[ch.web.uri]) { seen[ch.web.uri] = 1; sources.push({ url: ch.web.uri, title: ch.web.title || '' }); }
          });
        });
      });
      await postStream('gemini', url, { 'x-goog-api-key': o.key }, geminiBody(o, search), reader, o.signal, o.fetch);
      if (errored) throw fail(errored, 0);
      if (blocked && !text) throw fail('Gemini blocked the question (' + blocked + ').', 0);
      return { text: text, sources: sources, searched: search, usage: usage };
    }
    return withSearch('gemini', model, o, run);
  }

  // Runs with web search when it is switched on. Some models don't take search and JSON output together:
  // on a refusal (HTTP 400) the request goes again without search, and that is remembered for the model.
  async function withSearch(provider, model, o, run) {
    var id = provider + ':' + model, search = !!o.search && !noSearch[id];
    try { return await run(search); }
    catch (e) {
      if (search && e && e.status === 400) { noSearch[id] = true; if (o.onReset) o.onReset(); return run(false); }
      throw e;
    }
  }

  async function ollama(o, onDelta) {
    var text = '', errored = '', usage = null;
    var reader = S.ndjsonLines(function (j) {
      if (j.error) { errored = String(j.error); return; }
      if (j.done) usage = { input: j.prompt_eval_count || 0, output: j.eval_count || 0 };
      var t = j.message && j.message.content;
      if (typeof t === 'string' && t) { text += t; onDelta(t); }
    });
    var messages = [{ role: 'system', content: o.system }].concat(o.messages.map(function (m) { var x = { role: m.role, content: m.content }; if (m.image) x.images = [m.image.data]; return x; }));
    await postStream('ollama', o.base + '/api/chat', {}, { model: o.model, messages: messages, stream: true, format: o.schema, options: { temperature: 0.2 } }, reader, o.signal, o.fetch);
    if (errored) throw fail('Ollama: ' + errored.slice(0, 200), 0);
    return { text: text, sources: [], searched: false, usage: usage };
  }

  function addSource(list, seen, url, title) {
    if (typeof url !== 'string' || !/^https?:\/\//.test(url) || seen[url]) return;
    seen[url] = 1; list.push({ url: url, title: title || '' });
  }

  async function anthropic(o, onDelta) {
    function run(search) {
      var text = '', stop = '', errored = '', sources = [], seen = {}, usage = { input: 0, output: 0 };
      var reader = S.sseEvents(function (ev) {
        var j; try { j = JSON.parse(ev.data); } catch (e) { return; }
        if (j.type === 'error') { errored = findMessage(j) || 'Claude reported an error.'; return; }
        if (j.type === 'message_start' && j.message && j.message.usage) usage.input = (j.message.usage.input_tokens || 0) + (j.message.usage.cache_read_input_tokens || 0) + (j.message.usage.cache_creation_input_tokens || 0);
        if (j.type === 'message_delta' && j.usage && j.usage.output_tokens != null) usage.output = j.usage.output_tokens;
        if (j.type === 'content_block_start' && j.content_block) {
          var cb = j.content_block;
          // Anything said before a search is not the reply: the reply is the text after the last search.
          if (cb.type === 'server_tool_use') { if (o.onEvent) o.onEvent('search'); if (text) { text = ''; if (o.onReset) o.onReset(); } }
          if (cb.type === 'web_search_tool_result' && Array.isArray(cb.content)) cb.content.forEach(function (r) { if (r && r.type === 'web_search_result') addSource(sources, seen, r.url, r.title); });
        }
        if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') { text += j.delta.text; onDelta(j.delta.text); }
        if (j.type === 'message_delta' && j.delta && j.delta.stop_reason) stop = j.delta.stop_reason;
      });
      var body = { model: o.model, max_tokens: 16000, stream: true, system: o.system,
        messages: o.messages.map(function (m) {
          return { role: m.role, content: m.image ? [{ type: 'image', source: { type: 'base64', media_type: m.image.mime, data: m.image.data } }, { type: 'text', text: m.content }] : m.content };
        }),
        output_config: { effort: 'low', format: { type: 'json_schema', schema: o.schema } } };
      if (search) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }];
      return postStream('anthropic', o.base + '/v1/messages',
        { 'x-api-key': o.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body, reader, o.signal, o.fetch).then(function () {
        if (errored) throw fail(errored, 0);
        if (stop === 'refusal') throw fail('Claude declined to answer that.', 0);
        return { text: text, sources: sources, searched: search, usage: usage.input || usage.output ? usage : null };
      });
    }
    return withSearch('anthropic', o.model, o, run);
  }

  async function openai(o, onDelta) {
    function run(search) {
      var text = '', errored = '', sources = [], seen = {}, usage = null;
      var cite = function (a) { if (a && a.type === 'url_citation') addSource(sources, seen, a.url, a.title); };
      var reader = S.sseEvents(function (ev) {
        var j; try { j = JSON.parse(ev.data); } catch (e) { return; }
        if (j.type === 'response.output_text.delta' && typeof j.delta === 'string') { text += j.delta; onDelta(j.delta); }
        if (j.type === 'response.output_text.annotation.added') cite(j.annotation);
        if (/^response\.web_search_call\.(in_progress|searching)$/.test(j.type || '') && o.onEvent) o.onEvent('search');
        if (j.type === 'response.completed' && j.response && Array.isArray(j.response.output)) j.response.output.forEach(function (it) {
          ((it && it.content) || []).forEach(function (c) { ((c && c.annotations) || []).forEach(cite); });
        });
        if (j.type === 'response.completed' && j.response && j.response.usage) usage = { input: j.response.usage.input_tokens || 0, output: j.response.usage.output_tokens || 0 };
        if (j.type === 'error' || j.type === 'response.failed') errored = findMessage(j.response || j) || 'OpenAI reported an error.';
      });
      var body = { model: o.model, instructions: o.system, stream: true, store: false,
        input: o.messages.map(function (m) {
          return { role: m.role, content: m.image ? [{ type: 'input_text', text: m.content }, { type: 'input_image', image_url: 'data:' + m.image.mime + ';base64,' + m.image.data }] : m.content };
        }),
        text: { format: { type: 'json_schema', name: 'isa_reply', strict: true, schema: o.schema } } };
      if (/^(o\d|gpt-([5-9]|\d\d))/i.test(o.model)) body.reasoning = { effort: 'low' };
      if (search) body.tools = [{ type: 'web_search' }];
      return postStream('openai', o.base + '/v1/responses', { authorization: 'Bearer ' + o.key }, body, reader, o.signal, o.fetch).then(function () {
        if (errored) throw fail(errored, 0);
        return { text: text, sources: sources, searched: search, usage: usage };
      });
    }
    return withSearch('openai', o.model, o, run);
  }

  var CLIENTS = { gemini: gemini, ollama: ollama, anthropic: anthropic, openai: openai };

  // o: { provider, model, key, base?, system, messages: [{ role: 'user' | 'assistant', content }], schema,
  //      search?, signal?, fetch? }.  Resolves to { text, sources, searched, usage: { input, output } tokens or null }.
  function chat(o, onDelta) {
    var p = PROVIDERS[o.provider];
    if (!p) return Promise.reject(fail('Unknown provider.', 0));
    if (p.needsKey && !o.key) return Promise.reject(fail('Add your ' + p.name + ' key in Isa settings.', 0));
    if (!o.model) return Promise.reject(fail('Choose a model in Isa settings.', 0));
    var opts = Object.assign({}, o, { base: String(o.base || p.base).replace(/\/+$/, '') });
    return CLIENTS[o.provider](opts, onDelta || function () {});
  }

  // The models a key can use (or the models installed in Ollama), for the settings menu.
  async function listModels(o) {
    var p = PROVIDERS[o.provider], base = String(o.base || p.base).replace(/\/+$/, ''), f = o.fetch || fetch;
    try {
      if (o.provider === 'ollama') {
        var r = await f(base + '/api/tags');
        if (!r.ok) throw explain('ollama', r.status, await r.text());
        return ((await r.json()).models || []).map(function (m) { return m.name; });
      }
      if (o.provider === 'gemini' && o.key) {
        var g = await f(base + '/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': o.key } });
        if (!g.ok) throw explain('gemini', g.status, await g.text());
        var names = ((await g.json()).models || []).filter(function (m) {
          return (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1 && /gemini/.test(m.name) && !/tts|image|embedding|live|audio/.test(m.name);
        }).map(function (m) { return m.name.replace(/^models\//, ''); });
        return names.length ? names : p.models;
      }
    } catch (e) { if (e && e.isa) throw e; throw fail(o.provider === 'ollama' ? 'Ollama is not running on this computer.' : 'Could not reach ' + p.name + '.', 0); }
    return p.models;
  }

  // A natural voice for an answer, from Gemini's speech model with the same Gemini key.
  // Resolves to { data (base64, 16-bit mono PCM), rate } or throws.
  async function speak(o) {
    var base = String(o.base || PROVIDERS.gemini.base).replace(/\/+$/, ''), f = o.fetch || fetch;
    // Only the words to say: an instruction in front of them gets read out too.
    var body = { contents: [{ parts: [{ text: String(o.text).slice(0, 1800) }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voice || 'Aoede' } } } } };
    var res = await f(base + '/v1beta/models/' + encodeURIComponent(o.model || TTS_MODEL) + ':generateContent',
      { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': o.key }, body: JSON.stringify(body), signal: o.signal });
    if (!res.ok) throw explain('gemini', res.status, await res.text());
    var j = await res.json(), part = null;
    ((j.candidates || [])[0] && (j.candidates[0].content || {}).parts || []).forEach(function (p) { if (!part && p.inlineData && p.inlineData.data) part = p.inlineData; });
    if (!part) throw fail('No voice came back.', 0);
    var m = /rate=(\d+)/.exec(part.mimeType || '');
    return { data: part.data, rate: m ? Number(m[1]) : 24000 };
  }
  var TTS_MODEL = 'gemini-3.8-flash-tts';

  // The same voice, streamed: onChunk(base64 PCM, rate) is called as the audio arrives, so she starts speaking
  // in under a second instead of after the whole answer has been made.
  async function speakStream(o, onChunk) {
    var base = String(o.base || PROVIDERS.gemini.base).replace(/\/+$/, ''), got = 0, errored = '';
    var reader = S.sseEvents(function (ev) {
      var j; try { j = JSON.parse(ev.data); } catch (e) { return; }
      if (j.error) { errored = findMessage(j) || 'error'; return; }
      ((j.candidates || [])[0] && (j.candidates[0].content || {}).parts || []).forEach(function (p) {
        if (!p.inlineData || !p.inlineData.data) return;
        var m = /rate=(\d+)/.exec(p.inlineData.mimeType || ''); got++;
        onChunk(p.inlineData.data, m ? Number(m[1]) : 24000);
      });
    });
    var body = { contents: [{ parts: [{ text: String(o.text).slice(0, 1800) }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voice || 'Aoede' } } } } };
    await postStream('gemini', base + '/v1beta/models/' + encodeURIComponent(o.model || TTS_MODEL) + ':streamGenerateContent?alt=sse', { 'x-goog-api-key': o.key }, body, reader, o.signal, o.fetch);
    if (!got) throw fail(errored || 'No voice came back.', 0);
    return got;
  }

  // What was said in a short recording (base64 WAV), written out by Gemini. Much better than the browser's own
  // recognition with names, accents and a video playing in the background. Resolves to the text, '' for silence.
  async function transcribe(o) {
    var base = String(o.base || PROVIDERS.gemini.base).replace(/\/+$/, ''), f = o.fetch || fetch, model = o.model || 'gemini-3.8-flash';
    var prompt = 'Write down exactly what the person says in this recording, in the language they speak, with normal punctuation. ' +
      'They are speaking to an assistant about a video they are watching' + (o.hint ? ' (' + String(o.hint).slice(0, 300) + ')' : '') + '. ' +
      'The video may be playing quietly in the background: leave that out. Reply with only their words and nothing else. If they say nothing, reply with nothing.';
    var gen = { temperature: 0 };
    if (/gemini-([3-9]|\d\d)/.test(model)) gen.thinkingConfig = { thinkingLevel: 'low' };
    var res = await f(base + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': o.key }, signal: o.signal,
        body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: o.audio } }, { text: prompt }] }], generationConfig: gen }) });
    if (!res.ok) throw explain('gemini', res.status, await res.text());
    var j = await res.json(), text = '';
    ((j.candidates || [])[0] && (j.candidates[0].content || {}).parts || []).forEach(function (p) { if (!p.thought && typeof p.text === 'string') text += p.text; });
    return text.replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim().slice(0, 2000);
  }

  var api = { transcribe: transcribe, speak: speak, speakStream: speakStream, PROVIDERS: PROVIDERS, chat: chat, listModels: listModels, displayName: displayName, geminiBody: geminiBody };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.providers = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
