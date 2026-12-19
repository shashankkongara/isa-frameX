// The assignment version's Baseline page, with the real extension in Chrome and the stand-in model server:
// save a key on the page, run the twelve tasks on two models, watch replies stream in, read the table.
// Run: node tests/browser/assignment.js   (SHOTS=dir keeps a screenshot)
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const { chromium } = require('playwright');
const stubLib = require('../isa-stub.js');
const EXT = path.join(__dirname, '..', '..', 'extension');
(async () => {
  const stub = await stubLib.start(0), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 1100, height: 1400 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--proxy-bypass-list=<-loopback>', '--no-proxy-server'] });
  let failed = false;
  try {
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    // No key yet; the Gemini address points at the stand-in.
    await sw.evaluate((x) => new Promise((r) => chrome.storage.local.set({ isaSettings: x }, r)), { provider: 'gemini', keys: {}, bases: { gemini: stub.url } });
    const pg = await ctx.newPage(), errors = []; pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto('chrome-extension://' + id + '/assignment.html');
    await pg.waitForFunction(() => document.querySelectorAll('#brk option').length > 3);
    assert.deepStrictEqual(await pg.$$eval('.model .name', (x) => x.map((i) => i.value)), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    assert.strictEqual(await pg.locator('.key').count(), 1, 'one key line: both models are Gemini');
    // Running without a key says so.
    await pg.selectOption('#gap', '0');
    await pg.click('#run'); await pg.waitForFunction(() => /Add your Gemini key/.test(document.getElementById('state').textContent));
    // Save the key on the page: it is kept by the worker and only its end is shown back.
    await pg.fill('.key input', 'k-test-0042'); await pg.click('.key button');
    await pg.waitForFunction(() => /0042/.test(document.querySelector('.key input').placeholder));
    const kept = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get('isaSettings', (o) => r(o.isaSettings))));
    assert(kept.keys.gemini === 'k-test-0042' && kept.provider === 'gemini');
    assert(!/k-test-0042/.test(await pg.content()), 'the full key never reaches the page');
    console.log('ok  key saved from the page, shown only as its last four characters');

    // Run, and watch the answer grow while it arrives.
    const grew = pg.evaluate(() => new Promise((done) => {
      const seen = new Set(); const o = new MutationObserver(() => { const t = document.getElementById('stream').textContent; if (t) seen.add(t.length); if (seen.size >= 5) { o.disconnect(); done(seen.size); } });
      o.observe(document.getElementById('stream'), { childList: true, characterData: true, subtree: true });
    }));
    await pg.click('#run');
    assert((await grew) >= 5, 'the reply appears piece by piece');
    console.log('ok  replies stream in while they arrive');
    await pg.waitForFunction(() => document.getElementById('state').textContent === 'Done', null, { timeout: 60000 });
    const sum = await pg.$$eval('#sum tbody tr', (rs) => rs.map((r) => Array.from(r.cells).map((c) => c.textContent)));
    assert.strictEqual(sum.length, 2);
    assert.deepStrictEqual(sum[0].slice(0, 4), ['Gemini 3.8 Flash', '100%', '100%', '100%']);
    assert.deepStrictEqual(sum[1].slice(0, 4), ['Gemini 3.5 Flash Lite', '92%', '92%', '100%']);
    assert(/^\$0\.\d+ · \d+ in, \d+ out$/.test(sum[0][5]) && /\d\.\d s \/ \d\.\d s/.test(sum[0][4]), JSON.stringify(sum[0]));
    const grid = await pg.$$eval('#tasks tbody tr', (rs) => rs.map((r) => Array.from(r.cells).map((c) => c.textContent)));
    assert.strictEqual(grid.length, 12); assert(grid.every((r) => r[0] && /^[✓✗]/.test(r[1]) && /^[✓✗]/.test(r[2])));
    const mute = grid.find((r) => r[0] === 'Mute'); assert(/^✓ retried/.test(mute[2]), JSON.stringify(mute));
    const es = grid.find((r) => /asker/.test(r[0])); assert(/^✗.*not answered in Spanish/.test(es[2]), JSON.stringify(es));
    // Opening a cell shows each reply and why it was rejected.
    await pg.locator('#tasks tbody tr', { hasText: 'Mute' }).locator('td').nth(2).locator('summary').click();
    assert(/Reply 1: rejected, The reply is not valid JSON/.test(await pg.locator('#tasks tbody tr', { hasText: 'Mute' }).locator('td').nth(2).textContent()));
    console.log('ok  table: success, valid JSON first try and after retry, latency, cost; every task with its replies');
    if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, 'assignment.png'), fullPage: true });

    // The break switch: every first reply damaged, every retry fixes it.
    await pg.selectOption('#brk', 'seconds_text'); await pg.click('#run');
    await pg.waitForFunction(() => /^Rejected: /.test(document.getElementById('note').textContent), null, { timeout: 20000 });
    await pg.click('#stop'); await pg.waitForFunction(() => document.getElementById('state').textContent === 'Stopped', null, { timeout: 20000 });
    console.log('ok  break switch shows the rejection and the retry; Stop stops');
    assert.deepStrictEqual(errors, []);
    console.log('PASS');
  } catch (e) { failed = true; console.error('FAIL', e); }
  await ctx.close(); stub.server.close(); fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
