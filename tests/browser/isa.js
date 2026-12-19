// Browser test for Isa with the real extension loaded in Chrome, on the YouTube-style test page, against
// the stand-in model server. Needs Playwright for Node and clip.mp4 (see docs/DEVELOPMENT.md).
// Run: node tests/browser/isa.js   (set SHOTS=dir to keep screenshots)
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
  try {
    await ctx.route('https://www.youtube.com/**', (route) => {
      const u = route.request().url();
      if (u.includes('/clip')) return route.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4' } });
      if (u.includes('/api/timedtext')) return route.fulfill({ status: 200, body: CAPTIONS, headers: { 'Content-Type': 'application/json' } });
      return route.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html' } });
    });
    let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const setup = (s) => sw.evaluate((x) => new Promise((r) => chrome.storage.local.set({ isaSettings: x }, r)), s);
    await setup({ provider: 'gemini', keys: { gemini: 'k-test' }, bases: { gemini: stub.url }, models: { gemini: 'gemini-3.8-flash' }, inspector: true, search: true });
    const pg = await ctx.newPage();
    const errors = []; pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto('https://www.youtube.com/watch?v=test');
    await pg.waitForFunction("document.querySelector('video').readyState>=2");
    await pg.waitForSelector('.isa-framex-btn'); await pg.waitForSelector('.isa-ask-btn');

    // --- the button: same box as the FrameX and full screen buttons, in order Isa, FrameX, full screen
    const row = await pg.evaluate(() => [...document.querySelector('.ytp-right-controls').children].map((b) => ({ c: b.className, w: b.offsetWidth, h: b.offsetHeight, x: Math.round(b.getBoundingClientRect().left) })));
    const i = row.findIndex((b) => /isa-ask-btn/.test(b.c));
    assert(/isa-framex-btn/.test(row[i + 1].c) && /ytp-fullscreen-button/.test(row[i + 2].c) && !/isa-framex-btn/.test(row[i + 2].c), 'order: Isa, FrameX, full screen');
    assert(row[i].w === row[i + 1].w && row[i].h === row[i + 1].h && row[i].w === row[i + 2].w, 'same box size');
    assert(row[i + 1].x - row[i].x === row[i + 2].x - row[i + 1].x, 'even spacing');
    assert(!/ytp-fullscreen-button|isa-framex-btn/.test(row[i].c), 'never mistaken for the site\'s or FrameX\'s button');
    assert.strictEqual(await pg.evaluate("document.querySelectorAll('.isa-framex-btn').length"), 1);
    step('button sits before FrameX, same size, even spacing: ' + JSON.stringify(row.slice(i).map((b) => [b.x, b.w])));

    // --- panel starts closed; the button opens it inside the player
    const panel = pg.locator('#isa-ask-host .panel');
    assert.strictEqual(await pg.evaluate("!!document.getElementById('isa-ask-host')"), false, 'nothing on the page until it is opened');
    await pg.click('.isa-ask-btn'); await pg.waitForSelector('#isa-ask-host .panel.open'); await pg.waitForTimeout(600);
    const box = await panel.boundingBox(), pl = await pg.locator('#movie_player').boundingBox();
    assert(box.x >= pl.x && box.x + box.width <= pl.x + pl.width + 1 && box.y >= pl.y && box.y + box.height <= pl.y + pl.height - 40, 'panel inside the player, above the control bar');
    assert(await panel.evaluate((n) => n.classList.contains('empty')));
    assert.strictEqual(await pg.locator('#isa-ask-host .chip').count(), 3);
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-1-empty.png') });
    step('panel opens inside the player with the orb and three chips');

    // --- typing stays in the panel: the site sees no keys, and FrameX's + / - zoom does not fire
    const input = pg.locator('#isa-q');
    await input.click(); await pg.keyboard.type('k f + - 1 space'); await pg.keyboard.press('Space');
    assert.strictEqual(await input.inputValue(), 'k f + - 1 space ');
    assert.deepStrictEqual(await pg.evaluate('window.__siteKeys'), [], 'no key reached the site');
    assert.strictEqual(await pg.evaluate("document.querySelector('.isa-framex-btn').classList.contains('isa-on')"), false, '+ did not zoom');
    await input.fill('');
    const clicks0 = await pg.evaluate('window.__siteClicks');
    await pg.locator('#isa-ask-host .brand').click();
    assert.strictEqual(await pg.evaluate('window.__siteClicks'), clicks0);
    step('typing and clicks in the panel never reach the player');

    // --- a question: streamed, checked, shown with moments, sources collapsed, model name
    const answerText = () => pg.evaluate(() => [...document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.view.on .a .a')].pop().textContent);
    await input.fill('Catch me up'); await pg.keyboard.press('Enter');
    const partial = [];
    for (let k = 0; k < 60; k++) { const t = await answerText(); if (t) partial.push(t.length); if (await pg.locator('#isa-ask-host .foot').count()) break; await pg.waitForTimeout(15); }
    await pg.waitForSelector('#isa-ask-host .foot');
    assert(new Set(partial).size >= 3, 'the answer grew while it arrived: ' + [...new Set(partial)].join(','));
    assert.strictEqual(await answerText(), '[Test server] You are 12 minutes in. Tide pools form where rock traps the tide.');
    assert.deepStrictEqual(await pg.locator('#isa-ask-host .moment').allTextContents(), ['Tide pools form0:48', 'Limpets return home6:15']);
    assert.strictEqual(await pg.locator('#isa-ask-host .foot').textContent(), 'Sources \u25b8Gemini 3.8 Flash');
    assert.strictEqual(await pg.locator('#isa-ask-host .sources').isVisible(), false);
    const sent = stub.log[stub.log.length - 1].body, said = sent.contents[sent.contents.length - 1].parts[0].text;
    assert(/Site: YouTube/.test(said) && /Title: Between the Tides/.test(said) && /Channel: Low Water Films/.test(said) && /Length: 1450 seconds/.test(said), said.slice(0, 300));
    assert(/\[752\] A limpet always comes home\./.test(said) && /THE VIEWER IS HERE \(758 seconds/.test(said) && /Caption languages offered: English, Japanese/.test(said));
    assert.deepStrictEqual(sent.generationConfig.responseJsonSchema.required, ['answer', 'moments', 'actions', 'follow_ups']);
    assert.strictEqual(stub.log.length, 1);
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-2-answer.png') });
    step('question: streamed in ' + new Set(partial).size + ' visible steps, 1 request, title + captions + position sent, schema sent');

    // --- a time chip seeks; a follow-up chip is offered
    await pg.locator('#isa-ask-host .moment').nth(1).click(); await pg.waitForTimeout(200);
    assert((await pg.evaluate('window.__calls')).includes('seek 375'));
    assert.deepStrictEqual(await pg.locator('#isa-ask-host .chip').allTextContents(), ['What did she just say?']);
    step('clicking a moment seeks the player');

    // --- actions from a checked reply are carried out
    await input.fill('Pause the video when she stops'); await pg.keyboard.press('Enter');
    await pg.waitForFunction("window.__calls.includes('pause')"); await pg.waitForSelector('#isa-ask-host .foot >> nth=1');
    step('a reply\'s action (pause) is carried out');

    // --- quick commands act at once, with no request to the model
    const n0 = stub.log.length;
    const said2 = (t) => pg.waitForFunction((x) => document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent.includes(x), t);
    for (const [q, want, say] of [['2x', 'rate 2', 'Speed 2x.'], ['go to 6:16', 'seek 376', 'Jumped to 6:16.'], ['english subs', 'captions en', 'Subtitles: english.'], ['vol 50', 'vol 50', 'Volume 50%.']]) {
      await input.fill(q); await pg.keyboard.press('Enter'); await pg.waitForFunction((w) => window.__calls.includes(w), want); await said2(say);
    }
    await input.fill('fill'); await pg.keyboard.press('Enter');
    await pg.waitForFunction("document.querySelector('.isa-framex-btn').classList.contains('isa-on')"); await said2('Filling the screen.');
    await input.fill('fill off'); await pg.keyboard.press('Enter');
    await pg.waitForFunction("!document.querySelector('.isa-framex-btn').classList.contains('isa-on')"); await said2('Back to the original size.');
    assert.strictEqual(stub.log.length, n0, 'no model request for quick commands');
    step('quick commands (2x, go to 6:16, english subs, vol 50, fill, fill off): done with 0 requests');

    // --- point 4: break the next reply -> rejected, retried once with the error, second reply used
    const inspect = async (mode) => {
      await pg.locator('#isa-ask-host button[aria-label="Reply inspector"]').click();
      await pg.locator('#isa-break').selectOption(mode);
      await pg.locator('#isa-ask-host button[aria-label="Reply inspector"]').click();
    };
    for (const [mode, re] of [['cut', /not valid JSON/], ['no_answer', /missing the required field "answer"/], ['seconds_text', /seconds must be a number, but it is string/], ['bad_action', /"rewind_fast", which is not an allowed action/], ['past_end', /past the end of the video/]]) {
      const before = stub.log.length, calls = (await pg.evaluate('window.__calls')).length;
      await inspect(mode);
      await input.fill(mode === 'bad_action' ? 'Pause the video when she stops' : 'Catch me up'); await pg.keyboard.press('Enter');
      const feet = await pg.locator('#isa-ask-host .foot').count();
      await pg.waitForFunction((n) => document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.foot').length > n, feet);
      assert.strictEqual(stub.log.length - before, 2, mode + ': exactly two requests');
      const retry = stub.log[stub.log.length - 1].body.contents, lastMsg = retry[retry.length - 1].parts[0].text;
      assert(/Your reply was rejected/.test(lastMsg) && re.test(lastMsg), mode + ': the retry carries the error: ' + lastMsg.slice(0, 160));
      assert.strictEqual(retry[retry.length - 2].role, 'model');
      const txt = await answerText(); assert(/^\[Test server\]/.test(txt) && !/\[Test server\].*\[Test server\]/.test(txt), mode + ': one answer, shown once');
      if (mode === 'bad_action') assert.strictEqual((await pg.evaluate('window.__calls')).slice(calls).filter((c) => c === 'pause').length, 1, 'the player acted once, on the accepted reply only');
      console.log('    ' + mode + ' -> "' + lastMsg.slice(lastMsg.indexOf('problem: ') + 9, lastMsg.indexOf('problem: ') + 79) + '..."');
    }
    step('each broken reply: rejected, 1 retry with the error text, the retry\'s answer shown once');

    // --- the inspector shows both attempts
    await pg.locator('#isa-ask-host button[aria-label="Reply inspector"]').click();
    const pills = await pg.locator('#isa-ask-host .try').first().locator('xpath=..').locator('.pill').allTextContents();
    assert.deepStrictEqual(pills.slice(0, 2), ['rejected', 'valid']);
    assert(/Sent back to the model:/.test(await pg.locator('#isa-ask-host .try').first().textContent()));
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-3-inspector.png') });
    await pg.locator('#isa-ask-host button[aria-label="Reply inspector"]').click();
    step('Reply inspector lists attempt 1 rejected, what was sent back, attempt 2 valid');
    // The structured reply in the chat itself: a tag under the answer, one click opens the JSON.
    const tags = await pg.locator('#isa-ask-host .jtag').allTextContents();
    assert(tags.includes('JSON \u2713 valid') && tags[tags.length - 1] === 'JSON \u2713 valid after 1 retry', JSON.stringify(tags));
    await pg.locator('#isa-ask-host .jtag').last().click();
    const jb = await pg.locator('#isa-ask-host .jbody').last().textContent();
    assert(/Request 1: reply rejected \(broken on purpose\)/.test(jb) && /Request 2: reply valid/.test(jb) && /Sent to the model/.test(jb) && /"answer": "/.test(jb), jb.slice(0, 200));
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-json-tag.png') });
    step('chat: each answer has a JSON tag (valid / valid after 1 retry) that opens the JSON');

    // --- both attempts fail: two requests, an apology, nothing done
    let before = stub.log.length, calls = (await pg.evaluate('window.__calls')).length;
    await inspect('both'); await input.fill('Pause the video when she stops'); await pg.keyboard.press('Enter');
    await pg.waitForFunction(() => /couldn't answer/.test([...document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.view.on .a .a')].pop().textContent));
    await pg.waitForTimeout(400);
    assert.strictEqual(stub.log.length - before, 2, 'two requests, no third');
    assert.strictEqual((await pg.evaluate('window.__calls')).length, calls, 'the player was not touched');
    assert.strictEqual(await pg.locator('#isa-ask-host .jtag').last().textContent(), 'JSON \u2717 rejected twice');
    step('both attempts fail: 2 requests, "I couldn\'t answer that. Try again.", tagged rejected twice, player untouched');

    // --- a model that gets it wrong by itself (no switch)
    before = stub.log.length;
    await input.fill('Please get it wrong first'); await pg.keyboard.press('Enter');
    const feet2 = await pg.locator('#isa-ask-host .foot').count();
    await pg.waitForFunction((n) => document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.foot').length > n, feet2);
    assert.strictEqual(stub.log.length - before, 2); step('a reply that is wrong on its own is retried the same way');

    // --- settings: the key is never shown; history keeps the chat
    await pg.locator('#isa-ask-host button[aria-label="Settings"]').click();
    assert.strictEqual(await pg.locator('#isa-key').inputValue(), '');
    assert.strictEqual(await pg.locator('#isa-key').getAttribute('placeholder'), '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022test');
    assert(!(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.innerHTML")).includes('k-test'), 'the key is nowhere in the page');
    await pg.waitForFunction("[...document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('#isa-model option')].some(o=>o.value==='gemini-test-stub')");
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-4-settings.png') });
    await pg.locator('#isa-ask-host button[aria-label="History"]').click(); await pg.waitForSelector('#isa-ask-host .chat');
    assert.deepStrictEqual(await pg.locator('#isa-ask-host .chat').first().allInnerTexts(), ['Between the Tides\nCatch me up']);
    await pg.locator('#isa-hsearch').fill('zzzz'); await pg.waitForFunction("document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.chat').length===0");
    if (process.env.SHOTS) { await pg.locator('#isa-hsearch').fill(''); await pg.waitForSelector('#isa-ask-host .chat'); await pg.screenshot({ path: path.join(process.env.SHOTS, 'isa-5-history.png') }); }
    step('settings show only the last four characters of the key; history lists and searches the chat');

    // --- no key: says so and opens settings, no request
    await setup({ provider: 'gemini', keys: {}, bases: { gemini: stub.url }, inspector: true });
    await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
    before = stub.log.length; await input.fill('Catch me up'); await pg.keyboard.press('Enter');
    await pg.waitForSelector('#isa-key'); assert.strictEqual(stub.log.length, before); step('without a key: opens Settings, sends nothing');
    await setup({ provider: 'gemini', keys: { gemini: 'bad-key' }, bases: { gemini: stub.url } });
    await pg.locator('#isa-ask-host button[aria-label="Settings"]').click(); await input.fill('Catch me up'); await pg.keyboard.press('Enter');
    await pg.waitForFunction(() => /key was not accepted/.test(document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent)); step('a wrong key says "The Gemini key was not accepted."');

    // --- Ollama through the same path
    await setup({ provider: 'ollama', keys: {}, bases: { ollama: stub.url }, models: { ollama: 'llama-test:latest' }, inspector: true });
    await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
    await input.fill('Catch me up'); await pg.keyboard.press('Enter'); await pg.waitForSelector('#isa-ask-host .foot');
    assert.strictEqual(stub.log[stub.log.length - 1].url, '/api/chat'); assert.strictEqual(await pg.locator('#isa-ask-host .foot').textContent(), 'llama-test:latest');
    step('Ollama: same streaming and check, no key');


    // --- seeing the picture
    await setup({ provider: 'gemini', keys: { gemini: 'k-test' }, bases: { gemini: stub.url }, models: { gemini: 'gemini-3.8-flash' }, inspector: true });
    await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
    const lastReq = () => stub.log[stub.log.length - 1].body.contents;
    const picOf = (c) => { const m = c.filter((x) => x.parts.some((p) => p.inlineData)); return m.length ? m[m.length - 1].parts.find((p) => p.inlineData).inlineData : null; };
    const waitAnswer = (t) => pg.waitForFunction((x) => { const r = document.getElementById('isa-ask-host').shadowRoot; return r.querySelector('.view.on').textContent.includes(x) && r.querySelector('button[aria-label="Send"]'); }, t);
    before = stub.log.length;
    await input.fill('Who is this?'); await pg.keyboard.press('Enter'); await waitAnswer('I can see colour bars.');
    assert.strictEqual(stub.log.length - before, 1, 'a plainly visual question sends the frame with the first request');
    let pic = picOf(lastReq()); assert(pic && pic.mimeType === 'image/jpeg' && pic.data.length > 3000, 'a real JPEG went along');
    const dims = await pg.evaluate((d) => new Promise((r) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const p = x.getImageData(40, i.height >> 1, 1, 1).data; r([i.width, i.height, p[0], p[1], p[2]]); }; i.src = 'data:image/jpeg;base64,' + d; }), pic.data);
    assert(dims[0] === 1024 && dims[1] === 576 && dims[2] > 200 && dims[3] < 60, 'the picture is the video frame (red bar on the left), 1024 wide: ' + dims);
    step('"Who is this?": the frame (' + dims[0] + 'x' + dims[1] + ', ' + Math.round(pic.data.length * 0.75 / 1024) + ' KB) goes with the question, 1 request');
    before = stub.log.length;
    await input.fill('And the first one?'); await pg.keyboard.press('Enter'); await waitAnswer('Still the colour bars.');
    assert.strictEqual(lastReq().filter((x) => x.parts.some((p) => p.inlineData)).length, 1); step('a follow-up still has that picture, sent once');
    await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
    before = stub.log.length;
    await input.fill('Anything odd here?'); await pg.keyboard.press('Enter'); await waitAnswer('I can see colour bars.');
    assert.strictEqual(stub.log.length - before, 2); assert(!picOf(stub.log[stub.log.length - 2].body.contents) && picOf(lastReq()));
    // (The raw JSON behind the closed JSON tag may name it; what the chat shows must not.)
    assert(!(await pg.evaluate(() => { const v = document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').cloneNode(true); v.querySelectorAll('.jbody').forEach((x) => x.remove()); return v.textContent; })).includes('look'));
    step('the model asks to look by itself: frame fetched, asked again, answer shown');
    assert(!JSON.stringify(await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaChats', r)))).includes('/9j/'), 'no picture is written to History');
    step('pictures stay out of History');

    // --- status that fits the request; closing glides; a click on the video puts Isa away
    await pg.locator('#isa-ask-host button[aria-label="New chat"]').click();
    const statusSeen = async (q) => { await input.fill(q); await pg.keyboard.press('Enter'); const s = await pg.evaluate(() => new Promise((r) => { const t0 = Date.now(), look = () => { const e = document.getElementById('isa-ask-host').shadowRoot.querySelector('.status'); if (e && e.textContent && e.textContent !== 'Thinking') return r(e.textContent); if (Date.now() - t0 > 1500) return r(e ? e.textContent : ''); requestAnimationFrame(look); }; look(); })); await waitAnswer('[Test server]'); await pg.waitForTimeout(50); return s; };
    before = stub.log.length; await pg.evaluate('window.__calls.length = 0');
    await input.fill('resume video'); await pg.keyboard.press('Enter'); await pg.waitForFunction("window.__calls.includes('play')"); await said2('Playing.');
    assert.strictEqual(stub.log.length, before, '"resume video" is done at once, nothing is read or sent');
    assert.strictEqual(await statusSeen('Pause the video when she stops'), 'On it');
    assert.strictEqual(await statusSeen('What did she just say?'), 'Reading the captions');
    assert.strictEqual(await statusSeen('Catch me up'), 'Going through the video');
    step('"resume video" acts at once; statuses: On it / Reading the captions / Going through the video');
    const fade = await pg.evaluate(() => new Promise((r) => { const p = document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel'), out = [], t0 = performance.now(); document.querySelector('.isa-ask-btn').click();
      const tick = () => { const cs = getComputedStyle(p); out.push([Math.round(performance.now() - t0), +(+cs.opacity).toFixed(2), cs.visibility]); if (performance.now() - t0 < 700) requestAnimationFrame(tick); else r(out); }; requestAnimationFrame(tick); }));
    const mid = fade.filter((f) => f[1] > 0.05 && f[1] < 0.95);
    assert(mid.length >= 6 && mid.every((f) => f[2] === 'visible'), 'closing fades over several frames while still visible: ' + JSON.stringify(fade.slice(0, 8)));
    assert(fade[fade.length - 1][1] === 0 && fade[fade.length - 1][2] === 'hidden');
    const ops = fade.map((f) => f[1]); assert(ops.every((o, i) => i === 0 || o <= ops[i - 1] + 0.001), 'it only fades out, no flicker');
    step('closing glides out over ' + mid.length + ' frames, then hides');
    await pg.click('.isa-ask-btn'); await pg.waitForSelector('#isa-ask-host .panel.open'); await pg.waitForTimeout(500);
    let clicksBefore = await pg.evaluate('window.__siteClicks');
    await pg.click('.ytp-settings-button'); await pg.waitForTimeout(150);
    assert(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('open')"), 'the player\'s own buttons keep the panel open');
    assert.strictEqual(await pg.evaluate('window.__siteClicks'), clicksBefore + 1, 'and still work');
    clicksBefore = await pg.evaluate('window.__siteClicks');
    await pg.mouse.click(300, 330); await pg.waitForTimeout(600);
    assert.strictEqual(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('open')"), false, 'a click on the video closes the panel');
    assert.strictEqual(await pg.evaluate('window.__siteClicks'), clicksBefore, 'and that click does not reach the player');
    await pg.mouse.click(300, 330); await pg.waitForTimeout(100);
    assert.strictEqual(await pg.evaluate('window.__siteClicks'), clicksBefore + 1, 'the next click is the player\'s again');
    step('a click on the video closes Isa without pausing; player buttons are unaffected');
    // The orb can be turned by hand: a drag is not a click, and the picture it draws changes with the drag.
    await pg.click('.isa-ask-btn'); await pg.waitForSelector('#isa-ask-host .panel.open'); await pg.waitForTimeout(600);
    const ob = await pg.locator('#isa-ask-host .orb').boundingBox();
    const snap = () => pg.evaluate(() => { const c = document.getElementById('isa-ask-host').shadowRoot.querySelector('.orbgl'); return [c.width, c.clientWidth]; });
    const sz = await snap(); assert(sz[0] === Math.round(sz[1] * Math.min(2, await pg.evaluate('devicePixelRatio'))), 'the orb is drawn at the size it is shown: ' + sz);
    await pg.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await pg.mouse.down(); await pg.mouse.move(ob.x + ob.width / 2 + 60, ob.y + ob.height / 2 + 10, { steps: 8 });
    assert(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.querySelector('.orb').classList.contains('held')")); await pg.mouse.up();
    assert(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('open')"));
    step('the orb can be dragged to turn it (drawn at ' + sz[0] + ' px for ' + sz[1] + ' px on screen)');

    // --- Option-click a word in the subtitles: Isa explains it in its line, the video pauses
    await setup({ provider: 'gemini', keys: { gemini: 'k-test' }, bases: { gemini: stub.url }, models: { gemini: 'gemini-3.8-flash' }, inspector: true });
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
    await pg.evaluate(() => { const c = document.createElement('div'); c.className = 'caption-window'; c.style.cssText = 'position:absolute;left:120px;bottom:90px;font:24px sans-serif;color:#fff;background:#000;z-index:5';
      const s = document.createElement('span'); s.className = 'ytp-caption-segment'; s.textContent = 'A limpet always comes home.'; c.appendChild(s); document.getElementById('movie_player').appendChild(c); window.__calls.length = 0; });
    const wordBox = await pg.evaluate(() => { const n = document.querySelector('.ytp-caption-segment').firstChild, r = document.createRange(); r.setStart(n, 2); r.setEnd(n, 8); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await pg.mouse.click(wordBox.x, wordBox.y); await pg.waitForTimeout(200);
    assert.strictEqual(await pg.evaluate("document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('open')"), false, 'a plain click on a subtitle does nothing');
    await pg.keyboard.down('Alt'); await pg.mouse.click(wordBox.x, wordBox.y); await pg.keyboard.up('Alt');
    await pg.waitForSelector('#isa-ask-host .panel.open');
    await pg.waitForFunction(() => { const q = document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.q'); return q.length && q[q.length - 1].textContent === 'What does "limpet" mean in "A limpet always comes home."?'; });
    await pg.waitForFunction("window.__calls.includes('pause')");
    await waitAnswer('[Test server]');
    step('Option-click on a subtitle word: paused, panel opened, the word asked about in its line');

    // --- a video the page may not read (as on Netflix): the picture comes from the tab instead, cut to the video
    await ctx.route('https://media.example.test/**', (route) => route.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4' } }));
    const pg2 = await ctx.newPage();
    await ctx.route('https://www.youtube.com/watch?v=locked', (route) => route.fulfill({ status: 200, body: html.replace(/src="[^"]*clip[^"]*"/, 'src="https://media.example.test/clip.mp4"'), headers: { 'Content-Type': 'text/html' } }));
    await pg2.goto('https://www.youtube.com/watch?v=locked'); await pg2.bringToFront();
    await pg2.waitForFunction("document.querySelector('video').readyState>=2"); await pg2.waitForSelector('.isa-ask-btn');
    await pg2.click('.isa-ask-btn'); await pg2.waitForSelector('#isa-ask-host .panel.open');
    before = stub.log.length;
    await pg2.locator('#isa-q').fill('Who is this?'); await pg2.keyboard.press('Enter');
    await pg2.waitForFunction(() => /colour bars|can't be read/.test(document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent));
    pic = picOf(lastReq());
    assert(pic, 'the tab picture was used');
    const d2 = await pg2.evaluate((d) => new Promise((r) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const p = x.getImageData(40, i.height >> 1, 1, 1).data, q = x.getImageData(i.width - 60, i.height >> 1, 1, 1).data; r([i.width, i.height, p[0], p[1], p[2], q[0], q[1], q[2]]); }; i.src = 'data:image/jpeg;base64,' + d; }), pic.data);
    assert(d2[2] > 200 && d2[3] < 60, 'left edge is the red bar: ' + d2); assert(d2[5] < 40 && d2[6] > 215 && d2[7] > 215, 'right edge is the cyan bar, so Isa was hidden for the picture: ' + d2);
    assert.strictEqual(await pg2.evaluate("document.getElementById('isa-ask-host').style.opacity"), '');
    step('unreadable video: picture taken from the tab (' + d2[0] + 'x' + d2[1] + '), Isa hidden while it was taken');
    await pg2.close(); await pg.bringToFront();

    // --- voice: a spoken question is typed out as it is heard, sent after a pause, and answered aloud
    const pg3 = await ctx.newPage();
    const cdp = await ctx.newCDPSession(pg3), worlds = [];
    cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context)); await cdp.send('Runtime.enable');
    await pg3.goto('https://www.youtube.com/watch?v=voice'); await pg3.bringToFront();
    await pg3.waitForFunction("document.querySelector('video').readyState>=2"); await pg3.waitForSelector('.isa-ask-btn');
    const world = worlds.filter((w) => w.auxData && w.auxData.type === 'isolated' && /ISA FrameX/.test(w.name)).pop();
    assert(world, 'found the extension\'s own script world');
    const inExt = (expression) => cdp.send('Runtime.evaluate', { expression, contextId: world.id, returnByValue: true, awaitPromise: true }).then((r) => { if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; });
    // A stand-in for the browser's speech recognition and audio output, inside the extension's world.
    await inExt(`(() => {
      globalThis.__rec = null; globalThis.__played = [];
      const Fake = function () { globalThis.__rec = this; this.start = () => { this.started = true; }; this.abort = () => { this.aborted = true; }; };
      ['SpeechRecognition', 'webkitSpeechRecognition'].forEach((n) => Object.defineProperty(globalThis, n, { value: Fake, configurable: true, writable: true }));
      globalThis.__hear = (text, final) => globalThis.__rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: !!final })] });
      const real = ISA.speech.player;
      ISA.speech.player = (lvl) => { const p = real(lvl), push = p.push, rec = { bytes: 0, rate: 0, ok: true, pieces: 0 }; globalThis.__played.push(rec);
        p.push = function (d, rate) { rec.bytes += d.length; rec.rate = rate; rec.pieces++; return push.call(p, d, rate); }; return p; };
    })()`);
    await setup({ provider: 'gemini', keys: { gemini: 'k-test' }, bases: { gemini: stub.url }, models: { gemini: 'gemini-3.8-flash' } });
    await pg3.evaluate("document.querySelector('video').muted=false; document.querySelector('video').volume=0.8");
    await pg3.click('.isa-ask-btn'); await pg3.waitForSelector('#isa-ask-host .panel.open');
    const mic = pg3.locator('#isa-ask-host button[aria-label="Speak"]'), orb3 = pg3.locator('#isa-ask-host .orb');
    const root3 = (f) => pg3.evaluate(f);
    const qs = () => pg3.locator('#isa-ask-host .q').allTextContents();
    const feet = (n) => pg3.waitForFunction((n) => document.getElementById('isa-ask-host').shadowRoot.querySelectorAll('.foot').length === n && document.getElementById('isa-ask-host').shadowRoot.querySelector('button[aria-label="Send"]'), n, { timeout: 12000 });
    assert.strictEqual(await pg3.locator('#isa-ask-host .hint').textContent(), 'Tap the orb to talk');

    // Dictation (the mic in the bar): words are typed and sent once, and the answer is not read out.
    await mic.click();
    assert.strictEqual(await mic.getAttribute('aria-pressed'), 'true'); assert.strictEqual(await pg3.locator('#isa-q').getAttribute('placeholder'), 'Listening');
    assert(await pg3.evaluate("document.querySelector('video').volume") < 0.2, 'the video goes quiet while Isa listens');
    await inExt("__hear('hey how')"); assert.strictEqual(await pg3.locator('#isa-q').inputValue(), 'hey how');
    await inExt("__hear('Hey how are you', true)");
    // Pressing Send while the mic is still on (what produced two messages before) sends it once.
    await pg3.waitForTimeout(1300);
    await pg3.locator('#isa-ask-host .send').click();
    await feet(1); await pg3.waitForTimeout(3500);
    assert.deepStrictEqual(await qs(), ['What did Dr. Okonkwo-Reyes just say?'], 'one message, in the model\'s better wording');
    assert.strictEqual((await inExt('__played')).length, 0, 'dictation is never read out');
    assert.strictEqual(await root3(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('voice')), false);
    // One request did both: it carried the recording, and its reply said what was heard.
    const heardReq = stub.log.filter((l) => /streamGenerateContent/.test(l.url) && JSON.stringify(l.body).includes('audio/wav')).pop();
    const partsSent = heardReq.body.contents[heardReq.body.contents.length - 1].parts;
    assert(partsSent[0].inlineData.data.length > 8000 && /spoken in the attached recording/.test(partsSent[partsSent.length - 1].text) && /rough guess at the words: "Hey how are you"/.test(partsSent[partsSent.length - 1].text));
    assert.deepStrictEqual(heardReq.body.generationConfig.responseJsonSchema.required, ['heard', 'answer', 'moments', 'actions', 'follow_ups']);
    assert.strictEqual(stub.log.filter((l) => /:generateContent$/.test(l.url)).length, 0, 'no separate transcription request');
    const wavHead = Buffer.from(partsSent[0].inlineData.data.slice(0, 64), 'base64'); assert(wavHead.slice(0, 4).toString() === 'RIFF' && wavHead.readUInt32LE(24) === 16000 && wavHead.readUInt16LE(22) === 1, 'a 16 kHz mono WAV');
    await pg3.waitForFunction("document.querySelector('video').volume > 0.75", null, { timeout: 5000 });
    step('dictation: Send while the mic is on gives one message (not two), answered in text only');
    // Typed questions are silent too.
    await pg3.locator('#isa-q').fill('Catch me up'); await pg3.keyboard.press('Enter'); await feet(2); await pg3.waitForTimeout(300);
    assert.strictEqual((await inExt('__played')).length, 0);

    // Voice mode (tap the orb): listens, answers aloud, then listens again by itself.
    await orb3.click({ force: true });
    await pg3.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('voice'));
    assert.strictEqual(await pg3.locator('#isa-ask-host .vlabel').textContent(), 'Listening'); assert.strictEqual(await orb3.getAttribute('aria-pressed'), 'true');
    // What is said shows under the orb, never in the chat bar, which folds away while voice mode is on.
    await inExt("__hear('Catch me')");
    assert.strictEqual(await pg3.locator('#isa-ask-host .vcap').textContent(), 'Catch me'); assert.strictEqual(await pg3.locator('#isa-q').inputValue(), '');
    await pg3.waitForTimeout(600);
    if (process.env.SHOTS) await pg3.screenshot({ path: path.join(process.env.SHOTS, 'isa-5-voice.png') });
    assert(await root3(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.bar').getBoundingClientRect().height) < 2, 'the chat bar is folded away in voice mode');
    await inExt("__hear('Catch me up', true)");
    await pg3.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.vcap').classList.contains('sent'), null, { timeout: 6000 });
    assert.strictEqual(await pg3.locator('#isa-q').inputValue(), '');
    await pg3.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.vlabel').textContent === 'Speaking', null, { timeout: 12000 });
    await pg3.waitForTimeout(400);
    let played = await inExt('__played');
    assert(played.length === 1 && played[0].rate === 24000 && played[0].pieces === 3 && played[0].bytes > 40000, 'the answer was spoken with the provider\'s voice, streamed in pieces: ' + JSON.stringify(played));
    const tts = stub.log.filter((l) => /gemini-3.8-flash-tts:streamGenerateContent/.test(l.url)).pop();
    assert(tts && tts.body.contents[0].parts[0].text === '[Test server] You are 12 minutes in. Tide pools form where rock traps the tide.', 'only the answer\'s words are sent to be spoken');
    await inExt('__rec = null');
    await pg3.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.vlabel').textContent === 'Listening', null, { timeout: 6000 });
    assert(await inExt('!!__rec'), 'after speaking she listens again without a click');
    assert.strictEqual((await qs()).length, 3);
    step('voice mode: tap the orb, she listens, answers aloud, and listens again');
    // Tapping the orb again ends it; nothing more is sent or said.
    await orb3.click({ force: true }); await pg3.waitForTimeout(3200);
    assert.strictEqual(await root3(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('voice')), false);
    assert.strictEqual((await qs()).length, 3); assert.strictEqual((await inExt('__played')).length, 1);
    await pg3.waitForFunction("document.querySelector('video').volume > 0.75", null, { timeout: 5000 });
    // Saying nothing ends voice mode by itself; a blocked microphone is explained.
    await orb3.click({ force: true }); await pg3.waitForFunction(() => document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('voice'));
    await inExt("__rec.onend()");
    await pg3.waitForFunction(() => !document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('voice'));
    await mic.click(); await inExt("__rec.onerror({ error: 'not-allowed' }); __rec.onend()");
    await pg3.waitForFunction(() => /Allow the microphone/.test(document.getElementById('isa-ask-host').shadowRoot.querySelector('.view.on').textContent));
    assert.strictEqual(await mic.getAttribute('aria-pressed'), 'false');
    step('tap again to stop; silence ends voice mode; a blocked microphone is explained');
    await pg3.close(); await pg.bringToFront();

    // --- full screen: the panel moves into the full screen player and stays usable; Escape closes; fill still works
    await pg.evaluate("document.getElementById('movie_player').requestFullscreen()"); await pg.waitForTimeout(700);
    assert.strictEqual(await pg.evaluate("document.fullscreenElement.contains(document.getElementById('isa-ask-host'))"), true);
    const fb = await panel.boundingBox(); assert(fb.x + fb.width <= 1280 && fb.width > 300 && fb.height > 400);
    await pg.evaluate('document.exitFullscreen()'); await pg.waitForTimeout(500);
    await input.click(); await pg.keyboard.press('Escape'); await pg.waitForFunction("!document.getElementById('isa-ask-host').shadowRoot.querySelector('.panel').classList.contains('open')");
    await pg.keyboard.press('Alt+Shift+KeyI'); await pg.waitForSelector('#isa-ask-host .panel.open'); await pg.keyboard.press('Alt+Shift+KeyI');
    await pg.click('.isa-framex-btn'); await pg.waitForFunction("document.querySelector('.isa-framex-btn').classList.contains('isa-on')"); await pg.click('.isa-framex-btn');
    assert.deepStrictEqual(errors, [], 'no page errors');
    step('full screen keeps the panel; Escape and Option+Shift+I close and open it; fill button still works');
    console.log('PASS');
  } catch (e) { failed = true; console.error('FAIL', e); try { const p = ctx.pages()[ctx.pages().length - 1]; await p.screenshot({ path: '/tmp/isa-fail.png' }); } catch (x) { /* no page */ } }
  await ctx.close(); stub.server.close(); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
