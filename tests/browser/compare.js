// Browser test for Compare, History delete / clear and the Reply inspector's Clear, with the real extension in
// Chrome on the YouTube-style test page against the stand-in model server.
// Run: node tests/browser/compare.js   (set SHOTS=dir to keep screenshots)
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const { chromium } = require('playwright');
const { start } = require('../isa-stub.js');
const HERE = __dirname, EXT = path.join(HERE, '..', '..', 'extension');

// What YouTube's player offers that Isa uses, on top of the existing test page.
const PLAYER = `<script>
(function(){const v=document.querySelector('video'),p=document.getElementById('movie_player');
 window.__calls=[];window.__siteKeys=[];window.__siteClicks=0;
 const cap={on:null};
 Object.assign(p,{getCurrentTime:()=>v.currentTime,getDuration:()=>1450,getVideoData:()=>({video_id:window.__vid||'test',title:'Between the Tides',author:'Low Water Films'}),
  getPlayerState:()=>v.paused?2:1,getPlaybackRate:()=>v.playbackRate,setPlaybackRate:(r)=>{window.__calls.push('rate '+r);v.playbackRate=r},
  getVolume:()=>Math.round(v.volume*100),setVolume:(x)=>{window.__calls.push('vol '+x);v.volume=x/100},isMuted:()=>v.muted,mute:()=>{v.muted=true},unMute:()=>{v.muted=false},
  seekTo:(s)=>{window.__calls.push('seek '+s);window.__pos=s},playVideo:()=>{window.__calls.push('play');v.play()},pauseVideo:()=>{window.__calls.push('pause');v.pause()},
  getAvailableQualityLevels:()=>['hd720'],getPlaybackQuality:()=>'hd720',
  getPlayerResponse:()=>({videoDetails:{title:'Between the Tides',author:'Low Water Films',shortDescription:'A film about tide pools.'},
   captions:{playerCaptionsTracklistRenderer:{captionTracks:[{baseUrl:'/api/timedtext?v=test&lang=en',languageCode:'en',name:{simpleText:'English'}},{baseUrl:'/api/timedtext?v=test&lang=ja',languageCode:'ja',name:{simpleText:'Japanese'}}]}}}),
  getOption:()=>cap.on||{},setOption:(m,k,val)=>{window.__calls.push('captions '+(val.languageCode||'off'));cap.on=val.languageCode?val:null},loadModule(){} });
 p.getCurrentTime=()=>window.__pos!=null?window.__pos:758;
 // The site's own shortcuts and click-to-pause: the panel must keep its typing and clicks away from these.
 document.addEventListener('keydown',(e)=>window.__siteKeys.push(e.key));
 window.addEventListener('keydown',(e)=>window.__siteKeys.push('w:'+e.key),true);
 p.addEventListener('click',()=>{window.__siteClicks++});
})();
</script>`;
const CAPTIONS = JSON.stringify({ events: [
  { tStartMs: 48000, dDurationMs: 4000, segs: [{ utf8: 'Tide pools form where rock traps the falling tide.' }] },
  { tStartMs: 375000, dDurationMs: 4000, segs: [{ utf8: 'Limpets graze at high tide.' }] },
  { tStartMs: 752000, dDurationMs: 4000, segs: [{ utf8: 'A limpet always comes home.' }] },
  { tStartMs: 900000, dDurationMs: 4000, segs: [{ utf8: 'The anemone is waiting.' }] }] });

(async () => {
  const stub = await start(0);
  const html = fs.readFileSync(path.join(HERE, 'youtube.html'), 'utf8').replace('</body>', PLAYER + '</body>');
  const clip = fs.readFileSync(path.join(HERE, 'clip.mp4'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isa-test-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required', '--proxy-bypass-list=<-loopback>', '--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  let failed = false;
  const step = (name) => console.log('ok  ' + name);
  const S = (sel) => `document.getElementById('isa-ask-host').shadowRoot.querySelector(${JSON.stringify(sel)})`;
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  try {
    await ctx.route('https://www.youtube.com/**', (route) => {
      const u = route.request().url();
      if (u.includes('/clip')) return route.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4' } });
      if (u.includes('/api/timedtext')) return route.fulfill({ status: 200, body: CAPTIONS, headers: { 'Content-Type': 'application/json' } });
      return route.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html' } });
    });
    let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    await sw.evaluate((x) => new Promise((r) => chrome.storage.local.set(x, r)), {
      isaSettings: { provider: 'gemini', keys: { gemini: 'k-test' }, bases: { gemini: stub.url }, models: { gemini: 'gemini-3.8-flash' }, inspector: true, search: false },
      isaCompare: { picks: [{ provider: 'gemini', model: 'gemini-3.8-flash' }, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }], frame: true } });
    const pg = await ctx.newPage();
    const errors = []; pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto('https://www.youtube.com/watch?v=test');
    await pg.waitForFunction("document.querySelector('video').readyState>=2");
    await pg.waitForSelector('.isa-ask-btn');
    await pg.locator('.isa-ask-btn').click();
    await pg.waitForFunction(S('.panel') + '.classList.contains("open")'); await pg.waitForTimeout(500);
    const narrow = await pg.evaluate(S('.panel') + '.getBoundingClientRect().toJSON()');

    // --- Compare: the panel widens to the left, smoothly, keeping its right edge
    await pg.evaluate(() => { window.__w = []; const p = document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel'); const t0 = performance.now();
      (function f() { const r = p.getBoundingClientRect(); window.__w.push([Math.round(performance.now() - t0), Math.round(r.left), Math.round(r.width), Math.round(r.right)]); if (performance.now() - t0 < 800) requestAnimationFrame(f); })(); });
    await pg.locator('#isa-ask-host button[aria-label="Compare models"]').click();
    await pg.waitForTimeout(900);
    const ws = await pg.evaluate('window.__w');
    const wide = await pg.evaluate(S('.panel') + '.getBoundingClientRect().toJSON()');
    const mids = ws.filter((x) => x[2] > narrow.width + 20 && x[2] < wide.width - 20);
    assert(wide.width > 700, 'wide: ' + wide.width);
    assert(Math.abs(wide.right - narrow.right) < 2, 'right edge kept');
    assert(mids.length >= 8, 'widening in steps: ' + mids.length);
    assert(ws.every((x) => Math.abs(x[3] - narrow.right) < 3), 'right edge still during the move');
    let jumps = 0; for (let i = 1; i < ws.length; i++) if (ws[i][2] - ws[i - 1][2] > 120) jumps++;
    assert.strictEqual(jumps, 0, 'no jump in width');
    step('Compare widens the panel to the left over ' + mids.length + ' frames (' + Math.round(narrow.width) + ' to ' + Math.round(wide.width) + ' px), right edge fixed');
    await pg.waitForFunction(S('#isa-cmp-a') + ' && ' + S('#isa-cmp-a') + '.value==="gemini|gemini-3.8-flash" && ' + S('#isa-cmp-b') + '.value==="gemini|gemini-3.5-flash-lite"');
    assert.strictEqual(await pg.evaluate(S('.orbwrap') + '.offsetHeight'), 0);
    assert.strictEqual(await pg.evaluate(S('#isa-q') + '.placeholder'), 'Ask both models');
    await shot(pg, 'cmp-1-empty.png');
    step('two model menus (A, B) remembered, orb folded away, the bar asks both models');

    // --- one question, two answers, streamed, with time, tokens, cost, JSON check
    const before = stub.log.length;
    await pg.locator('#isa-q').fill('Mute it.'); await pg.keyboard.press('Enter');
    await pg.waitForFunction(S('.cround') + ' && ' + S('.cround') + '.querySelectorAll(".ccost").length===2', null, { timeout: 15000 });
    const cols = await pg.evaluate(() => [...document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.ccol')].map((c) => ({ head: c.querySelector('.chead').innerText, body: c.querySelector('.cbody').innerText, stats: c.querySelector('.cstats').innerText, tag: (c.querySelector('.jtag') || {}).innerText })));
    assert(/Gemini 3.8 Flash/.test(cols[0].head) && /3.5 Flash Lite/.test(cols[1].head), JSON.stringify(cols));
    assert(/Muted/.test(cols[0].body) && /Muted/.test(cols[1].body), JSON.stringify(cols));
    assert(/Would do: mute/.test(cols[0].body), cols[0].body);
    assert(cols.every((c) => /s total/.test(c.stats) && /tokens/.test(c.stats) && /\$|free/.test(c.stats)), JSON.stringify(cols));
    assert.strictEqual(cols[0].tag, 'JSON \u2713 valid'); assert.strictEqual(cols[1].tag, 'JSON \u2713 valid after 1 retry');
    assert.strictEqual(stub.log.length - before, 3, '1 + 2 requests');
    assert.deepStrictEqual(await pg.evaluate('window.__calls.filter(c=>/mute|vol/.test(c))'), []);
    const req = stub.log.slice(before).map((x) => JSON.stringify(x));
    assert(req.every((x) => /inlineData|image/.test(x)), 'the frame went to both');
    const badges = await pg.evaluate(() => [...document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.cbadge')].map((b) => b.textContent));
    assert(badges.includes('Cheaper'), JSON.stringify(badges));
    await shot(pg, 'cmp-2-answers.png');
    step('one question: both answer side by side, with the frame, stats ' + JSON.stringify(cols.map((c) => c.stats)) + ', badges ' + JSON.stringify(badges) + ', JSON valid / valid after 1 retry, player untouched');
    await pg.locator('#isa-ask-host .ccol >> nth=1 >> .jtag').click();
    assert(/Reply 1: rejected/.test(await pg.locator('#isa-ask-host .ccol >> nth=1 >> .jbody').innerText()));
    step('the retry tag opens both replies and the error');

    // --- switch a model, stop half way, use in chat
    await pg.locator('#isa-cmp-b').selectOption('gemini|gemini-test-stub');
    const st = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaCompare', (o) => r(o.isaCompare))));
    assert.strictEqual(st.picks[1].model, 'gemini-test-stub');
    await pg.locator('#isa-ask-host .ccol >> nth=1 >> .cuse').click();
    await pg.waitForFunction(() => new Promise((r) => chrome.runtime ? r(true) : r(true)));
    const s2 = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaSettings', (o) => r(o.isaSettings))));
    assert.strictEqual(s2.models.gemini, 'gemini-3.5-flash-lite');
    await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaSettings', (o) => { o.isaSettings.models.gemini = 'gemini-3.8-flash'; chrome.storage.local.set(o, r); })));
    step('a model can be switched (remembered) and "Use in chat" makes it Isa\'s model');
    await pg.locator('#isa-q').fill('Catch me up'); await pg.keyboard.press('Enter');
    await pg.waitForFunction(S('.send') + '.getAttribute("aria-label")==="Stop"');
    await pg.keyboard.press('Escape');
    await pg.waitForFunction(S('.send') + '.getAttribute("aria-label")==="Send"');
    assert.strictEqual(await pg.locator('#isa-ask-host .cround').count(), 2);
    step('Escape while both are answering stops them');

    // --- Clear, then back to chat: the panel narrows the same way
    await pg.locator('#isa-ask-host .ctop .clearall').click();
    assert.strictEqual(await pg.locator('#isa-ask-host .cround').count(), 0);
    await pg.waitForFunction("document.getElementById('isa-ask-host').shadowRoot.activeElement && document.getElementById('isa-ask-host').shadowRoot.activeElement.id==='isa-q'");
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(700);
    const back = await pg.evaluate(S('.panel') + '.getBoundingClientRect().toJSON()');
    assert(Math.abs(back.width - narrow.width) < 2 && Math.abs(back.left - narrow.left) < 2, 'back to the chat size ' + JSON.stringify([back, narrow, await pg.evaluate(S('.view.on') + '.className')]));
    assert.strictEqual(await pg.evaluate(S('#isa-q') + '.placeholder'), 'Ask Isa');
    step('Clear empties Compare; Escape goes back to the chat at its own size');

    // --- History: delete one chat, clear all with a second tap
    for (const q of ['Catch me up', 'What did they just say?']) {
      await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
      await pg.locator('#isa-q').fill(q); await pg.keyboard.press('Enter');
      await pg.waitForFunction(S('.send') + '.getAttribute("aria-label")==="Send" && ' + S('.jtag'));
    }
    await pg.locator('#isa-ask-host button[aria-label="History"]').click();
    await pg.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.hrow').length === 2);
    await shot(pg, 'cmp-3-history.png');
    await pg.locator('#isa-ask-host .hrow >> nth=1').hover();
    await pg.locator('#isa-ask-host .hrow >> nth=1 >> .del').click();
    await pg.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.hrow').length === 1);
    let saved = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaChats', (o) => r(o.isaChats))));
    assert.strictEqual(saved.length, 1); assert.strictEqual(saved[0].turns[0].q, 'What did they just say?');
    step('a chat can be deleted from History');
    await pg.locator('#isa-ask-host .clearall').click();
    assert.strictEqual(await pg.locator('#isa-ask-host .clearall').innerText(), 'Clear all chats?');
    assert.strictEqual(await pg.locator('#isa-ask-host .hrow').count(), 1);
    await pg.locator('#isa-ask-host .clearall').click();
    await pg.waitForFunction(() => /No chats yet/.test(document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent));
    saved = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaChats', (o) => r(o.isaChats))));
    assert.strictEqual(saved.length, 0);
    step('Clear all asks once more, then empties History');

    // --- Reply inspector: Clear
    await pg.locator('#isa-ask-host .ib[aria-label="Reply inspector"]').click();
    await pg.waitForSelector('#isa-ask-host .try');
    await pg.locator('#isa-ask-host .tools .clearall').click();
    await pg.waitForFunction(() => /No replies yet/.test(document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent));
    step('the Reply inspector has Clear');

    // --- views fade in when switched
    await pg.locator('#isa-ask-host button[aria-label="Settings"]').click();
    const anim = await pg.evaluate(S('.view.on') + '.getAnimations().length');
    assert(anim >= 1, 'switching views animates');
    step('switching views fades the new one in');
    assert.deepStrictEqual(errors, []);
    step('no page errors');
  } catch (e) { failed = true; console.error(e); }
  await ctx.close(); stub.close && stub.close();
  console.log(failed ? 'FAIL' : 'PASS'); process.exit(failed ? 1 : 0);
})();
