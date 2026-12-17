// Isa: showing the answer while the JSON is still arriving, and splitting network streams.
const assert = require('assert');
const { partialAnswer, sseEvents, ndjsonLines } = require('../extension/isa/stream.js');
const full = JSON.stringify({ answer: 'She said "home".\nLine two \u2014 caf\u00e9 \ud83d\ude00 \\ end', moments: [] });
const want = JSON.parse(full).answer;
let last = '';
for (let i = 0; i <= full.length; i++) {
  const got = partialAnswer(full.slice(0, i));
  assert(want.indexOf(got) === 0, 'prefix at ' + i + ': ' + JSON.stringify(got));
  assert(got.length >= last.length, 'never shrinks'); last = got;
}
assert.strictEqual(last, want); console.log('answer text grows letter by letter and ends exact');
const esc = '{"answer":"a\\u00e9b \\ud83d\\ude00 c"}';
for (let i = 0; i <= esc.length; i++) assert('a\u00e9b \ud83d\ude00 c'.indexOf(partialAnswer(esc.slice(0, i))) === 0);
console.log('escapes cut in half are waited for');
assert.strictEqual(partialAnswer('{"moments":[],"answ'), '');
assert.strictEqual(partialAnswer('{"moments":[{"seconds":1,"label":"x"}], "answer" : "late'), 'late'); console.log('works when answer is not the first field');

const evs = []; const s = sseEvents(e => evs.push(e));
'event: a\ndata: {"x":1}\n\n: comment\ndata: one\ndata: two\n\r\ndata: tail'.split(/(?<=.{7})/s).forEach(c => s.push(c)); s.end();
assert.deepStrictEqual(evs, [{ event: 'a', data: '{"x":1}' }, { event: 'message', data: 'one\ntwo' }, { event: 'message', data: 'tail' }]); console.log('server-sent events split across chunks');
const objs = []; const n = ndjsonLines(o => objs.push(o)); n.push('{"a":1}\n{"b"'); n.push(':2}\nnot json\n{"c":3}'); n.end();
assert.deepStrictEqual(objs, [{ a: 1 }, { b: 2 }, { c: 3 }]); console.log('one-object-per-line stream');
console.log('PASS');
