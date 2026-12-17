// Isa: every reply must pass this check before it is shown as final or acted on.
const assert = require('assert');
const { check, validate, parseReply, REPLY_SCHEMA, ACTIONS } = require('../extension/isa/schema.js');
const good = () => ({ answer: 'Paused.', moments: [{ seconds: 754, label: 'Limpets go home' }], actions: [{ type: 'pause', value: 0, text: '' }], follow_ups: ['Why?'] });
const ctx = { duration: 1450 };
const bad = (change, re) => { const r = good(); change(r); const v = check(JSON.stringify(r), ctx); assert.strictEqual(v.ok, false, 'should be rejected'); assert(re.test(v.error), v.error); };

assert.strictEqual(check(JSON.stringify(good()), ctx).ok, true); console.log('a correct reply passes');
assert.strictEqual(check('```json\n' + JSON.stringify(good()) + '\n```', ctx).ok, true); console.log('a ```json fence around it is forgiven');

let v = check(JSON.stringify(good()).slice(0, 40), ctx); assert(!v.ok && /not valid JSON/.test(v.error)); console.log('cut-off JSON:', v.error.slice(0, 60));
v = check('', ctx); assert(!v.ok && /empty/.test(v.error));
v = check('[1,2]', ctx); assert(!v.ok && /must be a JSON object, but it is array/.test(v.error));
v = check('Sure! Here you go: {"answer":"x"}', ctx); assert(!v.ok); console.log('text around the JSON is rejected');

bad(r => delete r.answer, /missing the required field "answer"/); console.log('missing required field names the field');
bad(r => delete r.follow_ups, /missing the required field "follow_ups"/);
bad(r => { r.answer = 5; }, /"answer" must be a string, but it is number/);
bad(r => { r.moments[0].seconds = '12:34'; }, /moments\[0\]"\.seconds must be a number, but it is string/); console.log('wrong type names the field and the type');
bad(r => { r.moments = {}; }, /"moments" must be an array, but it is object/);
bad(r => { r.extra = 1; }, /unknown field "extra"/);
bad(r => { r.moments[0].when = 1; }, /unknown field "when"/);
bad(r => { r.moments[0].seconds = 5940; }, /past the end of the video \(1450 seconds long\)/); console.log('a time past the end is rejected');
bad(r => { r.moments[0].seconds = -1; }, /before the start/);
bad(r => { r.moments[0].label = ' '; }, /label is empty/);
bad(r => { r.actions = [{ type: 'rewind_fast', value: 0, text: '' }]; }, /"rewind_fast", which is not an allowed action/); console.log('an action that is not on the list is rejected');
bad(r => { r.actions = [{ type: 'seek', value: 9999, text: '' }]; }, /seeks to 9999 seconds, which is past the end/);
bad(r => { r.actions = [{ type: 'set_speed', value: 9, text: '' }]; }, /must be between 0\.25 and 3/);
bad(r => { r.actions = [{ type: 'set_volume', value: 140, text: '' }]; }, /between 0 and 100/);
bad(r => { r.actions = [{ type: 'set_captions', value: 0, text: '' }]; }, /needs "text"/);
bad(r => { r.actions = [{ type: 'pause' }]; }, /missing the required field "value"/);
bad(r => { r.actions = [{ type: 'pause', value: '0', text: '' }]; }, /value must be a number/);
bad(r => { r.follow_ups = ['a', 'b', 'c', 'd']; }, /"follow_ups" has 4 items, at most 3/);
bad(r => { r.follow_ups = [1]; }, /follow_ups\[0\]" must be a string/);
bad(r => { r.answer = ''; r.actions = []; }, /"answer" is empty and there are no actions/);
bad(r => { r.moments = new Array(13).fill({ seconds: 1, label: 'x' }); }, /at most 12/);

// No known length (a live stream): times are only checked for being non-negative.
assert.strictEqual(validate(Object.assign(good(), { moments: [{ seconds: 99999, label: 'x' }] }), { duration: 0 }).ok, true);
// Several problems are all reported, so one retry can fix them together.
const many = validate({ answer: 1, moments: 'x', actions: [], follow_ups: [] }, ctx); assert(many.errors.length === 2);
assert.strictEqual(parseReply('{"a":1}').value.a, 1);
// The schema sent to the providers lists every action, requires every field and allows no extras.
assert.deepStrictEqual(REPLY_SCHEMA.properties.actions.items.properties.type.enum, Object.keys(ACTIONS));
const walk = (s) => { if (s.type === 'object') { assert.strictEqual(s.additionalProperties, false); assert.deepStrictEqual(s.required.slice().sort(), Object.keys(s.properties).sort()); Object.values(s.properties).forEach(walk); } if (s.items) walk(s.items); };
walk(REPLY_SCHEMA); console.log('schema: every field required, no extras, at every level');
console.log('PASS');
