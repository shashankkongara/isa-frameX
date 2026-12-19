// ISA FrameX: black-bar removal (every site) plus the bridge to the popup.
(function () {
  'use strict';
  if (window.__isaFrameX) return;
  window.__isaFrameX = true;

  var api = globalThis.browser || globalThis.chrome;
  var WIDE = 2.39;
  var KEY = 'isaframex:' + location.hostname;
  // Everything ISA FrameX may change on the video, so it can be put back exactly.
  var PROPS = ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing', 'flex',
    'position', 'left', 'top', 'right', 'bottom', 'margin-left', 'margin-top', 'margin-right', 'margin-bottom', 'clip-path', 'transition'];
  var EASE = '.42s cubic-bezier(.22,.61,.36,1)';
  var TRANSITION = ['width', 'height', 'left', 'top', 'margin-right', 'margin-bottom'].map(function (p) {
    return p + ' ' + EASE;
  }).join(', ');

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
    // Kept as the browser reads it back (it rewrites 1.00px as 1px, calc(), easing curves...).
    if (original && original.el === el) want[prop] = el.style.getPropertyValue(prop);
  }

  // What we last set on the video. Players such as YouTube's rewrite the video's inline size and position
  // whenever they lay themselves out (on hovers, clicks, controls showing), and a plain style assignment
  // replaces even an !important value. Each time that happens our values are put straight back, before
  // anything is painted, and the player's new values become what is restored when fill is switched off.
  // (Re-applying the zoom from the player's values instead made it snap back and glide up again.)
  var want = {};
  var guard = window.MutationObserver ? new MutationObserver(function () {
    if (!original || !original.started) return;
    var el = original.el, moved = false;
    Object.keys(want).forEach(function (p) {
      var v = el.style.getPropertyValue(p);
      if (v === want[p] && el.style.getPropertyPriority(p) === 'important') return;
      if (original.values[p]) {
        if (v !== original.values[p][0]) moved = true;
        original.values[p] = [v, el.style.getPropertyPriority(p)];
      }
      el.style.setProperty(p, want[p], 'important');
    });
    // New values (not the same ones written again): the player laid itself out anew, for example a moment
    // after full screen changed. Measure again from its new layout (instantly, see `relayout` in apply).
    if (moved && base) { base.lk = ''; schedule(); }
  }) : null;

  function remember(el) {
    if (original && original.el === el) return;
    restore();
    original = { el: el, values: {} };
    want = {};
    if (guard) guard.observe(el, { attributes: true, attributeFilter: ['style'] });
    PROPS.forEach(function (p) {
      original.values[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)];
    });
  }

  function restore() {
    clearTimeout(offTimer);
    if (!original) return;
    var el = original.el;
    if (guard) { guard.takeRecords(); guard.disconnect(); }
    want = {};
    PROPS.forEach(function (p) {
      var o = original.values[p];
      if (o[0]) el.style.setProperty(p, o[0], o[1]); else el.style.removeProperty(p);
    });
    if (original.box) {
      var b = original.box;
      if (b.value[0]) b.el.style.setProperty('overflow', b.value[0], b.value[1]); else b.el.style.removeProperty('overflow');
    }
    original = null;
    base = null;
  }

  // The player box hides what spills out of it, so the zoom stays inside the player while it animates.
  function clipTo(boxEl) {
    if (!original || !boxEl || original.box) return;
    var ov = getComputedStyle(boxEl).overflow;
    if (ov === 'hidden' || ov === 'clip') return;
    original.box = { el: boxEl, value: [boxEl.style.getPropertyValue('overflow'), boxEl.style.getPropertyPriority('overflow')] };
    boxEl.style.setProperty('overflow', 'hidden', 'important');
  }

  // Switching off: glide back to the page's own size, then hand the video back untouched.
  var offTimer = 0;
  function animateOff() {
    if (!original || !base || original.el !== video) { restore(); return; }
    var b = base;
    setStyle(video, 'transition', TRANSITION);
    setStyle(video, 'width', px(b.ew)); setStyle(video, 'height', px(b.eh));
    setStyle(video, 'left', px(b.pinX != null ? b.pinX : b.baseX)); setStyle(video, 'top', px(b.pinY != null ? b.pinY : b.baseY));
    if (b.flow) {
      setStyle(video, 'margin-right', b.mr); setStyle(video, 'margin-bottom', b.mb);
    }
    clearTimeout(offTimer);
    offTimer = setTimeout(function () { if (!state.fill) restore(); }, 460);
  }

  // ---------- measuring bars that are part of the picture ----------
  // Works where the browser lets pages read frames (most ordinary video). Protected streams
  // (Netflix and the like) read as unreadable or fully black, and use the chosen picture shape.
  var canvas = null;
  function sampleBars(v) {
    if (!v.videoWidth || v.readyState < 2) return;
    var src = v.currentSrc || v.src || '';
    if (!measured || measured.src !== src) measured = { src: src, ratio: null, samples: 0, minBar: 1 };
    if (measured.samples >= 12 || (v.paused && measured.pausedAt === v.currentTime)) return;
    measured.pausedAt = v.paused ? v.currentTime : null;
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
    // Detect the edge of a near-black matte even when the actual scene is very dim.
    function matte(y) {
      var bright = 0, total = 0;
      for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4, lum = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
        if (lum > 9) bright++;
        total += Math.min(lum, 20);
      }
      return bright <= 2 && total < W * 5;
    }
    function rowDark(y) {
      var sum = 0, max = 0;
      for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4, l = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
        sum += l; if (l > max) max = l;
      }
      return sum / W < 18 && max < 45;
    }
    measured.read = true;
    var a = 0, btm = 0;
    while (a < H && matte(a)) a++;
    while (btm < H && matte(H - 1 - btm)) btm++;
    var exact = Math.min(a, btm) > H * .03 && Math.abs(a - btm) <= Math.max(2, H * .012);
    var top = 0; while (top < H && rowDark(top)) top++;
    if (top >= H && !exact) return; // fully black frame (fade or protected): tells us nothing
    var bottom = 0; while (bottom < H && rowDark(H - 1 - bottom)) bottom++;
    if (exact) { top = a; bottom = btm; }
    if (Math.max(top, bottom) > H * .28) return;
    // Real bars are the same size above and below. A frame where they differ a lot is a dark scene on one side,
    // or words or a logo sitting in one bar: it says nothing, so it is skipped rather than counted as "no bars".
    if (Math.max(top, bottom) > H * 0.03 && Math.abs(top - bottom) > Math.max(3, H * 0.02)) return;
    if (top > H * 0.03 && bottom === 0) return;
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

  // Protected video (Netflix) reads as black, so its bars are measured from a picture of the tab instead: the
  // middle of the picture, row by row. Only frames whose two bars match count, and two frames must agree, so the
  // site's controls, subtitles in a bar or a dark scene can't decide it. Asked for only while the player
  // button's fill is on and the frames can't be read.
  var capBusy = false;
  function captureBars(v) {
    var src = v.currentSrc || v.src || '';
    if (capBusy || !measured || measured.src !== src || measured.cap || readable(src) || measured.read && measured.samples > 0) return;
    measured.capTries = (measured.capTries || 0) + 1;
    if (measured.capTries > 20 || document.hidden) return;
    var r = v.getBoundingClientRect(), vr = v.videoWidth / v.videoHeight, fit = getComputedStyle(v).objectFit;
    var pw = r.width, ph = r.height;
    if (fit !== 'fill' && fit !== 'cover') { if (pw / ph > vr) pw = ph * vr; else ph = pw / vr; }
    var px0 = r.left + (r.width - pw) / 2, py0 = r.top + (r.height - ph) / 2;
    var x0 = Math.max(0, px0), x1 = Math.min(innerWidth, px0 + pw), y0 = Math.max(0, py0), y1 = Math.min(innerHeight, py0 + ph);
    if (x1 - x0 < 100 || y1 - y0 < 100) return;
    var m = measured;
    capBusy = true;
    var done = function () { capBusy = false; };
    var got = function (res) {
      if (!res || !res.url || measured !== m) return done();
      var img = new Image();
      img.onerror = done;
      img.onload = function () {
        done();
        if (measured !== m || !state.fill || state.mode !== 'fill') return;
        var kx = img.naturalWidth / innerWidth, ky = img.naturalHeight / innerHeight;
        var W = 64, H = Math.max(2, Math.min(Math.round(y1 - y0), 720)), data;
        var c = document.createElement('canvas'); c.width = W; c.height = H;
        try {
          var ctx = c.getContext('2d', { willReadFrequently: true });
          // The middle 40% of the width: clear of the corner buttons and of our own.
          var sx = x0 + (x1 - x0) * 0.3, sw = (x1 - x0) * 0.4;
          ctx.drawImage(img, sx * kx, y0 * ky, sw * kx, (y1 - y0) * ky, 0, 0, W, H);
          data = ctx.getImageData(0, 0, W, H).data;
        } catch (e) { return; }
        function dark(y) {
          var sum = 0, max = 0;
          for (var x = 0; x < W; x++) {
            var i = (y * W + x) * 4, l = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
            sum += l; if (l > max) max = l;
          }
          return sum / W < 20 && max < 50;
        }
        var t = 0; while (t < H && dark(t)) t++;
        if (t >= H) return;                       // a black frame
        var b = 0; while (b < H && dark(H - 1 - b)) b++;
        // Part of the picture is outside the window while zoomed: count what is cut off as bar only when the
        // bar is still seen to continue inside.
        var offT = (y0 - py0) / ph, offB = (py0 + ph - y1) / ph, vis = (y1 - y0) / ph;
        if ((offT > 0.01 && t === 0) || (offB > 0.01 && b === 0)) return;   // can't tell from here
        var top = t ? offT + t / H * vis : 0, bottom = b ? offB + b / H * vis : 0;
        var hits = m.capHits = m.capHits || [], bar;
        if (Math.abs(top - bottom) > 0.02) {
          // Subtitles or the site's controls sit in the lower bar: the upper bar alone decides, but only after
          // four frames agree on it.
          if (!(top > 0.03 && bottom < top)) return;
          var tops = m.capTops = m.capTops || [];
          tops.push(top);
          if (tops.filter(function (h) { return Math.abs(h - top) < 0.008; }).length < 4) return;
          hits.push(top);
        }
        bar = hits.length && Math.abs(top - bottom) > 0.02 ? top : Math.min(top, bottom);
        var agree = hits.some(function (h) { return Math.abs(h - bar) < 0.012; });
        hits.push(bar);
        if (!agree || bar > .28) return;
        m.cap = true; m.samples = 99; m.minBar = bar;
        m.ratio = bar > 0.03 ? vr / (1 - 2 * (bar + 0.002)) : null;
        lastKey = ''; schedule();
      };
      img.src = res.url;
    };
    try {
      var p = api.runtime.sendMessage({ isa: 'shot' }, function (res) { void api.runtime.lastError; if (!p || !p.then) got(res); });
      if (p && p.then) p.then(got, done);
    } catch (e) { done(); }
  }

  // ---------- geometry ----------
  // Only ever enlarges the video around its own centre (no moving it), using layout sizes that
  // our own zoom can't change. The picture can therefore never drift off to a corner.
  var info = '';

  function centre(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }

  // Where the video's centre belongs right now: kept relative to the player box (or the video's parent), not
  // the window, so scrolling the page (YouTube's watch page scrolls) can't push the picture off-centre.
  function home(b) {
    var ref = b.ref && b.ref.isConnected ? centre(b.ref) : [0, 0];
    return [ref[0] + b.c0[0], ref[1] + b.c0[1]];
  }
  function keepScroll() {
    if (!original || !original.started || !base || !base.scrolls) return;
    base.scrolls.forEach(function (x) {
      if (x[0].scrollTop !== x[1]) x[0].scrollTop = x[1];
      if (x[0].scrollLeft !== x[2]) x[0].scrollLeft = x[2];
    });
  }
  document.addEventListener('scroll', function (e) {
    if (e.target !== document && base && base.scrolls && base.scrolls.some(function (x) { return x[0] === e.target; })) keepScroll();
  }, true);
  var boxWatch = window.ResizeObserver ? new ResizeObserver(function () {
    if (state.fill && base && (boxSize(base) !== base.box || base.fs !== isFull())) apply();
  }) : null;
  function isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function boxSize(b) { return b.ref ? b.ref.clientWidth + 'x' + b.ref.clientHeight : ''; }

  // The player area to cover: the video's own box, or a larger box around it (the player) when that
  // box is centred on the video and no bigger than the window.
  function playerArea(v) {
    var area = { w: v.offsetWidth, h: v.offsetHeight, el: null };
    var c = centre(v), el = v.parentElement, steps = 0;
    var maxW = innerWidth + 2, maxH = innerHeight + 2;
    while (el && el !== document.body && el !== document.documentElement && steps++ < 10) {
      var w = el.clientWidth, h = el.clientHeight;
      if (w >= area.w - 1 && h >= area.h - 1 && w <= maxW && h <= maxH) {
        var ec = centre(el);
        if (Math.abs(ec[0] - c[0]) <= Math.max(4, w * 0.02) && Math.abs(ec[1] - c[1]) <= Math.max(4, h * 0.02)) {
          area = { w: w, h: h, el: el };
        }
      }
      // Nothing outside the full screen element is on screen: never measure against a box around it.
      if (el === (document.fullscreenElement || document.webkitFullscreenElement)) break;
      el = el.parentElement;
    }
    return area;
  }

  // Safari draws protected video (Netflix) on a separate layer that mis-places CSS transforms, so
  // ISA FrameX never uses one: it makes the video element itself bigger and re-centres it with plain
  // layout (size + relative/absolute offsets), which every browser's video layer follows correctly.
  var lastKey = '';

  function px(n) { return n.toFixed(2) + 'px'; }

  // Layout measured before we changed anything, reused between zoom steps so each step can glide from
  // the current size instead of snapping back to 100% first.
  var base = null, offPending = false, fillLock = null, userChange = false;

  function layoutKey(v) {
    var p = v.parentElement;
    return [v.videoWidth, v.videoHeight, innerWidth, innerHeight, p ? p.clientWidth + 'x' + p.clientHeight : '',
      !!(document.fullscreenElement || document.webkitFullscreenElement)].join('|');
  }

  function measureBase(v, cr, lk, prevBox) {
    restore();                         // the page's own layout (instant, nothing painted in between)
    var ew = v.offsetWidth, eh = v.offsetHeight;
    if (!ew || !eh) return null;
    var vr = v.videoWidth / v.videoHeight, cs = getComputedStyle(v), fit = cs.objectFit;
    var area = playerArea(v), c0 = centre(v);
    // Re-measuring after a layout change (full screen in or out): the player box has its new size this frame, but
    // the site may only fit the video into it a few frames later (YouTube does). Use the same box as before, and
    // if the video doesn't fit it yet, measure as if it did (fitted and centred, as the site will put it), so the
    // zoom is right straight away instead of waiting, or briefly switching off.
    // In full screen the box to cover is the full screen element. A box around it (YouTube wraps its player in
    // several of the same size) keeps its window size while the player is full screen: measuring against that one
    // left the picture at its window size and place on a full screen.
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (prevBox && fsEl && prevBox !== fsEl && prevBox.contains(fsEl)) prevBox = fsEl.contains(v) ? fsEl : null;
    if (prevBox && prevBox.isConnected && prevBox.contains(v)) {
      area = { w: prevBox.clientWidth, h: prevBox.clientHeight, el: prevBox };
      if (area.w && area.h && Math.abs(ew - area.w) > 2 && Math.abs(eh - area.h) > 2) {
        ew = Math.min(area.w, area.h * vr); eh = ew / vr;
        c0 = centre(prevBox);
      }
    }
    var dr = fit === 'fill' ? ew / eh : vr, pw, ph;
    if (fit === 'fill') { pw = ew; ph = eh; }
    else if (fit === 'cover') { pw = Math.max(ew, eh * dr); ph = pw / dr; }
    else { pw = Math.min(ew, eh * dr); ph = pw / dr; }
    var pos = cs.position, flow = !(pos === 'absolute' || pos === 'fixed');
    var b = { el: v, lk: lk, ew: ew, eh: eh, c0: c0, pos: pos, flow: flow,
      baseX: (pos === 'absolute' || pos === 'fixed' || pos === 'relative') ? (parseFloat(cs.left) || 0) : 0,
      baseY: (pos === 'absolute' || pos === 'fixed' || pos === 'relative') ? (parseFloat(cs.top) || 0) : 0,
      ml: cs.marginLeft || '0px', mt: cs.marginTop || '0px',
      mr: cs.marginRight || '0px', mb: cs.marginBottom || '0px', area: area };
    b.ref = b.area.el || v.parentElement;
    // The player box hides what spills out of it (overflow: hidden), but a box like that can still be scrolled
    // by script, focus or scrollIntoView. With the enlarged video spilling out, YouTube's player got scrolled
    // when leaving full screen and the picture moved up. Remember where each box was scrolled to, and keep it there.
    b.scrolls = [];
    for (var se = v.parentElement; se; se = se.parentElement) {
      b.scrolls.push([se, se.scrollTop, se.scrollLeft]);
      if (se === b.area.el || !b.area.el || b.scrolls.length > 12) break;
    }
    if (b.ref) { var rc = centre(b.ref); b.c0 = [b.c0[0] - rc[0], b.c0[1] - rc[1]]; }
    b.box = boxSize(b);
    // Hear about the player box changing size (full screen in or out) in the same frame, before it is painted,
    // rather than a few frames later from the window's resize event.
    // Every box from the video up to the measured one is watched: in full screen it is the player itself that
    // changes size, while a box around it keeps its window size.
    b.fs = isFull();
    if (boxWatch) {
      boxWatch.disconnect();
      for (var we = v.parentElement, wn = 0; we && wn < 12; we = we.parentElement, wn++) { boxWatch.observe(we); if (we === b.ref) break; }
    }
    geom = { pw: pw, ph: ph, dr: dr, vr: vr, area: b.area };
    return b;
  }

  function apply() {
    var v = pickVideo();
    if (v !== video) { restore(); video = v; lastKey = ''; }
    if (!video || !video.videoWidth) { restore(); lastKey = ''; info = ''; return; }
    if (!state.fill) {
      // Glide back once, then let go of the video.
      userChange = false;
      if (original && original.el === video && !offPending) { offPending = true; animateOff(); }
      else if (!original) offPending = false;
      lastKey = ''; info = '';
      return;
    }
    offPending = false;
    clearTimeout(offTimer);

    var src = video.currentSrc || video.src || '';
    var cr = video.videoWidth / video.videoHeight;
    if (measured && measured.ratio && measured.src === src) cr = measured.ratio;
    // Picture can't be measured (Netflix): use the aspect ratio chosen in the popup.
    if (state.mode === 'ratio' && !readable(src) && state.shape > 0) cr = state.shape;
    var lk = layoutKey(video);
    // The player button's zoom is worked out once and then stays put until the layout changes (window size,
    // full screen, player size): later frame samples must not keep nudging it.
    // ...except once: when the picture's own bars are found after the button was pressed (it was paused on a dark
    // frame, or the video is protected and is measured from the tab), the zoom moves on to the real edges.
    var mk = measured && measured.ratio && measured.src === src ? measured.ratio.toFixed(2) : '';
    var key = [state.mode, state.zoom, state.shape, state.mode === 'fill' ? mk : cr.toFixed(4), lk].join('|');
    if (key === lastKey && original && original.el === video && video.style.getPropertyValue('width') === original.width) return;

    // Same layout as before: keep our current size and glide to the new one. New layout: measure afresh.
    keepScroll();
    var fresh = !(base && base.el === video && base.lk === lk && original && original.el === video && boxSize(base) === base.box);
    // Already zoomed and only the layout changed (full screen in or out, window or player resized): go straight to
    // the new size in the same frame. Measuring restores the page's own size for an instant; gliding up from there
    // showed the picture shrink back and zoom in again on every full screen change.
    var relayout = fresh && !userChange && !!(original && original.el === video && original.started);
    userChange = false;
    if (fresh) { base = measureBase(video, cr, lk, relayout && base && base.area.el); if (!base) return; }
    var b = base, area = b.area;
    var s;
    if (state.mode === 'fill') {
      // Kept for the same window, full screen state and player size, also when YouTube plays the next video
      // (or a different resolution) in the same player.
      var view = [innerWidth, innerHeight, !!(document.fullscreenElement || document.webkitFullscreenElement),
        Math.round(area.w) + 'x' + Math.round(area.h)].join('|');
      if (!fillLock || fillLock.view !== view || (mk && mk !== fillLock.mk)) fillLock = { view: view, mk: mk, s: fillZoom(geom, src) };
      s = fillLock.s;
    } else s = state.mode === 'zoom' ? Math.max(1, state.zoom) : zoomFor(cr);
    if (!isFinite(s) || s > 4) { info = 'skipped'; lastKey = key; return; }
    if (s < 1.001) {                     // nothing to zoom: go back to the page's own size
      if (original) { offPending = true; animateOff(); }
      info = '100%'; lastKey = key; report(); return;
    }
    var W = b.ew * s, H = b.eh * s;
    var big = area.w >= innerWidth * 0.9 && area.h >= innerHeight * 0.9;

    remember(video);
    if (!original.started) {
      // First frame of the zoom: pin the video exactly where the page put it (however the site centred it:
      // offsets, auto margins, flexbox or transforms), with no transition, so the glide starts from there.
      original.started = true;
      setStyle(video, 'transition', 'none');
      setStyle(video, 'box-sizing', 'border-box');
      setStyle(video, 'flex', 'none');
      ['min-width', 'min-height'].forEach(function (p) { setStyle(video, p, '0px'); });
      ['max-width', 'max-height'].forEach(function (p) { setStyle(video, p, 'none'); });
      setStyle(video, 'width', px(b.ew)); setStyle(video, 'height', px(b.eh));
      setStyle(video, 'margin-left', b.ml); setStyle(video, 'margin-top', b.mt);
      setStyle(video, 'margin-right', b.mr); setStyle(video, 'margin-bottom', b.mb);
      if (b.flow) { if (b.pos !== 'relative' && b.pos !== 'sticky') setStyle(video, 'position', 'relative'); }
      else { setStyle(video, 'right', 'auto'); setStyle(video, 'bottom', 'auto'); }
      setStyle(video, 'left', px(b.baseX)); setStyle(video, 'top', px(b.baseY));
      // Pinning can move a video the site centred with auto margins or insets: measure and put it back.
      var pr = video.getBoundingClientRect(), hc = home(b);
      b.pinX = b.baseX + (hc[0] - (pr.left + pr.width / 2));
      b.pinY = b.baseY + (hc[1] - (pr.top + pr.height / 2));
      setStyle(video, 'left', px(b.pinX)); setStyle(video, 'top', px(b.pinY));
      if (!big) {
        if (area.el) clipTo(area.el);
        else setStyle(video, 'clip-path', 'inset(0px 0px)');
      }
      void video.offsetWidth;            // commit the starting point before the transition begins
    }
    glideTo(W, H, relayout);
    if (!big && !area.el) {
      // No player box to hide the overflow (rare): clip the video itself.
      var ix = Math.max(0, (W - area.w) / 2), iy = Math.max(0, (H - area.h) / 2);
      setStyle(video, 'clip-path', 'inset(' + px(iy) + ' ' + px(ix) + ')');
    }
    original.width = video.style.getPropertyValue('width');
    lastKey = key;
    var newInfo = Math.round(s * 100) + '%';
    if (newInfo !== info) { info = newInfo; report(); }
  }

  // Glide to size W x H with the centre exactly where it started. The end position is found by trying it
  // out first (no transition, nothing painted in between), so it is right for any layout or transform.
  function flowMargins(W, H) {
    if (!base.flow) return;
    // In normal page flow: keep the space the video takes up unchanged.
    setStyle(video, 'margin-right', 'calc(' + base.mr + ' - ' + px(W - base.ew) + ')');
    setStyle(video, 'margin-bottom', 'calc(' + base.mb + ' - ' + px(H - base.eh) + ')');
  }
  function glideTo(W, H, instant) {
    var b = base, cs = getComputedStyle(video);
    // Where the video is right now (part-way through an earlier glide, if one is running).
    var now = { w: cs.width, h: cs.height, l: cs.left, t: cs.top, mr: cs.marginRight, mb: cs.marginBottom };
    setStyle(video, 'transition', 'none');
    setStyle(video, 'width', px(W)); setStyle(video, 'height', px(H)); flowMargins(W, H);
    var gx = b.pinX - (W - b.ew) / 2, gy = b.pinY - (H - b.eh) / 2;
    setStyle(video, 'left', px(gx)); setStyle(video, 'top', px(gy));
    var r = video.getBoundingClientRect(), hc = home(b);
    gx += hc[0] - (r.left + r.width / 2); gy += hc[1] - (r.top + r.height / 2);
    // Back to where it is now, then glide to the end.
    setStyle(video, 'width', now.w); setStyle(video, 'height', now.h);
    setStyle(video, 'left', now.l); setStyle(video, 'top', now.t);
    if (b.flow) { setStyle(video, 'margin-right', now.mr); setStyle(video, 'margin-bottom', now.mb); }
    if (instant) {
      setStyle(video, 'width', px(W)); setStyle(video, 'height', px(H)); flowMargins(W, H);
      setStyle(video, 'left', px(gx)); setStyle(video, 'top', px(gy));
      void video.offsetWidth;
      var el = video;   // later zoom changes glide again
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        if (original && original.el === el && state.fill) setStyle(el, 'transition', TRANSITION);
      }); });
      return;
    }
    void video.offsetWidth;
    setStyle(video, 'transition', TRANSITION);
    setStyle(video, 'width', px(W)); setStyle(video, 'height', px(H)); flowMargins(W, H);
    setStyle(video, 'left', px(gx)); setStyle(video, 'top', px(gy));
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

  // Auto fill (the player button): cover the player box as it is right now, which is the window, or the screen
  // in full screen. If the video already matches it but the picture can't be read (Netflix and other protected
  // video), the black bars must be part of the film itself, so crop to the usual 2.39:1 widescreen shape.
  function fillZoom(g, src) {
    if (!g) return 1;
    var cr = g.vr;
    if (measured && measured.ratio && measured.src === src) cr = measured.ratio;
    var z = zoomFor(cr, g);
    // Not on YouTube: its video is readable, it just hasn't been sampled yet right after a new video starts,
    // and guessing 2.39 there made the zoom jump up when the next video began.
    if (z < 1.01 && !readable(src) && SITE !== 'youtube' && !(measured && measured.cap && measured.src === src)) z = zoomFor(2.39, g);
    return z;
  }
  function zoomNow(g) {
    if (!state.fill) return 1;
    if (state.mode === 'zoom') return Math.max(1, state.zoom);
    if (!g) return 1;
    return state.mode === 'fill' ? fillZoom(g, video ? (video.currentSrc || video.src || '') : '') : zoomFor(state.shape, g);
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
    updateButton();
    try { api.runtime.sendMessage({ badge: state.fill ? 'ON' : '' }); } catch (e) { /* no background yet */ }
  }

  function setState(changes) {
    Object.assign(state, changes);
    fillLock = null;
    userChange = true;
    try { var o = {}; o[KEY] = state; api.storage.local.set(o); } catch (e) { /* works without storage */ }
    var v = pickVideo();
    if (changes.fill && state.mode === 'fill') measured = null; // measure the current shot on a fresh click
    if (state.fill && v) sampleBars(v);
    lastKey = '';
    apply();
    report();
  }

  // ---------- Netflix: talk to the part of the extension that runs inside the page ----------
  var IS_NETFLIX = /(^|\.)netflix\.com$/.test(location.hostname);
  var IS_YOUTUBE = /(^|\.)youtube\.com$/.test(location.hostname);
  var SITE = IS_NETFLIX ? 'netflix' : IS_YOUTUBE ? 'youtube' : 'other';
  function askPage() {
    return new Promise(function (resolve) {
      if (SITE === 'other' || window !== window.top) { resolve(null); return; }
      var id = Math.random().toString(36).slice(2);
      function onMsg(e) {
        if (e.source !== window || typeof e.data !== 'string' || e.data.indexOf('isa-reply:' + id + ':') !== 0) return;
        removeEventListener('message', onMsg);
        try { resolve(JSON.parse(e.data.slice(('isa-reply:' + id + ':').length))); } catch (err) { resolve(null); }
      }
      addEventListener('message', onMsg);
      postMessage('isa-ask:' + id, location.origin);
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
    if (msg.isaPanel || msg.isa) return; // Isa's own messages are answered by its panel
    if (msg.cmd === 'set') {
      var c = msg.changes || {};
      // Switching on always starts at 16:9.
      if (c.fill === true && !state.fill && c.shape === undefined && c.mode === undefined) { c.mode = 'ratio'; c.shape = 16 / 9; }
      setState(c);
    }
    if (msg.cmd === 'quality') {
      try { localStorage.setItem('isaFrameXQuality', msg.on ? 'on' : 'off'); } catch (e) { /* ignore */ }
      setTimeout(function () { location.reload(); }, 50);
    }
    // Isa only needs the fill state: asking the page would open Netflix's stats panel, which only the popup needs.
    (msg.light ? Promise.resolve(null) : askPage()).then(function (page) {
      var quality = true;
      try { quality = localStorage.getItem('isaFrameXQuality') !== 'off'; } catch (e) { /* default on */ }
      var g = currentGeom(v), ratioZoom = {};
      if (g) RATIOS.forEach(function (r) { ratioZoom[r.toFixed(4)] = zoomFor(r, g); });
      var now = zoomNow(g);
      respond({ state: state, zoom: info, zoomNow: now, ratioZoom: ratioZoom, site: SITE, host: location.hostname, netflix: SITE !== 'other', quality: quality, basic: basicMetrics(v), page: page });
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
    toast.textContent = 'ISA FrameX GPT · ' + Math.round(z * 100) + '%';
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.style.opacity = '0'; }, 900);
  }
  function currentZoom() {
    if (!state.fill) return 1;
    return zoomNow(video ? currentGeom(video) : null);
  }
  addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !pickVideo()) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
    var dir = (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') ? 1
      : (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') ? -1 : 0;
    if (!dir) return;
    e.preventDefault(); e.stopImmediatePropagation();
    stepZoom(dir);
  }, true);

  // One 5% step from the centre. Zooming in switches black-bar removal on; zooming out while off does nothing.
  function stepZoom(dir) {
    if (dir < 0 && !state.fill) return;
    var z = Math.min(2, Math.max(1, Math.round(currentZoom() * 100 + dir * 5) / 100));
    setState({ fill: true, mode: 'zoom', zoom: z });
    showZoom(z);
  }

  // ---------- ISA FrameX button inside the video player ----------
  // Sits in the site's own control bar on YouTube and Netflix, and floats over the video everywhere else.
  // Click: fill the player (or switch off). Scroll on it: zoom 5% per step from the centre.
  // Built from DOM nodes, never HTML strings: sites such as YouTube block HTML strings (Trusted Types).
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function makeIcon() {
    var svg = svgEl('svg', { viewBox: '0 0 24 24', width: '24', height: '24', 'aria-hidden': 'true', focusable: 'false' });
    svg.appendChild(svgEl('rect', { x: '2', y: '4.5', width: '20', height: '15', rx: '2.5', fill: 'none',
      stroke: 'currentColor', 'stroke-width': '2' }));
    svg.appendChild(svgEl('rect', { 'class': 'isa-pic', x: '5', y: '7.5', width: '14', height: '9', rx: '1', fill: 'currentColor' }));
    return svg;
  }
  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text) n.textContent = text;
    return n;
  }
  var btn = null, tip = null, floating = false, floatTimer = 0, wheelAcc = 0, spacerEl = null;
  // The site's own hover look: classes it adds to its buttons (and their boxes) while hovered, learned by
  // watching the full screen button, and given to ours while it is hovered. Hover styles the site writes as
  // plain :hover rules reach ours anyway, because ours carries the same classes.
  var rest = null, hoverAdd = [], wrapHoverAdd = [], btnHovered = false;
  function classDiff(now, before) {
    var b = String(before || '').split(/\s+/);
    return String(now || '').split(/\s+/).filter(function (c) { return c && b.indexOf(c) === -1 && c.indexOf('isa-') !== 0; });
  }
  function learnHover(ref, wrap) {
    if (ref.__isaHoverWatch) return;
    ref.__isaHoverWatch = true;
    ref.addEventListener('mouseenter', function () {
      setTimeout(function () {
        if (!rest || rest.ref !== ref || !ref.matches(':hover')) return;
        hoverAdd = classDiff(ref.className, rest.cls);
        wrapHoverAdd = wrap ? classDiff(wrap.className, rest.wrapCls) : [];
        // The Isa button sits beside ours and wears the same hover look.
        if (btn) { btn.setAttribute('data-isa-hover', hoverAdd.join(' ')); btn.setAttribute('data-isa-wrap-hover', wrapHoverAdd.join(' ')); }
      }, 80);
    });
  }
  function setOwnHover(on) {
    btnHovered = on;
    if (!btn) return;
    hoverAdd.forEach(function (c) { btn.classList.toggle(c, on); });
    var h = btn.parentElement && btn.parentElement.classList.contains('isa-framex-wrap') ? btn.parentElement : null;
    if (h) wrapHoverAdd.forEach(function (c) { h.classList.toggle(c, on); });
  }

  function makeButton() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'isa-framex-btn';
    b.setAttribute('aria-label', 'ISA FrameX GPT');
    b.appendChild(makeIcon());
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      setState(state.fill ? { fill: false } : { fill: true, mode: 'fill' });
      if (state.fill) showZoom(currentZoom());
      showTip();
    }, true);
    ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick'].forEach(function (t) {
      b.addEventListener(t, function (e) { e.stopPropagation(); }, true);
    });
    b.addEventListener('wheel', function (e) {
      e.preventDefault(); e.stopPropagation();
      // Trackpads send many small deltas (grouped until they add up); a fast mouse flick sends one large
      // delta, worth up to 4 steps of 5%.
      var d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      wheelAcc += d;
      if (Math.abs(wheelAcc) < 30) return;
      var steps = Math.max(1, Math.min(4, Math.floor(Math.abs(wheelAcc) / 100)));
      for (var i = 0; i < steps; i++) stepZoom(wheelAcc < 0 ? 1 : -1);
      wheelAcc = 0;
      showTip();
    }, { passive: false });
    b.addEventListener('mouseenter', function () { setOwnHover(true); showTip(); });
    b.addEventListener('mouseleave', function () { setOwnHover(false); hideTip(); });
    return b;
  }

  function showTip() {
    if (!btn || !btn.isConnected) return;
    if (!tip) {
      tip = document.createElement('div');
      tip.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;transform:translate(-50%,-100%);' +
        'font:600 13px -apple-system,BlinkMacSystemFont,sans-serif;color:#fff;background:rgba(18,18,22,.94);' +
        'border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:8px 10px;text-align:center;white-space:nowrap;' +
        'box-shadow:0 6px 20px rgba(0,0,0,.4)';
    }
    var parent = document.fullscreenElement || document.webkitFullscreenElement || document.documentElement;
    if (parent.tagName === 'VIDEO') parent = document.documentElement;
    if (tip.parentNode !== parent) parent.appendChild(tip);
    var on = state.fill;
    while (tip.firstChild) tip.removeChild(tip.firstChild);
    var title = el('div', '', 'ISA FrameX GPT');
    if (on) title.appendChild(el('span', 'color:#c4b5fd;margin-left:6px', Math.round(currentZoom() * 100) + '%'));
    var chips = el('div', 'display:flex;gap:6px;margin-top:6px;font-weight:500;font-size:11.5px;color:#d4d4d8');
    var chip = 'border:1px solid #3f3f46;border-radius:6px;padding:2px 7px';
    chips.appendChild(el('span', chip, on ? 'Click off' : 'Click fill'));
    chips.appendChild(el('span', chip, 'Scroll zoom'));
    tip.appendChild(title); tip.appendChild(chips);
    var r = btn.getBoundingClientRect();
    tip.style.left = (r.left + r.width / 2) + 'px';
    tip.style.top = (r.top - 8) + 'px';
    tip.style.display = '';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  function updateButton() {
    if (!btn) return;
    btn.classList.toggle('isa-on', !!state.fill);
    btn.setAttribute('aria-pressed', state.fill ? 'true' : 'false');
    if (tip && tip.style.display !== 'none' && btn.matches(':hover')) showTip();
  }

  function addStyles() {
    if (document.getElementById('isa-framex-style')) return;
    var st = document.createElement('style');
    st.id = 'isa-framex-style';
    st.textContent =
      '.isa-framex-btn{color:#fff;cursor:pointer;background:none;border:0;margin:0;opacity:.95}' +
      '.isa-framex-btn:hover{opacity:1}.isa-framex-btn svg{pointer-events:none;overflow:visible}' +
      '.isa-framex-btn .isa-pic{transform-box:fill-box;transform-origin:center;transform:scale(.55,.5);' +
      'transition:transform .42s cubic-bezier(.22,.61,.36,1)}' +
      '.isa-framex-btn.isa-on .isa-pic{transform:scale(1)}' +
      '.isa-framex-btn.isa-on{color:#c4b5fd}' +
      '.isa-framex-float{position:fixed;z-index:2147483646;width:40px;height:40px;border-radius:10px;padding:8px;' +
      'display:flex;align-items:center;justify-content:center;' +
      'background:rgba(18,18,22,.72);border:1px solid rgba(255,255,255,.15);transition:opacity .2s;backdrop-filter:blur(6px)}' +
      '.isa-framex-float svg{width:22px;height:22px}';
    (document.head || document.documentElement).appendChild(st);
  }

  // Where the button belongs on this page right now.
  // Where the button belongs on this page right now: just before the site's own full screen button,
  // copying that button's box (and on Netflix the spacer between buttons) so the row stays evenly spaced.
  function slot() {
    var yt = document.querySelector('.ytp-right-controls-right') || document.querySelector('.ytp-right-controls');
    if (yt) {
      // Ours copies the full screen button's classes, so never pick ours as the full screen button.
      var fsb = yt.querySelector('.ytp-fullscreen-button:not(.isa-framex-btn)');
      return { parent: fsb && fsb.parentNode ? fsb.parentNode : yt, before: fsb || null, ref: fsb, cls: 'ytp-button' };
    }
    var nf = document.querySelector('[data-uia="control-fullscreen-enter"],[data-uia="control-fullscreen-exit"]');
    if (nf) {
      var wrap = nf;   // Netflix wraps each button in its own box; climb to the box that sits in the row
      while (wrap.parentElement && wrap.parentElement.children.length === 1) wrap = wrap.parentElement;
      var prev = wrap.previousElementSibling;
      while (prev && prev.classList && prev.classList.contains('isa-framex-part')) prev = prev.previousElementSibling;
      var spacer = prev && !prev.querySelector('button') && prev.getBoundingClientRect().width > 0 ? prev : null;
      return { parent: wrap.parentElement, before: wrap, ref: nf, cls: nf.className, wrap: wrap !== nf ? wrap : null, spacer: spacer };
    }
    return null;
  }

  function placeButton() {
    var v = pickVideo();
    if (!v || v.offsetWidth < 300) { if (btn && floating) btn.style.display = 'none'; return; }
    addStyles();
    if (!btn) btn = makeButton();
    var s = slot();
    // Netflix and YouTube take their control bar away while the controls are hidden. The button goes with
    // it and comes back with it: it never floats there, which would flash a second button on screen.
    if (!(s && s.parent) && SITE !== 'other') return;
    if (s && s.parent) {
      floating = false;
      // Copy the full screen button only while it is at rest: Netflix enlarges a button while it is hovered
      // or pressed, and copying that moment would leave ours enlarged.
      var resting = !s.ref || !(s.ref.matches(':hover') || s.ref.matches(':active') ||
        (s.wrap && s.wrap.matches(':hover')));
      if (s.ref) learnHover(s.ref, s.wrap);
      if (resting || !btn.isConnected) {
        if (s.ref) rest = { ref: s.ref, cls: classDiff(s.ref.className, '').join(' '), wrapCls: s.wrap ? classDiff(s.wrap.className, '').join(' ') : '' };
        btn.style.cssText = '';
        btn.className = (rest && rest.ref === s.ref ? rest.cls : s.cls) + ' isa-framex-btn' + (state.fill ? ' isa-on' : '');
        if (btnHovered) hoverAdd.forEach(function (c) { btn.classList.add(c); });
        if (s.ref) {
          // Same box as the full screen button (its layout size, which hover scaling doesn't change).
          var rs = getComputedStyle(s.ref), icon = s.ref.querySelector('svg');
          if (s.ref.offsetWidth) { btn.style.width = s.ref.offsetWidth + 'px'; btn.style.height = s.ref.offsetHeight + 'px'; }
          btn.style.padding = rs.padding;
          btn.style.display = rs.display === 'none' ? 'inline-block' : rs.display;
          btn.style.alignItems = rs.alignItems; btn.style.justifyContent = rs.justifyContent;
          btn.style.verticalAlign = rs.verticalAlign;
          var mine = btn.querySelector('svg');
          if (icon && mine) {
            // The icon's own size before any scaling the site applies to all its icons, which then scales ours too.
            var is = getComputedStyle(icon);
            if (parseFloat(is.width)) { mine.style.width = is.width; mine.style.height = is.height; }
            mine.style.display = is.display; mine.style.margin = is.margin; mine.style.verticalAlign = is.verticalAlign;
          }
        }
      }
      var node = btn;
      if (s.wrap) {
        var holder = btn.parentElement && btn.parentElement.classList.contains('isa-framex-wrap') ? btn.parentElement : document.createElement('div');
        if (resting || !holder.className) {
          holder.className = (rest && rest.wrapCls ? rest.wrapCls : s.wrap.className) + ' isa-framex-wrap isa-framex-part';
          if (btnHovered) wrapHoverAdd.forEach(function (c) { holder.classList.add(c); });
        }
        holder.style.cssText = s.wrap.style.cssText;
        if (btn.parentElement !== holder) holder.appendChild(btn);
        node = holder;
      }
      var gap = null;
      if (s.spacer) {
        gap = spacerEl && spacerEl.isConnected ? spacerEl : (spacerEl = s.spacer.cloneNode(true));
        gap.classList.add('isa-framex-part');
      }
      // Order in the row: ... [their spacer] [ISA FrameX] [copied spacer] [full screen]
      var after = gap || s.before;
      if (gap && (gap.parentNode !== s.parent || gap.nextSibling !== s.before)) s.parent.insertBefore(gap, s.before);
      if (node.parentNode !== s.parent || node.nextSibling !== after) s.parent.insertBefore(node, after);
      return;
    }
    // Any other player: a small button floating over the video's top-right corner while the mouse moves.
    if (!floating) {
      floating = true;
      if (spacerEl && spacerEl.parentNode) spacerEl.parentNode.removeChild(spacerEl);
      if (btn.parentElement && btn.parentElement.classList.contains('isa-framex-wrap')) {
        var h = btn.parentElement; if (h.parentNode) h.parentNode.removeChild(h);
      }
      btn.style.cssText = '';
      var sv = btn.querySelector('svg'); if (sv) sv.style.cssText = '';
      btn.className = 'isa-framex-btn isa-framex-float' + (state.fill ? ' isa-on' : '');
      btn.style.opacity = '0';
    }
    var parent = document.fullscreenElement || document.webkitFullscreenElement || document.documentElement;
    if (parent.tagName === 'VIDEO') parent = document.documentElement;
    if (btn.parentNode !== parent) parent.appendChild(btn);
    var r = (original && original.el === v && geom) ? null : v.getBoundingClientRect();
    var box = r || playerBox(v);
    btn.style.left = Math.round(Math.min(box.right, innerWidth) - 52) + 'px';
    btn.style.top = Math.round(Math.max(box.top, 0) + 12) + 'px';
    btn.style.display = '';
  }

  // The visible player box (the video's on-screen area before our zoom).
  function playerBox(v) {
    var el = v.parentElement || v, r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }

  addEventListener('mousemove', function (e) {
    if (!btn || !floating) return;
    var v = pickVideo(); if (!v) return;
    var r = v.getBoundingClientRect();
    var over = e.clientX >= Math.max(r.left, 0) && e.clientX <= Math.min(r.right, innerWidth) &&
      e.clientY >= Math.max(r.top, 0) && e.clientY <= Math.min(r.bottom, innerHeight);
    if (!over && e.target !== btn) return;
    btn.style.opacity = '1';
    clearTimeout(floatTimer);
    floatTimer = setTimeout(function hide() {
      if (btn.matches(':hover')) { floatTimer = setTimeout(hide, 1000); return; }
      btn.style.opacity = '0'; hideTip();
    }, 2500);
  }, true);

  setInterval(placeButton, 1000);   // sites rebuild their controls, so keep checking
  // ...and the moment the site adds its control bar back, put the button in before anything is painted.
  if (SITE !== 'other' && window.MutationObserver) {
    var placing = false;
    new MutationObserver(function () {
      if (placing) return;
      if (btn && btn.isConnected) return;            // already in place: nothing to do
      placing = true;
      try { placeButton(); } finally { placing = false; }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () {
      // A custom zoom was for the old size: going in or out of full screen fits the new one.
      if (state.fill && state.mode === 'zoom') { state.mode = 'fill'; lastKey = ''; }
      setTimeout(placeButton, 150);
    });
  });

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
    if (video && (!video.paused || (state.mode === 'fill' && !readable(video.currentSrc || video.src || '')))) {
      sampleBars(video);
      if (state.mode === 'fill' && !video.seeking) captureBars(video);
    }
    schedule(); // cheap when nothing changed
  }, 1000);

  Promise.resolve()
    .then(function () { return api.storage.local.get(KEY); })
    // Every page load starts with black-bar removal off at 16:9; nothing from last time is restored.
    .then(function () { state.fill = false; state.mode = 'ratio'; state.shape = 16 / 9; state.zoom = 1; report(); })
    .catch(function () {});
})();
