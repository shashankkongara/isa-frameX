// Isa: validate every reply, retry once with the error message, never a third request.
const assert = require('assert');
const brain = require('../extension/isa/brain.js');
const good = JSON.stringify({ answer: 'You are 12 minutes in.', moments: [{ seconds: 48, label: 'Tide pools form' }], actions: [], follow_ups: [] });
const ctx = { site: 'YouTube', title: 'Between the Tides', duration: 1450, time: 758, paused: false, lines: [{ s: 40, e: 44, t: 'Tide pools form here.' }, { s: 752, e: 756, t: 'A limpet always comes home.' }, { s: 900, e: 903, t: 'Later line.' }] };
// A stand-in for the model: gives the listed replies in turn, streaming each in small pieces.
function model(replies) {
  const calls = [];
  return { calls, call: async (messages, onDelta) => { calls.push(JSON.parse(JSON.stringify(messages))); const r = replies[calls.length - 1]; for (let i = 0; i < r.length; i += 7) onDelta(r.slice(i, i + 7)); return { text: r, sources: [] }; } };
}
(async () => {
  // 1. A valid reply: one request, shown while it arrives.
  let m = model([good]), seen = [];
  let r = await brain.ask({ question: 'Catch me up', context: ctx, call: m.call }, (t, d) => seen.push([t, d.answer || d.error]));
  assert(r.ok && r.attempts.length === 1 && m.calls.length === 1);
  assert(seen.length > 3 && seen.every(x => x[0] === 'delta') && seen[seen.length - 1][1] === 'You are 12 minutes in.');
  const first = m.calls[0][0].content;
  assert(/Title: Between the Tides/.test(first) && /\[752\] A limpet always comes home\./.test(first) && /THE VIEWER IS HERE \(758 seconds, 12:38\)/.test(first) && /QUESTION\nCatch me up$/.test(first));
  assert(first.indexOf('THE VIEWER IS HERE') < first.indexOf('[900]') && first.indexOf('THE VIEWER IS HERE') > first.indexOf('[752]'));
  console.log('valid reply: 1 request, streamed, context carries title, transcript and the viewer\'s position');

  // 2. Each kind of broken reply is rejected, retried once with the error text, and the retry is used.
  const cases = { cut: /not valid JSON/, no_answer: /missing the required field "answer"/, seconds_text: /seconds must be a number, but it is string/, bad_action: /"rewind_fast", which is not an allowed action/, past_end: /past the end of the video/ };
  for (const mode of Object.keys(cases)) {
    m = model([good, good]); seen = [];
    r = await brain.ask({ question: 'Catch me up', context: ctx, breakMode: mode, call: m.call }, (t, d) => seen.push(t));
    assert(r.ok, mode); assert.strictEqual(m.calls.length, 2, mode);
    assert(r.attempts[0].ok === false && cases[mode].test(r.attempts[0].error), mode + ': ' + r.attempts[0].error);
    assert(r.attempts[1].ok === true);
    const retry = m.calls[1];
    assert.strictEqual(retry[retry.length - 2].role, 'assistant'); assert.strictEqual(retry[retry.length - 2].content, r.attempts[0].raw);
    assert(retry[retry.length - 1].role === 'user' && retry[retry.length - 1].content.indexOf(r.attempts[0].error) !== -1, 'the retry carries the exact error');
    assert(seen.indexOf('retry') > 0 && seen.indexOf('delta', seen.indexOf('retry')) !== -1, 'streams, withdraws, streams again');
    console.log(mode + ': rejected -> retried with "' + r.attempts[0].error.slice(0, 58) + '..." -> accepted');
  }

  // 3. A model that really gets it wrong the first time (no break switch).
  m = model(['Sure! ' + good, good]);
  r = await brain.ask({ question: 'x', context: ctx, call: m.call });
  assert(r.ok && m.calls.length === 2 && /not valid JSON/.test(r.attempts[0].error)); console.log('a genuinely bad first reply is retried too');

  // 4. Both attempts fail: exactly two requests, never a third, nothing to act on.
  m = model([good, good, good]);
  r = await brain.ask({ question: 'x', context: ctx, breakMode: 'both', call: m.call });
  assert(!r.ok && m.calls.length === 2 && r.attempts.length === 2 && !r.reply && /couldn't answer/.test(r.error)); console.log('both fail: 2 requests, no third, no reply handed over');

  // 5. Earlier turns are sent as history; no transcript is said plainly.
  m = model([good]);
  await brain.ask({ question: 'And then?', context: { site: 'Netflix', title: 'T', duration: 0, time: 5 }, history: [{ q: 'Catch me up', a: good }], call: m.call });
  assert.strictEqual(m.calls[0].length, 3); assert(/TRANSCRIPT: none/.test(m.calls[0][2].content) && /Length: unknown/.test(m.calls[0][2].content)); console.log('history and a missing transcript');
  console.log('PASS');
})().catch(e => { console.error(e); process.exit(1); });
