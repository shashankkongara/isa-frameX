// The popup's Isa bar, with the real extension and a tab on the YouTube test page.
// Run: node tests/browser/popup.js   (set SHOTS=dir to keep a screenshot)
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require('playwright');
const assert = require('assert');
const HERE = __dirname, EXT = path.join(HERE, '..', '..', 'extension');
const { start } = require('../isa-stub.js');
(async () => {
  const stub = await start(0);
  const html = fs.readFileSync(path.join(HERE, 'youtube.html'), 'utf8'), clip = fs.readFileSync(path.join(HERE, 'clip.mp4'));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2,
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'] });
  await ctx.route('https://www.youtube.com/**', (r) => r.request().url().includes('/clip') ? r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/mp4' } }) : r.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html' } }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const pg = await ctx.newPage(); await pg.goto('https://www.youtube.com/watch?v=p'); await pg.waitForSelector('.isa-ask-btn');
  const tabId = await sw.evaluate(() => new Promise((r) => chrome.tabs.query({ url: 'https://www.youtube.com/*' }, (t) => r(t[0].id))));
  const openPopup = async () => { const pp = await ctx.newPage(); await pp.setViewportSize({ width: 620, height: 500 });
    await pp.addInitScript((tabId) => { const q = chrome.tabs.query; chrome.tabs.query = function (a, cb) { const r = Promise.resolve([{ id: tabId }]); if (cb) r.then(cb); return r; }; window.close = () => { window.__closed = true; }; }, tabId);
    await pp.goto('chrome-extension://' + id + '/popup.html'); await pp.waitForTimeout(900); return pp; };
  let pp = await openPopup();
  assert.strictEqual(await pp.locator('#isaQ').getAttribute('placeholder'), 'Add a key to start');
  await sw.evaluate((u) => new Promise((r) => chrome.storage.local.set({ isaSettings: { provider: 'gemini', keys: { gemini: 'k' }, bases: { gemini: u } } }, r)), stub.url);
  await pp.close(); pp = await openPopup();
  const h = await pp.evaluate(() => [document.body.scrollWidth, document.body.scrollHeight, ...[...document.querySelectorAll('.col')].map((c) => Math.round(c.getBoundingClientRect().bottom))]);
  assert(h[0] === 620 && h[2] === h[3], 'still 620 wide with two columns ending together: ' + h); assert.strictEqual(await pp.locator('#isaModel').textContent(), 'Gemini 3.8 Flash');
  await pp.locator('#isaQ').fill('Catch me up'); if (process.env.SHOTS) await pp.screenshot({ path: path.join(process.env.SHOTS, 'popup.png'), clip: { x: 0, y: 0, width: 620, height: h[1] } });
  await pp.keyboard.press('Enter'); await pp.waitForTimeout(1500);
  assert.strictEqual(await pp.evaluate('window.__closed'), true, 'the popup gets out of the way');
  assert.deepStrictEqual(await pg.evaluate(() => { const r = document.getElementById('isa-ask-host').shadowRoot; return [r.querySelector('.panel').classList.contains('open'), r.querySelector('.q').textContent]; }), [true, 'Catch me up']);
  console.log('ok  a question typed in the popup opens Isa on the tab and asks it');
  await pp.close(); pp = await openPopup();
  await pp.locator('.isa-show').click(); await pg.waitForTimeout(1500);
  assert.deepStrictEqual(await pg.evaluate("[document.querySelectorAll('.isa-ask-btn').length, document.querySelectorAll('.isa-framex-btn').length]"), [0, 1]);
  await pp.locator('.isa-show').click(); await pg.waitForTimeout(1500);
  assert.strictEqual(await pg.evaluate("document.querySelectorAll('.isa-ask-btn').length"), 1);
  console.log('ok  "In player" switch removes and restores the Isa button; the FrameX button stays');
  // Not on a video page: the bar says so and cannot be used.
  const tabId2 = -1; await pp.close();
  const pp2 = await ctx.newPage(); await pp2.addInitScript(() => { chrome.tabs.query = (a, cb) => { const r = Promise.resolve([{ id: 999999 }]); if (cb) r.then(cb); return r; }; });
  await pp2.goto('chrome-extension://' + id + '/popup.html'); await pp2.waitForTimeout(900);
  assert.strictEqual(await pp2.locator('#isaQ').getAttribute('placeholder'), 'Open a video on YouTube or Netflix to ask Isa'); assert(await pp2.locator('#isaQ').isDisabled());
  console.log('ok  away from a video the bar explains itself');
  console.log('PASS');
  await ctx.close(); stub.server.close();
})();
