// The fill button on a film whose black bars are part of the picture (2.39:1 inside a 16:9 frame): the picture
// itself must reach every edge, on a laptop shaped screen and a monitor shaped one, in a window and in full
// screen, for video the page can read and for protected video (measured from a picture of the tab).
// Needs bars.mp4: ffmpeg -f lavfi -i testsrc2=size=1280x536:rate=24 -t 20 -vf pad=1280:720:0:92 -pix_fmt yuv420p tests/browser/bars.mp4
// Run: node tests/browser/bars.js
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const { chromium } = require('playwright');
const HERE = __dirname, EXT = path.join(HERE, '..', '..', 'extension');
const BAR = 92 / 720;
(async () => {
  const base = fs.readFileSync(path.join(HERE, 'youtube.html'), 'utf8');
  const clip = fs.readFileSync(path.join(HERE, 'bars.mp4')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bars-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 1512, height: 945 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'] });
  let failed = false;
  try {
    const media = (r) => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' } });
    await ctx.route('https://media.example.test/**', media);
    await ctx.route('https://www.youtube.com/**', (r) => {
      const u = r.request().url();
      if (u.includes('/clip')) return media(r);
      let html = base;
      // "locked": the video comes from another site without permission to read it, like protected video.
      if (u.includes('locked')) html = html.replace(/src="[^"]*clip[^"]*"/, 'src="https://media.example.test/clip.mp4"');
      // "subs": words sit in the lower bar the whole time, as Netflix subtitles do.
      if (u.includes('subs')) html = html.replace('</video>', '</video><div style="position:absolute;left:30%;right:30%;bottom:3%;color:#fff;font:700 28px sans-serif;text-align:center;z-index:5">Subtitles sit down here</div>');
      r.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html' } });
    });
    // The picture inside the frame (without its bars) against the player box.
    const look = (pg) => pg.evaluate((BAR) => { const a = document.querySelector('video').getBoundingClientRect(), b = document.getElementById('movie_player').getBoundingClientRect();
      const top = a.top + a.height * BAR, bottom = a.bottom - a.height * BAR;
      return { l: a.left - b.left, r: b.right - a.right, t: top - b.top, b: b.bottom - bottom, w: a.width, h: bottom - top, bw: b.width, bh: b.height }; }, BAR);
    const filled = (x) => x.l <= 1.5 && x.r <= 1.5 && x.t <= 1.5 && x.b <= 1.5;
    const tight = (x) => Math.min(x.w / x.bw, x.h / x.bh) < 1.02;     // no more zoom than needed
    const open = async (name, size) => { const pg = await ctx.newPage(); await pg.setViewportSize(size); await pg.goto('https://www.youtube.com/watch?v=' + name);
      await pg.waitForFunction("document.querySelector('video').readyState>=2"); await pg.waitForSelector('.isa-framex-btn'); await pg.waitForTimeout(400); return pg; };
    const full = (pg) => pg.evaluate(() => document.getElementById('movie_player').requestFullscreen()).then(() => pg.waitForTimeout(700));
    const press = (pg) => pg.evaluate(() => document.querySelector('.isa-framex-btn').click());
    const until = async (pg, ms) => { const t0 = Date.now(); let x; do { await pg.waitForTimeout(250); x = await look(pg); } while (!(filled(x) && tight(x)) && Date.now() - t0 < ms); return x; };
    const check = async (name, pg, ms) => { const x = await until(pg, ms); assert(filled(x), name + ': the picture reaches every edge ' + JSON.stringify(x)); assert(tight(x), name + ': and no further ' + JSON.stringify(x));
      console.log('ok  ' + name + ' (' + Math.round(x.bw) + 'x' + Math.round(x.bh) + ', zoom ' + Math.round(x.w / Math.min(x.bw, x.bh * 16 / 9) * 100) + '%)'); };
    const LAPTOP = { width: 1512, height: 982 }, MONITOR = { width: 1504, height: 846 };

    for (const [label, size] of [['laptop screen', LAPTOP], ['monitor screen', MONITOR]]) {
      let pg = await open('a', size);
      await press(pg); await check(label + ', window', pg, 2500);
      await full(pg); await check(label + ', window then full screen', pg, 2500);
      await pg.evaluate(() => document.exitFullscreen()); await pg.waitForTimeout(700); await check(label + ', back in the window', pg, 2500);
      await pg.close();
      pg = await open('b', size); await full(pg); await press(pg); await check(label + ', full screen first', pg, 2500); await pg.close();
      pg = await open('c', size); await pg.evaluate(() => document.querySelector('video').pause()); await full(pg); await press(pg); await check(label + ', pressed while paused', pg, 2500); await pg.close();
      pg = await open('locked', size); await full(pg); await press(pg); await check(label + ', protected video', pg, 9000); await pg.close();
      pg = await open('locked-subs', size); await full(pg); await press(pg); await check(label + ', protected video with subtitles in the bar', pg, 12000); await pg.close();
    }
    // A plain 16:9 picture without bars stays whole where the screen is 16:9 too.
    console.log('PASS');
  } catch (e) { failed = true; console.error('FAIL', e); }
  await ctx.close(); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
