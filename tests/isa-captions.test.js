// Isa: caption files -> lines, and quick commands.
const assert = require('assert');
const cap = require('../extension/isa/captions.js'), cmd = require('../extension/isa/commands.js');
let l = cap.parseAny(JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Hello ' }, { utf8: 'there' }] }, { tStartMs: 500, dDurationMs: 100 }, { tStartMs: 4000, dDurationMs: 1000, segs: [{ utf8: '\n' }] }, { tStartMs: 5000, dDurationMs: 1000, segs: [{ utf8: 'Hello there' }] }] }));
assert.deepStrictEqual(l, [{ s: 1, e: 6, t: 'Hello there' }]); console.log('YouTube json3, repeated rolling line kept once');
l = cap.parseAny('<?xml version="1.0"?><tt ttp:tickRate="10000000"><body><div><p begin="125000000t" end="150000000t" region="r">A limpet<br/>always <span style="s">comes</span> home &amp; rests.</p><p begin="00:01:02.500" end="00:01:04.000">Next</p></div></body></tt>');
assert.deepStrictEqual(l, [{ s: 12.5, e: 15, t: 'A limpet always comes home & rests.' }, { s: 62.5, e: 64, t: 'Next' }]); console.log('Netflix TTML with ticks and clock times');
l = cap.parseAny('WEBVTT\n\nNOTE x\n\n1\n00:00:01.000 --> 00:00:02.500 position:50%\n<c.white>Hi</c>\nthere\n\n01:02:03.000 --> 01:02:04.000\nLate');
assert.deepStrictEqual(l, [{ s: 1, e: 2.5, t: 'Hi there' }, { s: 3723, e: 3724, t: 'Late' }]); console.log('WebVTT');
assert.deepStrictEqual(cap.parseAny('garbage'), []); assert.deepStrictEqual(cap.parseAny(''), []);
assert.strictEqual(cap.stamp(758), '12:38'); assert.strictEqual(cap.stamp(3723), '1:02:03');
const long = []; for (let i = 0; i < 4000; i++) long.push({ s: i * 3, e: i * 3 + 2, t: 'line number ' + i + ' of the film with some words' });
const t = cap.transcript(long, 6000, 20000);
assert(t.cut && t.text.length < 26000 && /THE VIEWER IS HERE \(6000 seconds/.test(t.text));
const before = t.text.split('>>>')[0].length, after = t.text.split('<<<')[1].length; assert(before > after * 1.5); console.log('long transcript trimmed around the viewer, mostly what already played');

const a = (s) => { const r = cmd.parse(s); return r ? r.actions[0].type + ':' + r.actions[0].value + ':' + r.actions[0].text : null; };
assert.strictEqual(a('pause'), 'pause:0:'); assert.strictEqual(a('Play.'), 'play:0:'); assert.strictEqual(a('2x'), 'set_speed:2:'); assert.strictEqual(a('speed 1.5'), 'set_speed:1.5:');
assert.strictEqual(a('skip 5 min'), 'skip:300:'); assert.strictEqual(a('back 30'), 'skip:-30:'); assert.strictEqual(a('go to 12:30'), 'seek:750:'); assert.strictEqual(a('1:02:03'), 'seek:3723:');
assert.strictEqual(a('vol 50'), 'set_volume:50:'); assert.strictEqual(a('english subs'), 'set_captions:0:english'); assert.strictEqual(a('subs off'), 'captions_off:0:');
assert.strictEqual(a('fill'), 'fill_on:0:'); assert.strictEqual(a('zoom 150'), 'set_zoom:150:'); assert.strictEqual(a('mute'), 'mute:0:');
['what did he say', 'pause when he says hello', '2', 'skip the intro', 'who is this', '9x', 'vol 500', 'zoom 400', ''].forEach(s => assert.strictEqual(a(s), null, s));
// Every quick command produces actions the reply check would accept.
const { validate } = require('../extension/isa/schema.js');
['pause', '2x', 'skip 5 min', 'back 30', 'go to 12:30', 'vol 50', 'english subs', 'fill', 'zoom 150'].forEach(s => assert(validate({ answer: 'ok', moments: [], actions: cmd.parse(s).actions, follow_ups: [] }, { duration: 9000 }).ok, s));
console.log('quick commands: the short ones act at once, real questions go to the model');
console.log('PASS');
