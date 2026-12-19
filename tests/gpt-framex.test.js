// GPT Beta regressions. Offline, no credentials or browser required.
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '../extension', name), 'utf8');
const captions = require('../extension/isa/captions.js');
const brain = require('../extension/isa/brain.js');

function bars() {
  // Exercise the production sampler with a synthetic 2.39:1 picture on a dim 16:9 frame.
  const js = source('fill.js');
  const code = js.slice(js.indexOf('var canvas = null;'), js.indexOf('function readable('));
  const context = { measured: null };
  vm.runInNewContext('var canvas; ' + code, context);
  function measure(top, bottom, dim, extra = 0) {
    const data = new Uint8ClampedArray(96 * 540 * 4);
    for (let row = top; row < 540 - bottom; row++) {
      data.fill(row < top + extra ? 13 : dim, row * 384, (row + 1) * 384);
    }
    context.measured = null;
    context.canvas = { getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) };
    context.sampleBars({ videoWidth: 1920, videoHeight: 1080, readyState: 4, paused: true, currentTime: 54 });
    return context.measured.ratio;
  }
  for (const r of [measure(68,68,80), measure(68,68,13), measure(68,68,80,25)]) {
    assert(Math.abs(r - 2.39) < 0.01);
    const zoom = Math.max(3008 / 2391, r / (16 / 9));
    assert.equal(Math.round(100 * zoom), 134);
  }
  assert.equal(measure(0,0,100), null);
  assert.equal(measure(0,0,0), null);
  assert.equal(measure(68,0,100), null);
  assert.equal(measure(0,68,100), null);
  assert.equal(measure(190,190,100), null);
}

async function capture() {
  let listener, ids, shots = 0;
  const chrome = {
    storage: { local: { get: async () => ({}) } },
    runtime: { onMessage: { addListener(fn) { listener = fn; } }, onConnect: { addListener() {} } },
    tabs: { query: async () => [{ id: ids.shift() }], captureVisibleTab: async () => { shots++; return 'picture'; } }
  };
  vm.runInNewContext(source('isa/worker.js'), { chrome, ISA: { providers: { PROVIDERS: {} } } });
  function request(sequence) {
    ids = sequence;
    return new Promise(resolve => listener({isa:'shot'}, {tab:{id:7,windowId:3,active:true}}, resolve));
  }
  assert.equal(await request([8]), null);
  assert.equal(shots, 0);
  assert.equal(await request([7,8]), null);
  assert.equal((await request([7,7])).url, 'picture');
}

async function ranges() {
  const original = {time:75,duration:180,description:'FUTURE_CUE',chapters:[{s:80,t:'FUTURE_CUE'}],
    lines:[1,15,74,75,76].map(s => ({s,t:s>75?'FUTURE_CUE':'cue '+s}))};
  const scoped = captions.scopeVideo(original,'minute');
  assert.deepEqual(scoped.lines.map(l=>l.s),[15,74,75]);
  assert.equal(captions.scopeVideo(original,'past').lines.length,4);
  assert.equal(captions.scopeVideo(original,'all'),original);
  assert.equal(original.lines.length,5);
  assert(!brain.describe(scoped).includes('FUTURE_CUE'));
  let calls=0;
  const result = await brain.ask({context:scoped, question:'Recap',history:[{q:'FUTURE_CUE',a:'FUTURE_CUE'}],
    call:async messages=>{
      assert(!JSON.stringify(messages).includes('FUTURE_CUE'));
      if (!calls) assert.equal(messages.length,1);
      calls++;
      return {text:JSON.stringify({answer:'Recap',actions:[],moments:[{seconds:calls===1?80:74,label:'Scene'}],follow_ups:[]})};
    }});
  assert(result.ok); assert.equal(calls,2); assert.equal(result.reply.moments[0].seconds,74);
}
(async()=>{bars();await capture();await ranges();console.log('GPT FrameX PASS');})();
