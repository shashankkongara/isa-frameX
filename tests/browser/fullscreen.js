// The fill button across full screen changes, with the real extension loaded and the player wrapped in boxes of
// its own size, as YouTube wraps it. Run: node tests/browser/fullscreen.js
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const { chromium } = require('playwright');
const HERE = __dirname, EXT = path.join(HERE, '..', '..', 'extension');
(async () => {
  const html = fs.readFileSync(path.join(HERE, 'youtube.html'), 'utf8')
    .replace('#movie_player{position:relative;width:960px;height:640px;margin:80px 0 0 40px;', '#wrap1,#wrap2{width:960px;height:640px}#wrap2{margin:80px 0 0 40px}#movie_player{position:relative;width:960px;height:640px;')
    .replace('<div id="movie_player">', '<div id="wrap2"><div id="wrap1"><div id="movie_player">').replace('<div id="elsewhere">', '</div></div><div id="elsewhere">');
  assert(/wrap1"><div id="movie_player"/.test(html));
  const clip = fs.readFileSync(path.join(HERE, 'clip.mp4')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'] });
  let failed = false;
  try {
    await ctx.route('https://www.youtube.com/**', (r) => r.request().url().includes('/clip') ? r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4' } }) : r.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html' } }));
    const m = (pg) => pg.evaluate(() => { const a = document.querySelector('video').getBoundingClientRect(); return [Math.round(a.width), Math.round(a.height), Math.round(a.left), Math.round(a.top)]; });
    // Records the video and player boxes on every frame while `act` runs and for a while after.
    const record = (pg, act, ms) => pg.evaluate(([act, ms]) => new Promise((done) => {
      const v = document.querySelector('video'), p = document.getElementById('movie_player'), out = [], t0 = performance.now();
      const tick = () => { const a = v.getBoundingClientRect(), b = p.getBoundingClientRect(); out.push([Math.round(a.width), Math.round(a.height), Math.round(a.left - b.left), Math.round(a.top - b.top), Math.round(b.width), Math.round(b.height)]);
        if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(out); };
      requestAnimationFrame(tick);
      if (act === 'enter') p.requestFullscreen(); else if (act === 'exit') document.exitFullscreen(); else document.querySelector('.isa-framex-btn').click();
    }), [act, ms]);
    const covers = (f) => f[0] >= f[4] - 1 && f[1] >= f[5] - 1 && f[2] <= 1 && f[3] <= 1 && f[2] + f[0] >= f[4] - 1 && f[3] + f[1] >= f[5] - 1;
    const open = async (name) => { const pg = await ctx.newPage(); await pg.goto('https://www.youtube.com/watch?v=' + name); await pg.waitForFunction("document.querySelector('video').readyState>=2"); await pg.waitForSelector('.isa-framex-btn'); await pg.waitForTimeout(400); return pg; };

    // 1. Fill in the window, then full screen, then back.
    let pg = await open('a');
    let fr = await record(pg, 'click', 900);
    assert.deepStrictEqual(await m(pg), [1138, 640, -49, 80], 'window: the picture covers the player');
    const widths = fr.map((f) => f[0]); assert(widths.every((w, i) => i === 0 || w >= widths[i - 1] - 1), 'the zoom only grows on the way in'); assert(new Set(widths).size > 6, 'it glides');
    console.log('ok  window: fills the player, gliding in ' + new Set(widths).size + ' steps');
    fr = await record(pg, 'enter', 1200);
    assert.deepStrictEqual(await m(pg), [1422, 800, -71, 0], 'full screen: the picture covers the screen');
    // The first sample of a new size is taken before that frame's resize observers have run, so it is not what is painted.
    let big = fr.filter((f) => f[4] === 1280 && f[5] === 800).slice(1);
    assert(big.length > 10 && big.every(covers), 'from the first full screen frame the picture covers the screen: ' + JSON.stringify(big.filter((f) => !covers(f)).slice(0, 3)));
    console.log('ok  window -> full screen: covers the screen on every one of ' + big.length + ' full screen frames (no small picture, no jump)');
    fr = await record(pg, 'exit', 1200);
    assert.deepStrictEqual(await m(pg), [1138, 640, -49, 80], 'back in the window');
    let small = fr.filter((f) => f[4] === 960 && f[5] === 640).slice(1);
    assert(small.length > 10 && small.every(covers), 'back in the window the picture covers the player on every frame: ' + JSON.stringify(small.filter((f) => !covers(f)).slice(0, 3)));
    console.log('ok  full screen -> window: covers the player on every frame');
    await pg.close();

    // 2. Full screen first, then fill, then off.
    pg = await open('b');
    await record(pg, 'enter', 900);
    assert.deepStrictEqual(await m(pg), [1280, 720, 0, 40]);
    fr = await record(pg, 'click', 900);
    assert.deepStrictEqual(await m(pg), [1422, 800, -71, 0], 'full screen first: the picture covers the screen');
    const w2 = fr.map((f) => f[0]); assert(w2.every((w, i) => i === 0 || w >= w2[i - 1] - 1) && new Set(w2).size > 6);
    console.log('ok  full screen first, then fill: covers the screen, gliding');
    fr = await record(pg, 'click', 900);
    assert.deepStrictEqual(await m(pg), [1280, 720, 0, 40], 'off: back to the whole picture');
    await record(pg, 'click', 900); await record(pg, 'exit', 1200);
    assert.deepStrictEqual(await m(pg), [1138, 640, -49, 80], 'and it follows back into the window');
    console.log('ok  off glides back; on again and out of full screen: covers the window player');
    console.log('PASS');
  } catch (e) { failed = true; console.error('FAIL', e); }
  await ctx.close(); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
