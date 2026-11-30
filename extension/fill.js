// Netflix Max: black-bar removal (every site) plus the bridge to the popup.
(function () {
  'use strict';
  if (window.__netflixMax) return;
  window.__netflixMax = true;

  var api = globalThis.browser || globalThis.chrome;
  var WIDE = 2.39;
  var KEY = 'netflixmax:' + location.hostname;
  // Everything Netflix Max may change on the video, so it can be put back exactly.
  var PROPS = ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing', 'flex',
    'position', 'left', 'top', 'right', 'bottom', 'margin-right', 'margin-bottom', 'clip-path'];

  // Off by default. mode 'ratio': zoom to remove bars for `shape`; mode 'zoom': manual zoom (1 = 100%).
  var state = { fill: false, mode: 'ratio', shape: 16 / 9, zoom: 1 };
  var RATIOS = [16 / 9, 1.6, 4 / 3, 1.85, 2, 64 / 27, 2.39, 2.76];
  var geom = null; // layout measured on the last apply, used to work out each ratio's zoom
  var video = null;     // the video we are changing
  var original = null;  // its inline styles before we touched it
  var measured = null;  // { src, ratio, samples } picture shape found by looking at frames

  // ---------- which video ----------
  function pickVideo() {
    var best = null, bestArea = 0;
    var list = document.querySelectorAll('video');
    for (var i = 0; i < list.length; i++) {
      var v = list[i], w = v.offsetWidth, h = v.offsetHeight;
      if (w >= 200 && h >= 100 && w * h > bestArea) { best = v; bestArea = w * h; }
    }
    return best;
  }

  // ---------- styles ----------
  function setStyle(el, prop, value) {
    if (el.style.getPropertyValue(prop) !== value || el.style.getPropertyPriority(prop) !== 'important') {
      el.style.setProperty(prop, value, 'important');
    }
  }

  function remember(el) {
    if (original && original.el === el) return;
    restore();
    original = { el: el, values: {} };
    PROPS.forEach(function (p) {
      original.values[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)];
    });
  }

  function restore() {
    if (!original) return;
    var el = original.el;
    PROPS.forEach(function (p) {
      var o = original.values[p];
      if (o[0]) el.style.setProperty(p, o[0], o[1]); else el.style.removeProperty(p);
    });
    original = null;
  }

  // ---------- measuring bars that are part of the picture ----------
  // Works where the browser lets pages read frames (most ordinary video). Protected streams
  // (Netflix and the like) read as unreadable or fully black, and use the chosen picture shape.
  var canvas = null;
  function sampleBars(v) {
    if (!v.videoWidth || v.paused || v.readyState < 2) return;
    var src = v.currentSrc || v.src || '';
    if (!measured || measured.src !== src) measured = { src: src, ratio: null, samples: 0, minBar: 1 };
    if (measured.samples >= 12) return;
    // Narrow but tall: bars are found row by row, so height is what needs precision.
    var W = 96, H = Math.max(2, Math.min(v.videoHeight, 540));
    canvas = canvas || document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var data;
    try {
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, 0, 0, W, H);
      data = ctx.getImageData(0, 0, W, H).data;
    } catch (e) { measured.samples = 99; return; } // unreadable: stop trying for this video
    function rowDark(y) {
      var sum = 0, max = 0;
      for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4, l = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
        sum += l; if (l > max) max = l;
      }
      return sum / W < 18 && max < 45;
    }
    var top = 0; while (top < H && rowDark(top)) top++;
    if (top >= H) return; // fully black frame (fade or protected): tells us nothing
    var bottom = 0; while (bottom < H && rowDark(H - 1 - bottom)) bottom++;
    // The smaller side, so a dark scene can't over-crop; +1 row covers the soft edge of the bar.
    var bar = Math.min(top, bottom) > 0 ? (Math.min(top, bottom) + 1) / H : 0;
    measured.samples++;
    if (bar < measured.minBar) measured.minBar = bar;
    var b = measured.minBar;
    measured.ratio = b > 0.03 ? (v.videoWidth / v.videoHeight) / (1 - 2 * b) : null;
  }

  // True once at least one real (not fully black) frame of this video has been measured.
  function readable(src) {
    return !!(measured && measured.src === src && measured.samples > 0 && measured.samples < 99);
  }

  // ---------- geometry ----------
  // Only ever enlarges the video around its own centre (no moving it), using layout sizes that
  // our own zoom can't change. The picture can therefore never drift off to a corner.
  var info = '';

  function centre(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }

  // The player area to cover: the video's own box, or a larger box around it (the player) when that
  // box is centred on the video and no bigger than the window.
  function playerArea(v) {
    var area = { w: v.offsetWidth, h: v.offsetHeight };
    var c = centre(v), el = v.parentElement, steps = 0;
    var maxW = innerWidth + 2, maxH = innerHeight + 2;
    while (el && el !== document.body && el !== document.documentElement && steps++ < 10) {
      var w = el.clientWidth, h = el.clientHeight;
      if (w >= area.w - 1 && h >= area.h - 1 && w <= maxW && h <= maxH) {
        var ec = centre(el);
        if (Math.abs(ec[0] - c[0]) <= Math.max(4, w * 0.02) && Math.abs(ec[1] - c[1]) <= Math.max(4, h * 0.02)) {
          area = { w: w, h: h };
        }
      }
      el = el.parentElement;
    }
    return area;
  }

  // Safari draws protected video (Netflix) on a separate layer that mis-places CSS transforms, so
  // Netflix Max never uses one: it makes the video element itself bigger and re-centres it with plain
  // layout (size + relative/absolute offsets), which every browser's video layer follows correctly.
  var lastKey = '';

  function px(n) { return n.toFixed(2) + 'px'; }

  function apply() {
    var v = pickVideo();
    if (v !== video) { restore(); video = v; lastKey = ''; }
    if (!video || !state.fill || !video.videoWidth) { restore(); lastKey = ''; info = ''; return; }

    // Skip the work when nothing relevant changed and our size is still in place.
    var parent = video.parentElement;
    var src = video.currentSrc || video.src || '';
    var cr = video.videoWidth / video.videoHeight;
    if (measured && measured.ratio && measured.src === src) cr = measured.ratio;
    // Netflix and other protected video can't be measured, so assume a 2.39:1 widescreen film.
    // Picture can't be measured (Netflix): use the aspect ratio chosen in the popup.
    if (!readable(src) && state.shape > 0) cr = state.shape;
    var key = [state.mode, state.zoom, state.shape, cr.toFixed(4), video.videoWidth, video.videoHeight, innerWidth, innerHeight,
      parent ? parent.clientWidth + 'x' + parent.clientHeight : '',
      !!(document.fullscreenElement || document.webkitFullscreenElement)].join('|');
    if (key === lastKey && original && original.el === video && video.style.getPropertyValue('width') === original.width) return;

    restore(); // measure the page's own layout
    var ew = video.offsetWidth, eh = video.offsetHeight;
    if (!ew || !eh) return;
    var vr = video.videoWidth / video.videoHeight;

    // How the picture is drawn inside the element, and the real image inside that picture.
    var fit = getComputedStyle(video).objectFit;
    var dr = fit === 'fill' ? ew / eh : vr;
    var dcr = cr * dr / vr;
    var pw, ph;
    if (fit === 'fill') { pw = ew; ph = eh; }
    else if (fit === 'cover') { pw = Math.max(ew, eh * dr); ph = pw / dr; }
    else { pw = Math.min(ew, eh * dr); ph = pw / dr; }
    var area = playerArea(video);
    geom = { pw: pw, ph: ph, dr: dr, vr: vr, area: area };
    var s = state.mode === 'zoom' ? Math.max(1, state.zoom) : zoomFor(cr);
    if (!isFinite(s) || s > 4) { info = 'skipped'; lastKey = key; return; }
    if (s < 1.001) { info = '100%'; lastKey = key; report(); return; } // nothing to do

    var c0 = centre(video);
    var cs = getComputedStyle(video);
    var pos = cs.position;
    var W = ew * s, H = eh * s;

    remember(video);
    setStyle(video, 'box-sizing', 'border-box');
    setStyle(video, 'flex', 'none');
    ['min-width', 'min-height'].forEach(function (p) { setStyle(video, p, '0px'); });
    ['max-width', 'max-height'].forEach(function (p) { setStyle(video, p, 'none'); });
    setStyle(video, 'width', px(W));
    setStyle(video, 'height', px(H));

    var moveX, moveY, baseX = 0, baseY = 0;
    if (pos === 'absolute' || pos === 'fixed') {
      // Keep it anchored by left/top so the size change grows it predictably.
      baseX = parseFloat(cs.left) || 0; baseY = parseFloat(cs.top) || 0;
      setStyle(video, 'right', 'auto'); setStyle(video, 'bottom', 'auto');
    } else {
      // In normal page flow: keep the space it takes up unchanged, then nudge it with relative offsets.
      if (pos !== 'relative' && pos !== 'sticky') setStyle(video, 'position', 'relative');
      if (pos === 'relative') { baseX = parseFloat(cs.left) || 0; baseY = parseFloat(cs.top) || 0; }
      setStyle(video, 'margin-right', 'calc(' + (cs.marginRight || '0px') + ' - ' + px(W - ew) + ')');
      setStyle(video, 'margin-bottom', 'calc(' + (cs.marginBottom || '0px') + ' - ' + px(H - eh) + ')');
    }
    // The top-left corner stays put while the size grows, so shifting back by half the growth
    // re-centres it. Then, only if the page's own measurements look trustworthy, fine-tune with them
    // (for layouts that re-centre things themselves).
    moveX = baseX - (W - ew) / 2; moveY = baseY - (H - eh) / 2;
    setStyle(video, 'left', px(moveX)); setStyle(video, 'top', px(moveY));
    var origRect = { w: ew, h: eh };
    for (var pass = 0; pass < 2; pass++) {
      var r = video.getBoundingClientRect();
      if (Math.abs(r.width - W) > 2 || Math.abs(r.height - H) > 2 || Math.abs(origRect.w - ew) > 2) break;
      var dx = c0[0] - (r.left + r.width / 2), dy = c0[1] - (r.top + r.height / 2);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
      moveX += dx; moveY += dy;
      setStyle(video, 'left', px(moveX)); setStyle(video, 'top', px(moveY));
    }

    // Players inside a page: hide what spills outside the player.
    var big = area.w >= innerWidth * 0.9 || area.h >= innerHeight * 0.9;
    if (!big) {
      var ix = Math.max(0, (W - area.w) / 2), iy = Math.max(0, (H - area.h) / 2);
      setStyle(video, 'clip-path', 'inset(' + px(iy) + ' ' + px(ix) + ')');
    }
    original.width = video.style.getPropertyValue('width');
    lastKey = key;
    var newInfo = Math.round(s * 100) + '%';
    if (newInfo !== info) { info = newInfo; report(); }
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; apply(); });
  }


  // Zoom (1 = 100%) needed to remove the bars of a picture with aspect ratio `cr`, from geometry `g`.
  function zoomFor(cr, g) {
    g = g || geom;
    var dcr = cr * g.dr / g.vr, cw = g.pw, ch = g.ph;
    if (dcr > g.dr) ch = g.pw / dcr; else cw = g.ph * dcr;
    return Math.max(g.area.w / cw, g.area.h / ch, 1);
  }

  // Current layout without our changes (measured fresh while off, remembered while on).
  function currentGeom(v) {
    if (original && original.el === v) return geom;
    var ew = v.offsetWidth, eh = v.offsetHeight;
    if (!ew || !eh || !v.videoWidth) return null;
    var vr = v.videoWidth / v.videoHeight, fit = getComputedStyle(v).objectFit;
    var dr = fit === 'fill' ? ew / eh : vr, pw, ph;
    if (fit === 'fill') { pw = ew; ph = eh; }
    else if (fit === 'cover') { pw = Math.max(ew, eh * dr); ph = pw / dr; }
    else { pw = Math.min(ew, eh * dr); ph = pw / dr; }
    return { pw: pw, ph: ph, dr: dr, vr: vr, area: playerArea(v) };
  }

  // ---------- toolbar badge ----------
  function report() {
    try { api.runtime.sendMessage({ badge: state.fill ? 'ON' : '' }); } catch (e) { /* no background yet */ }
  }

  function setState(changes) {
    Object.assign(state, changes);
    try { var o = {}; o[KEY] = state; api.storage.local.set(o); } catch (e) { /* works without storage */ }
    var v = pickVideo();
    if (state.fill && v) sampleBars(v);
    lastKey = '';
    apply();
    report();
  }

  // ---------- Netflix: talk to the part of the extension that runs inside the page ----------
  var IS_NETFLIX = /(^|\.)netflix\.com$/.test(location.hostname);
  function askPage() {
    return new Promise(function (resolve) {
      if (!IS_NETFLIX || window !== window.top) { resolve(null); return; }
      var id = Math.random().toString(36).slice(2);
      function onMsg(e) {
        if (e.source !== window || typeof e.data !== 'string' || e.data.indexOf('nbm-reply:' + id + ':') !== 0) return;
        removeEventListener('message', onMsg);
        try { resolve(JSON.parse(e.data.slice(('nbm-reply:' + id + ':').length))); } catch (err) { resolve(null); }
      }
      addEventListener('message', onMsg);
      postMessage('nbm-ask:' + id, location.origin);
      setTimeout(function () { removeEventListener('message', onMsg); resolve(null); }, 400);
    });
  }

  // Basic numbers any video gives, used when the page part can't answer.
  function basicMetrics(v) {
    var q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null, ahead = null;
    for (var i = 0; i < v.buffered.length; i++) {
      var end = v.buffered.end(i) - v.currentTime;
      if (v.buffered.start(i) <= v.currentTime + 1 && end > 0) ahead = Math.max(ahead || 0, end);
    }
    return { width: v.videoWidth, height: v.videoHeight, bufferSec: ahead,
      dropped: q ? q.droppedVideoFrames : null, frames: q ? q.totalVideoFrames : null };
  }

  api.runtime.onMessage.addListener(function (msg, sender, respond) {
    var v = pickVideo();
    if (!msg || !v) return; // frames without a video stay quiet
    if (msg.cmd === 'set') {
      var c = msg.changes || {};
      // Switching on always starts at 16:9.
      if (c.fill === true && !state.fill && c.shape === undefined && c.mode === undefined) { c.mode = 'ratio'; c.shape = 16 / 9; }
      setState(c);
    }
    if (msg.cmd === 'quality') {
      try { localStorage.setItem('netflixMaxQuality', msg.on ? 'on' : 'off'); } catch (e) { /* ignore */ }
      setTimeout(function () { location.reload(); }, 50);
    }
    askPage().then(function (page) {
      var quality = true;
      try { quality = localStorage.getItem('netflixMaxQuality') !== 'off'; } catch (e) { /* default on */ }
      var g = currentGeom(v), ratioZoom = {};
      if (g) RATIOS.forEach(function (r) { ratioZoom[r.toFixed(4)] = zoomFor(r, g); });
      var now = state.fill ? (state.mode === 'zoom' ? Math.max(1, state.zoom) : (g ? zoomFor(state.shape, g) : 1)) : 1;
      respond({ state: state, zoom: info, zoomNow: now, ratioZoom: ratioZoom, netflix: IS_NETFLIX, quality: quality, basic: basicMetrics(v), page: page });
    });
    return true; // answer comes asynchronously
  });

  // + / - keys move the zoom slider by 5% (hold to keep zooming), from the centre.
  var toast = null, toastTimer = 0;
  function showZoom(z) {
    if (!toast) {
      toast = document.createElement('div');
      toast.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;' +
        'font:600 15px -apple-system,sans-serif;color:#fff;background:rgba(20,20,24,.88);padding:8px 14px;border-radius:10px;' +
        'border:1px solid rgba(255,255,255,.12);transition:opacity .2s';
    }
    var parent = document.fullscreenElement || document.webkitFullscreenElement || document.documentElement;
    if (parent.tagName === 'VIDEO') parent = document.documentElement;
    if (toast.parentNode !== parent) parent.appendChild(toast);
    toast.textContent = 'Zoom ' + Math.round(z * 100) + '%';
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.style.opacity = '0'; }, 900);
  }
  function currentZoom() {
    if (!state.fill) return 1;
    if (state.mode === 'zoom') return Math.max(1, state.zoom);
    var g = video ? currentGeom(video) : null;
    return g ? zoomFor(state.shape, g) : 1;
  }
  addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !pickVideo()) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
    var dir = (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') ? 1
      : (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') ? -1 : 0;
    if (!dir) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (dir < 0 && !state.fill) return; // nothing to zoom out of while off
    var z = Math.min(2, Math.max(1, Math.round(currentZoom() * 100 + dir * 5) / 100));
    setState({ fill: true, mode: 'zoom', zoom: z });
    showZoom(z);
  }, true);

  // Option+Shift+B turns black-bar removal on or off.
  addEventListener('keydown', function (e) {
    if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyB' && pickVideo()) {
      e.preventDefault(); e.stopImmediatePropagation();
      setState({ fill: !state.fill });
    }
  }, true);

  // ---------- keep it applied as the player changes ----------
  addEventListener('resize', schedule);
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () { setTimeout(schedule, 120); });
  });
  ['loadedmetadata', 'playing', 'resize', 'seeked'].forEach(function (t) {
    document.addEventListener(t, schedule, true);
  });
  setInterval(function () {
    if (!state.fill) return;
    if (video && !video.paused) sampleBars(video);
    schedule(); // cheap when nothing changed
  }, 1000);

  Promise.resolve()
    .then(function () { return api.storage.local.get(KEY); })
    // Every page load starts with black-bar removal off at 16:9; nothing from last time is restored.
    .then(function () { state.fill = false; state.mode = 'ratio'; state.shape = 16 / 9; state.zoom = 1; report(); })
    .catch(function () {});
})();
