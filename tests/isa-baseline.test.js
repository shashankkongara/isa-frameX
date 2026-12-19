// The baseline task set and its scoring: run on two stand-in models through the real streaming, schema
// check and retry, then summed up as success, valid JSON, latency and cost.
const assert = require('assert');
const stub = require('./isa-stub.js');
const baseline = require('../extension/isa/baseline.js');
const brain = require('../extension/isa/brain.js');
(async () => {
  const s = await stub.start(0);
  try {
    assert.strictEqual(baseline.TASKS.length, 12);
    assert.strictEqual(new Set(baseline.TASKS.map((t) => t.id)).size, 12, 'task ids are unique');
    // Every task has a check that a right reply passes and an empty reply fails.
    const empty = { answer: '', moments: [], actions: [], follow_ups: [] };
    baseline.TASKS.forEach((t) => assert(t.check(empty), t.id + ' fails an empty reply'));
    console.log('12 tasks, each with a check that an empty reply fails');

    const models = [{ provider: 'gemini', model: 'gemini-3.8-flash', key: 'k-test', base: s.url }, { provider: 'gemini', model: 'gemini-3.5-flash-lite', key: 'k-test', base: s.url }];
    const seen = { start: 0, stream: 0, row: 0 };
    const out = await baseline.run({ models }, (type) => { seen[type] = (seen[type] || 0) + 1; });
    assert.strictEqual(out.rows.length, 24); assert(seen.start === 24 && seen.row === 24 && seen.stream > 200, 'progress and the streamed reply are reported: ' + JSON.stringify(seen));
    const [a, b] = out.summary;
    assert.deepStrictEqual([a.success, a.validFirst, a.validFinal, a.retries], [1, 1, 1, 0], 'model A: all right first time ' + JSON.stringify(a) + JSON.stringify(out.rows.filter((r) => !r.ok)));
    assert.strictEqual(b.success, 11 / 12); assert.strictEqual(b.validFirst, 11 / 12); assert.strictEqual(b.validFinal, 1); assert.strictEqual(b.retries, 1);
    const mute = out.rows.find((r) => r.model === 'gemini-3.5-flash-lite' && r.task === 'mute');
    assert(mute.ok && mute.retried && /not valid JSON|text around/i.test(mute.firstError) && mute.attempts[1].ok, 'the wrapped reply is retried with the error and then passes: ' + mute.firstError);
    assert(/Your reply was rejected/.test(s.log.filter((l) => /lite/.test(l.url)).map((l) => JSON.stringify(l.body)).join('')), 'the retry carried the error message');
    const es = out.rows.find((r) => r.model === 'gemini-3.5-flash-lite' && r.task === 'spanish');
    assert(!es.ok && es.validFinal && es.why === 'not answered in Spanish', 'valid JSON but the wrong answer counts as a failure, with the reason');
    console.log('two models: A 12/12; B 11/12 right, 1 retry fixed by the error message, 1 valid but wrong reply');

    // Tokens, cost and time.
    assert(out.rows.every((r) => r.usage && r.usage.input > 100 && r.usage.output > 10 && r.ms > 0 && r.firstMs >= 0 && r.firstMs <= r.ms));
    assert(mute.usage.input > out.rows.find((r) => r.model === 'gemini-3.5-flash-lite' && r.task === 'pause').usage.input * 1.5, 'a retry costs a second request');
    const want = (a.tokensIn * 0.75 + a.tokensOut * 3.75) / 1e6;
    assert(Math.abs(a.cost - want) < 1e-12 && Math.abs(b.cost - (b.tokensIn * 0.30 + b.tokensOut * 2.50) / 1e6) < 1e-12);
    assert(a.msMedian > 0 && a.firstMsMedian <= a.msMedian);
    console.log('tokens counted from the stream, cost = tokens x list price, latency to first text and to the end');

    const md = baseline.markdown(out.summary).split('\n');
    assert.strictEqual(md.length, 4); assert(/^\| Gemini 3\.8 Flash \| 100% \| 100% \| 100% \| \d+\.\d s \/ \d+\.\d s \| \$\d/.test(md[2]), md[2]);
    assert(/^\| Gemini 3\.5 Flash Lite \| 92% \| 92% \| 100% \|/.test(md[3]), md[3]);
    assert.strictEqual(baseline.csv(out.rows).split('\n').length, 25);
    console.log('table:\n' + md.join('\n'));

    // Ollama is free; an unknown model has no price; a model that is not there counts as failed, not crashed.
    assert.strictEqual(baseline.cost('ollama', 'llama3.2', { input: 1000, output: 1000 }), 0);
    assert.strictEqual(baseline.cost('gemini', 'gemini-unknown', { input: 1000, output: 1000 }), null);
    const o2 = await baseline.run({ models: [{ provider: 'ollama', model: 'llama-test', base: s.url }, { provider: 'gemini', model: 'gemini-3.8-flash', key: 'bad-key', base: s.url }], tasks: ['pause', 'seek'] });
    assert.strictEqual(o2.summary[0].success, 1); assert.strictEqual(o2.summary[0].cost, 0);
    assert(o2.rows.slice(2).every((r) => r.failed && /not accepted/.test(r.why)) && o2.summary[1].success === 0 && o2.summary[1].cost === null);
    console.log('Ollama costs $0; a rejected key is a failed row with its reason');

    // The break switch damages every first reply: valid JSON on the first try drops to 0%, and the retry fixes all.
    const o3 = await baseline.run({ models: [models[0]], tasks: ['pause', 'seek', 'speed'], breakMode: 'no_answer' });
    assert.deepStrictEqual([o3.summary[0].validFirst, o3.summary[0].validFinal, o3.summary[0].success, o3.summary[0].retries], [0, 1, 1, 3]);
    console.log('break switch: 0% valid first try, 100% after the retry');
  } finally { s.server.close(); }
  console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
