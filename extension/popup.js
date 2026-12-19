const api = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
let tabId = null, busy = false, last = null;

async function send(msg) {
  if (tabId === null) return null;
  try { return await api.tabs.sendMessage(tabId, msg); } catch (e) { return null; }
}

const fmtKbps = (k) => k >= 1000 ? (k / 1000).toFixed(k >= 10000 ? 1 : 2) + ' Mbps' : Math.round(k) + ' kbps';

function tier(h) {
  if (h >= 2000) return ['4K UHD', 'uhd'];
  if (h >= 1400) return ['1440p', 'hd'];
  if (h >= 1000) return ['Full HD', 'hd'];
  if (h >= 700) return ['HD', 'hd'];
  return h ? ['SD', ''] : ['', ''];
}

function set(id, text) { const el = $(id); if (el.textContent !== text) el.textContent = text; }

function render(r) {
  last = r;
  const live = $('live');
  if (!r) {
    live.className = 'live'; live.querySelector('span').textContent = 'No video';
    $('fill').disabled = true; $('quality').disabled = true;
    return;
  }
  const s = r.state, b = r.basic || {}, p = r.page || {};
  const SITE_NAME = { netflix: 'Netflix', youtube: 'YouTube' };
  live.className = 'live on';
  live.querySelector('span').textContent = 'Playing · ' + (SITE_NAME[r.site] || (r.host || '').replace(/^www\./, ''));

  // hero
  const w = p.width || b.width, h = p.height || b.height;
  set('res', w && h ? w + ' × ' + h : '–');
  const [t, cls] = tier(Math.max(h || 0, Math.round((w || 0) * 9 / 16)));  // 3840x1608 is still 4K
  set('tier', t || '–'); $('tier').className = 'tier ' + cls;
  const hdr = /Dolby Vision/.test(p.codec || '') ? 'DOLBY VISION' : /HDR10/.test(p.codec || '') ? 'HDR10' : '';
  $('hdr').hidden = !hdr; set('hdr', hdr);
  if (p.kbps) {
    const mbps = p.kbps >= 1000;
    set('kbps', mbps ? (p.kbps / 1000).toFixed(p.kbps >= 10000 ? 1 : 2) : String(Math.round(p.kbps)));
    set('kbpsUnit', mbps ? 'Mbps' : 'kbps');
  } else { set('kbps', '–'); set('kbpsUnit', ''); }
  // VMAF where the site publishes it (Netflix); otherwise the site's quality level (YouTube).
  if (p.vmaf) { set('vmafLabel', 'VMAF'); set('vmaf', String(p.vmaf)); }
  else if (p.quality) { set('vmafLabel', 'Quality'); set('vmaf', p.quality); }
  else { set('vmafLabel', 'VMAF'); set('vmaf', '–'); }
  // The stream's own frame rate is exact; the measured one is only a fallback.
  const fps = p.nominalFps || p.fps;
  set('fps', fps ? (Math.abs(fps - Math.round(fps)) < 0.01 ? String(Math.round(fps)) : fps.toFixed(3).replace(/0+$/, '')) : '–');

  // stats
  set('codec', p.codec ? p.codec.replace(' · Dolby Vision', '').replace(' · HDR10', '') : '–');
  set('buffer', b.bufferSec != null ? Math.round(b.bufferSec) + ' s' : '–');
  set('dropped', b.frames ? String(b.dropped) + (b.frames ? ' (' + (100 * b.dropped / b.frames).toFixed(1) + '%)' : '') : '–');
  set('audio', [p.audioCodec, p.channels, p.audioKbps ? fmtKbps(p.audioKbps) : ''].filter(Boolean).join(' · ') || '–');
  if (p.extra) { set('extraLabel', p.extra.label); set('streams', p.extra.value); }
  else { set('extraLabel', 'Site'); set('streams', (r.host || '').replace(/^www\./, '') || '–'); }

  // controls
  $('fill').disabled = false; $('fill').checked = s.fill;
  const ratioBtn = Array.from(document.querySelectorAll('#shapes button')).find((x) => Math.abs(Number(x.dataset.shape) - Number(s.shape)) < 0.005);
  const ratioName = s.mode === 'zoom' ? 'custom zoom' : s.mode === 'fill' ? 'auto fill' : ratioBtn ? ratioBtn.textContent : '';
  set('zoom', s.fill ? 'On · ' + ratioName : 'Off · switch on to start at 16:9');
  $('shapes').classList.toggle('off', !s.fill);
  renderSlider(r);
  document.querySelectorAll('#shapes button').forEach((btn) =>
    btn.classList.toggle('active', s.mode === 'ratio' && Math.abs(Number(btn.dataset.shape) - Number(s.shape)) < 0.005));
  // Highest quality is offered where ISA FrameX knows the player: Netflix and YouTube.
  const qSite = r.site === 'netflix' || r.site === 'youtube';
  $('qualityRow').hidden = $('qdiv').hidden = !qSite;
  $('quality').disabled = !qSite; $('quality').checked = r.quality;
  const siteName = SITE_NAME[r.site] || 'the site';
  set('qsub', !r.quality ? 'Off · ' + siteName + ' picks quality itself'
    : r.site === 'youtube' ? 'On · always the top resolution'
    : p.listCaught ? 'On · best stream of each format' : 'On · applies after reloading the page');
}

// ---------- zoom slider ----------
let dragging = false, sendTimer = 0;
const slider = $('zoomSlider');
function paintSlider() {
  const p = (slider.value - slider.min) / (slider.max - slider.min) * 100;
  slider.style.setProperty('--p', p + '%');
  set('zoomVal', slider.value + '%');
}
function renderSlider(r) {
  $('sliderWrap').classList.toggle('off', !r.state.fill);
  if (!dragging) { slider.value = Math.round((r.zoomNow || 1) * 100); paintSlider(); }
}
// Fixed scale: a mark every 5%, a label every 25%.
(function buildTicks() {
  const min = +slider.min, max = +slider.max;
  let html = '';
  for (let v = min; v <= max; v += 5) {
    const major = (v - min) % 25 === 0;
    html += '<div class="tick' + (major ? ' major' : '') + '" style="left:' + ((v - min) / (max - min) * 100) + '%"><i></i>' +
      (major ? '<span>' + v + '%</span>' : '') + '</div>';
  }
  $('ticks').innerHTML = html;
})();
slider.addEventListener('input', () => {
  dragging = true; paintSlider();
  clearTimeout(sendTimer);
  sendTimer = setTimeout(async () => {
    render(await send({ cmd: 'set', changes: { fill: true, mode: 'zoom', zoom: slider.value / 100 } }));
  }, 30);
});
// + / - also work while the popup is open.
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = (e.key === '+' || e.key === '=') ? 1 : (e.key === '-' || e.key === '_') ? -1 : 0;
  if (!dir) return;
  e.preventDefault();
  slider.value = Math.min(+slider.max, Math.max(+slider.min, +slider.value + dir * 5));
  slider.dispatchEvent(new Event('input'));
  slider.dispatchEvent(new Event('change'));
});
slider.addEventListener('change', () => { setTimeout(() => { dragging = false; }, 300); });

async function refresh() {
  if (busy) return;
  busy = true;
  render(await send({ cmd: 'get' }));
  busy = false;
}

$('fill').addEventListener('change', async (e) => render(await send({ cmd: 'set', changes: { fill: e.target.checked } })));
document.querySelectorAll('#shapes button').forEach((btn) => btn.addEventListener('click', async () =>
  render(await send({ cmd: 'set', changes: { mode: 'ratio', shape: Number(btn.dataset.shape) } }))));
$('quality').addEventListener('change', async (e) => {
  $('qsub').textContent = 'Reloading the page…';
  await send({ cmd: 'quality', on: e.target.checked });
  setTimeout(refresh, 2500);
});

(async () => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  tabId = tab ? tab.id : null;
  await refresh();
  setInterval(refresh, 1000);
  await isaRefresh();
  if (isa.tab) isa.q.focus();
})();

// ---------- Isa bar ----------
// Asking from the popup opens Isa on the tab with the question, and the popup gets out of the way.
const isa = { form: $('isa'), q: $('isaQ'), send: $('isaSend'), orb: $('isaOrb'), show: $('isaShow'), model: $('isaModel'), ready: false, tab: false };
const toTab = (msg) => send(msg);
async function isaRefresh() {
  let st = null, state = null;
  try { st = await api.runtime.sendMessage({ isa: 'settings' }); } catch (e) { st = null; }
  if (tabId != null) state = await toTab({ isaPanel: 'state' });
  isa.tab = !!(state && state.ok); isa.ready = !!(st && st.ready);
  isa.form.classList.toggle('off', !isa.tab);
  isa.q.disabled = !isa.tab; isa.orb.disabled = !isa.tab;
  isa.q.placeholder = !isa.tab ? 'Open a video on YouTube or Netflix to ask Isa' : isa.ready ? 'Ask Isa about this video' : 'Add a key to start';
  isa.model.textContent = isa.tab && isa.ready && st ? st.modelName : '';
  if (st) isa.show.checked = st.button !== false;
  isaButtons();
}
function isaButtons() { isa.send.disabled = !isa.tab || (isa.ready && !isa.q.value.trim()); }
isa.q.addEventListener('input', isaButtons);
isa.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isa.tab) return;
  const text = isa.q.value.trim();
  if (!isa.ready) await toTab({ isaPanel: 'settings' });
  else if (text) await toTab({ isaPanel: 'ask', text });
  else return;
  window.close();
});
isa.orb.addEventListener('click', async () => { if (!isa.tab) return; await toTab({ isaPanel: isa.ready ? 'open' : 'settings' }); window.close(); });
isa.show.addEventListener('change', async () => { try { await api.runtime.sendMessage({ isa: 'set', patch: { button: isa.show.checked } }); } catch (e) { /* worker asleep */ } });

// Assignment version: the Baseline page (two models, the task set, the table).
document.getElementById('bench').addEventListener('click', (e) => {
  e.preventDefault();
  const url = (globalThis.browser || globalThis.chrome).runtime.getURL('assignment.html');
  (globalThis.browser || globalThis.chrome).tabs.create({ url });
  window.close();
});
