// Isa: each provider client streams the reply and asks for schema JSON in that provider's own way.
const assert = require('assert');
const P = require('../extension/isa/providers.js'), { REPLY_SCHEMA, check } = require('../extension/isa/schema.js');
const { start } = require('./isa-stub.js');
(async () => {
  const stub = await start(0);
  const ask = (provider, extra) => {
    const got = [];
    return P.chat(Object.assign({ onReset: () => { got.length = 0; }, provider, model: 'm-1', key: 'k-test', base: stub.url, system: 'SYS', schema: REPLY_SCHEMA,
      messages: [{ role: 'user', content: 'VIDEO\n\nQUESTION\nCatch me up' }, { role: 'assistant', content: '{}' }, { role: 'user', content: 'x\n\nQUESTION\nCatch me up' }] }, extra), (d) => got.push(d))
      .then((r) => ({ r, got, sent: stub.log[stub.log.length - 1] }));
  };
  for (const p of ['gemini', 'ollama', 'anthropic', 'openai']) {
    const { r, got, sent } = await ask(p, { model: p === 'gemini' ? 'gemini-3.8-flash' : 'm-1', search: true });
    assert(got.length > 5, p + ' streamed in pieces'); assert.strictEqual(got.join(''), r.text);
    assert(check(r.text, { duration: 1450 }).ok, p + ' reply passes the check');
    const b = sent.body;
    if (p === 'gemini') {
      assert.strictEqual(sent.url, '/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse'); assert.strictEqual(sent.headers['x-goog-api-key'], 'k-test');
      assert.strictEqual(b.generationConfig.responseMimeType, 'application/json'); assert.deepStrictEqual(b.generationConfig.responseJsonSchema, REPLY_SCHEMA);
      assert.strictEqual(b.generationConfig.thinkingConfig.thinkingLevel, 'low'); assert.strictEqual(b.systemInstruction.parts[0].text, 'SYS');
      assert.deepStrictEqual(b.contents.map((c) => c.role), ['user', 'model', 'user']); assert.deepStrictEqual(b.tools, [{ google_search: {} }]);
      assert.deepStrictEqual(r.sources, [{ url: 'https://example.org/tide-pools', title: 'Tide pools' }]);
    } else if (p === 'ollama') {
      assert.strictEqual(sent.url, '/api/chat'); assert.deepStrictEqual(b.format, REPLY_SCHEMA); assert.strictEqual(b.stream, true); assert.strictEqual(b.messages[0].role, 'system');
    } else if (p === 'anthropic') {
      assert.strictEqual(sent.headers['x-api-key'], 'k-test'); assert.strictEqual(sent.headers['anthropic-version'], '2023-06-01');
      assert.deepStrictEqual(b.output_config.format, { type: 'json_schema', schema: REPLY_SCHEMA }); assert.strictEqual(b.stream, true); assert.strictEqual(b.system, 'SYS');
      assert(!('temperature' in b) && !('thinking' in b));
      assert.deepStrictEqual(b.tools, [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]);
      assert.deepStrictEqual(r.sources, [{ url: 'https://example.org/tide-pools', title: 'Tide pools' }]); assert(!/Let me check/.test(r.text), 'talk before a search is not part of the reply');
    } else {
      assert.strictEqual(sent.headers.authorization, 'Bearer k-test'); assert.deepStrictEqual(b.text.format.schema, REPLY_SCHEMA); assert.strictEqual(b.text.format.strict, true); assert.strictEqual(b.store, false);
      assert.deepStrictEqual(b.tools, [{ type: 'web_search' }]); assert.deepStrictEqual(r.sources, [{ url: 'https://example.org/tide-pools', title: 'Tide pools' }]);
    }
    console.log(p + ': streamed ' + got.length + ' pieces, schema sent, reply valid');
  }
  // A picture goes in each provider's own shape.
  const pic = { mime: 'image/jpeg', data: 'QUJD' }, withPic = [{ role: 'user', content: 'x\n\nQUESTION\nWho is this?', image: pic }];
  for (const p of ['gemini', 'ollama', 'anthropic', 'openai']) {
    const { r, sent } = await ask(p, { messages: withPic }), m = (sent.body.contents || sent.body.messages || sent.body.input).pop();
    assert(/colour bars/.test(r.text), p + ': the picture arrived');
    if (p === 'gemini') assert.deepStrictEqual(m.parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
    if (p === 'ollama') assert.deepStrictEqual(m.images, ['QUJD']);
    if (p === 'anthropic') assert.deepStrictEqual(m.content[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
    if (p === 'openai') assert.deepStrictEqual(m.content[1], { type: 'input_image', image_url: 'data:image/jpeg;base64,QUJD' });
  }
  console.log('pictures: sent in each provider\'s own shape');
  // Errors come back as plain sentences.
  await assert.rejects(ask('gemini', { key: 'bad-key' }), /The Gemini key was not accepted/);
  await assert.rejects(P.chat({ provider: 'gemini', model: 'm', system: '', messages: [], schema: {} }), /Add your Gemini key/);
  await assert.rejects(P.chat({ provider: 'ollama', model: 'm', base: 'http://127.0.0.1:9', system: '', messages: [], schema: {} }), /Ollama is not running/);
  await assert.rejects(P.chat({ provider: 'ollama', model: '', system: '', messages: [], schema: {} }), /Choose a model/);
  console.log('bad key, missing key, Ollama not running, no model: each says what to do');
  // A model that refuses search together with JSON: asked again without search, and remembered.
  let n = 0;
  const fake = async (url, init) => {
    n++; const b = JSON.parse(init.body);
    if (b.tools) return new Response(JSON.stringify({ error: { message: 'Tool use with a response mime type is unsupported' } }), { status: 400 });
    return fetch(stub.url + '/v1beta/models/x:streamGenerateContent?alt=sse', init);
  };
  const o = { provider: 'gemini', model: 'gemini-old', key: 'k', system: 'S', schema: REPLY_SCHEMA, search: true, fetch: fake, messages: [{ role: 'user', content: 'QUESTION\nCatch me up' }] };
  let r = await P.chat(o); assert(r.text && r.searched === false && n === 2);
  r = await P.chat(o); assert(n === 3); console.log('search refused with JSON: retried without it, then not tried again');
  assert.deepStrictEqual(await P.listModels({ provider: 'ollama', base: stub.url }), ['llama-test:latest']);
  assert.deepStrictEqual(await P.listModels({ provider: 'gemini', key: 'k', base: stub.url }), ['gemini-3.8-flash', 'gemini-test-stub']);
  assert.strictEqual(P.displayName('gemini-3.8-flash'), 'Gemini 3.8 Flash'); assert.strictEqual(P.displayName('claude-opus-5-5'), 'Claude Opus 5.5'); assert.strictEqual(P.displayName('gpt-6.2-sol'), 'GPT-6.2 Sol');
  stub.server.close(); console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
