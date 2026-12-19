// ISA FrameX: runs inside the Netflix or YouTube page (where the site's own player lives).
// 1. Max quality: when the player decodes its stream list, keep only the highest-bitrate stream of each
//    format, so adaptive streaming has nothing lower to fall back to. It only removes options: it adds
//    no streams, fakes no device abilities, leaves DRM alone and sends nothing anywhere.
// 2. Playback details for the popup (what is playing, bitrate, frame rate, buffer...).
(function (root) {
  'use strict';

  function pick(o, a, b) { return o[a] !== undefined ? o[a] : o[b]; }
  function profileOf(s) { return pick(s, 'contentProfile', 'content_profile'); }
  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }
  function describe(s) {
    var fv = num(pick(s, 'framerateValue', 'framerate_value')), fs = num(pick(s, 'framerateScale', 'framerate_scale'));
    return { w: num(pick(s, 'resW', 'res_w')), h: num(pick(s, 'resH', 'res_h')), kbps: s.bitrate,
      vmaf: num(s.vmaf), fps: fv && fs ? fv / fs : null, profile: String(profileOf(s) || ''),
      channels: s.channels || null };
  }

  function topPerProfile(streams) {
    if (!Array.isArray(streams) || streams.length < 2) return streams;
    var ok = streams.every(function (s) { return s && typeof s.bitrate === 'number' && profileOf(s); });
    if (!ok) return streams; // unfamiliar shape: leave it alone
    var best = new Map();
    streams.forEach(function (s) {
      var b = best.get(profileOf(s));
      if (!b || s.bitrate > b.bitrate) best.set(profileOf(s), s);
    });
    return streams.filter(function (s) { return best.get(profileOf(s)) === s; });
  }

  function findManifests(node, depth, out) {
    if (!node || typeof node !== 'object' || depth > 8 || out.length > 4) return out;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length && i < 50; i++) findManifests(node[i], depth + 1, out);
      return out;
    }
    if (Array.isArray(node.videoTracks) || Array.isArray(node.video_tracks)) { out.push(node); return out; }
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k) && node[k] && typeof node[k] === 'object') findManifests(node[k], depth + 1, out);
    }
    return out;
  }

  // Reads (and when `lock` is true, trims) every stream list in a decoded message.
  function process(data, lock) {
    var found = findManifests(data, 0, []);
    if (!found.length) return null;
    var info = { before: 0, after: 0, video: [], audio: [], allVideo: [], locked: lock };
    found.forEach(function (m) {
      ['videoTracks', 'video_tracks', 'audioTracks', 'audio_tracks'].forEach(function (key) {
        var tracks = m[key];
        if (!Array.isArray(tracks)) return;
        var isVideo = key.indexOf('ideo') > 0;
        tracks.forEach(function (t) {
          if (!t || !Array.isArray(t.streams) || t.__nbm) return;
          var kept = lock ? topPerProfile(t.streams) : t.streams;
          info.before += t.streams.length;
          info.after += kept.length;
          if (isVideo) t.streams.forEach(function (s) { if (s && typeof s.bitrate === 'number') info.allVideo.push(describe(s)); });
          kept.forEach(function (s) { if (s && typeof s.bitrate === 'number') info[isVideo ? 'video' : 'audio'].push(describe(s)); });
          t.streams = kept;
          try { Object.defineProperty(t, '__nbm', { value: true }); } catch (e) { /* frozen */ }
        });
      });
    });
    return info.before ? info : null;
  }

  if (typeof module !== 'undefined') { module.exports = { topPerProfile: topPerProfile, process: process }; return; }

  if (root.__isaFrameXPage) return;
  root.__isaFrameXPage = true;
  if (document.documentElement) document.documentElement.setAttribute('data-isa-framex', '1');

  var lock = true;
  try { lock = localStorage.getItem('isaFrameXQuality') !== 'off'; } catch (e) { /* stays on */ }
  var list = null;  // the latest stream list
  var codecs = { video: '', audio: '' };

  var parse = JSON.parse;
  if (/(^|\.)netflix\.com$/.test(location.hostname)) JSON.parse = function (source) {
    var data = parse.apply(this, arguments);
    if (typeof source === 'string' && source.length > 2000 &&
        (source.indexOf('ideoTracks') !== -1 || source.indexOf('ideo_tracks') !== -1)) {
      try { var info = process(data, lock); if (info) list = info; } catch (e) { console.warn('[ISA FrameX]', e); }
    }
    return data;
  };

  // Which codec is actually playing: Netflix declares it when it sets up the video buffer.
  if (root.MediaSource && MediaSource.prototype.addSourceBuffer) {
    var add = MediaSource.prototype.addSourceBuffer;
    MediaSource.prototype.addSourceBuffer = function (type) {
      try { if (typeof type === 'string') codecs[type.indexOf('video') === 0 ? 'video' : 'audio'] = type; } catch (e) { /* ignore */ }
      return add.apply(this, arguments);
    };
  }

  function family(s) {
    s = String(s).toLowerCase();
    if (/dvhe|dvh1|dolby|dv-/.test(s)) return 'dv';
    if (/av01|av1/.test(s)) return 'av1';
    if (/hdr10|hdr-10/.test(s)) return 'hdr10';
    if (/hvc1|hev1|hevc/.test(s)) return 'hevc';
    if (/vp09|vp9/.test(s)) return 'vp9';
    if (/avc|h264/.test(s)) return 'h264';
    if (/ec-3|ddplus|dd-5|eac3/.test(s)) return 'ddplus';
    if (/mp4a|aac/.test(s)) return 'aac';
    return '';
  }
  var NAMES = { dv: 'HEVC · Dolby Vision', av1: 'AV1', hevc: 'HEVC', hdr10: 'HEVC · HDR10', vp9: 'VP9', h264: 'H.264', ddplus: 'Dolby DD+', aac: 'AAC' };

  function bigVideo() {
    var best = null, area = 0;
    document.querySelectorAll('video').forEach(function (v) {
      var a = v.offsetWidth * v.offsetHeight;
      if (a > area) { best = v; area = a; }
    });
    return best;
  }

  // Measured frame rate from frames shown over the last few seconds.
  var samples = [];
  setInterval(function () {
    var v = bigVideo();
    if (!v || !v.getVideoPlaybackQuality || v.paused) { samples = []; return; }
    samples.push({ t: performance.now(), f: v.getVideoPlaybackQuality().totalVideoFrames });
    if (samples.length > 4) samples.shift();
  }, 1000);

  function netflixMetrics() {
    var v = bigVideo(), out = { site: 'netflix', lock: lock, listCaught: !!list };
    if (list) {
      out.kept = list.after; out.total = list.before;
      var all = list.allVideo.slice().sort(function (a, b) { return (b.h || 0) - (a.h || 0) || b.kbps - a.kbps; });
      out.best = all[0] || null;
      out.extra = { label: 'Streams', value: list.after + ' / ' + list.before };
    }
    if (!v) return out;
    out.width = v.videoWidth; out.height = v.videoHeight;
    var vf = family(codecs.video), af = family(codecs.audio);
    out.codec = NAMES[vf] || codecs.video || null;
    out.audioCodec = NAMES[af] || codecs.audio || null;
    if (list) {
      // The playing stream: same height, and same codec when known.
      var match = list.video.filter(function (s) { return s.h === v.videoHeight && (!vf || family(s.profile) === vf || (vf === 'dv' && /dv/i.test(s.profile))); });
      if (!match.length) match = list.video.filter(function (s) { return s.h === v.videoHeight; });
      match.sort(function (a, b) { return b.kbps - a.kbps; });
      if (match[0]) { out.kbps = match[0].kbps; out.vmaf = match[0].vmaf; out.nominalFps = match[0].fps; }
      var audio = list.audio.filter(function (s) { return !af || family(s.profile) === af; })
        .sort(function (a, b) { return b.kbps - a.kbps; })[0];
      if (audio) { out.audioKbps = audio.kbps; out.channels = audio.channels; }
    }
    if (samples.length >= 2) {
      var a = samples[0], b = samples[samples.length - 1];
      if (b.t > a.t && b.f > a.f) out.fps = (b.f - a.f) / ((b.t - a.t) / 1000);
    }
    // What Netflix's own stats panel says is playing beats anything worked out above.
    var ps = null;
    try { ps = netflixPanelStats(); } catch (e) { /* no panel: keep what we have */ }
    if (ps) {
      out.kbps = ps.kbps; out.audioKbps = ps.audioKbps;
      if (ps.vmaf) out.vmaf = ps.vmaf;
      if (ps.fps) out.nominalFps = ps.fps;
      if (ps.width) { out.width = ps.width; out.height = ps.height; }
      if (ps.channels) out.channels = ps.channels;
      if (ps.videoCodec && !out.codec) out.codec = NAMES[family(ps.videoCodec)] || null;
      if (ps.audioCodec && !out.audioCodec) out.audioCodec = NAMES[family(ps.audioCodec)] || (/opus/i.test(ps.audioCodec) ? 'Opus' : null);
      out.panel = true;
    }
    if (!list) out.extra = { label: 'Streams', value: ps ? 'reload to lock' : '–' };
    return out;
  }

  // ---------- Netflix: its own playback stats panel ----------
  // Netflix's player has a stats panel (Control+Option+Shift+D) that reports what is actually playing:
  // bitrate, VMAF, frame rate, codecs. While the popup is open, ISA FrameX opens it, keeps it invisible,
  // reads it, and closes it again a few seconds after the popup closes. This works even when the stream
  // list was loaded before ISA FrameX (for example when Netflix reuses it after navigating within the site).
  var IS_NETFLIX = /(^|\.)netflix\.com$/.test(location.hostname);
  var statsOpenedByUs = false, statsHidden = [], lastAsk = 0, statsCache = null;
  var STATS_TEXT = /Playing bitrate \(a\/v\)/;

  function statsKey() {
    var o = { key: 'D', code: 'KeyD', keyCode: 68, which: 68, ctrlKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true };
    // Never into Isa's panel: its key guard keeps keys from the site, so Netflix would never see this one and the
    // stats panel would stay open (and later show) instead of closing.
    var t = document.activeElement && document.activeElement !== document.body && document.activeElement.id !== 'isa-ask-host' ? document.activeElement : document.body;
    try { t.dispatchEvent(new KeyboardEvent('keydown', o)); t.dispatchEvent(new KeyboardEvent('keyup', o)); } catch (e) { /* ignore */ }
  }
  function textOf(el) { return el.tagName === 'TEXTAREA' ? el.value : el.textContent; }
  function findStats() {
    var list = document.querySelectorAll('textarea, pre, .player-info, [class*="player-info"], [data-uia*="info"]');
    for (var i = 0; i < list.length; i++) if (STATS_TEXT.test(textOf(list[i]) || '')) return list[i];
    return null;
  }
  // The panel's outermost box inside the player, which is what gets hidden.
  function panelBox(el) {
    var box = el;
    while (box.parentElement && box.parentElement !== document.body && STATS_TEXT.test(textOf(box.parentElement) || '') &&
           box.parentElement.querySelectorAll('video').length === 0) box = box.parentElement;
    return box;
  }
  var hideObserver = IS_NETFLIX && root.MutationObserver ? new MutationObserver(function (records) {
    if (!statsOpenedByUs) return;
    records.forEach(function (r) {
      r.addedNodes.forEach(function (n) {
        if (n.nodeType === 1 && (STATS_TEXT.test(textOf(n) || '') || n.querySelector && n.querySelector('textarea'))) hidePanel(n);
      });
    });
  }) : null;
  function hidePanel(el) {
    if (statsHidden.indexOf(el) !== -1) return;
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
    statsHidden.push(el);
  }
  function parseStats(t) {
    var m, out = {};
    if ((m = /Playing bitrate \(a\/v\):\s*(\d+)\s*\/\s*(\d+)(?:\s*\((\d+)x(\d+)\))?/.exec(t))) {
      out.audioKbps = +m[1]; out.kbps = +m[2]; if (m[3]) { out.width = +m[3]; out.height = +m[4]; }
    }
    if ((m = /Playing\/Buffering vmaf:\s*(\d+)/.exec(t))) out.vmaf = +m[1];
    if ((m = /Framerate:\s*([\d.]+)/.exec(t))) out.fps = +m[1];
    if ((m = /Video Track:\s*Codec:\s*([^\n]+)/.exec(t))) out.videoCodec = m[1];
    if ((m = /Audio Track:[^\n]*Channels:\s*([\d.]+)[^\n]*Codec:\s*([^\n]+)/.exec(t))) { out.channels = m[1]; out.audioCodec = m[2]; }
    if ((m = /Buffer size in Seconds \(a\/v\):\s*[\d.]+\s*\/\s*([\d.]+)/.exec(t))) out.bufferSec = +m[1];
    if ((m = /Throughput:\s*(\d+)/.exec(t))) out.throughput = +m[1];
    return out.kbps ? out : null;
  }
  function netflixPanelStats() {
    lastAsk = Date.now();
    var el = findStats();
    if (!el && !statsOpenedByUs && document.querySelector('video')) {
      statsOpenedByUs = true;
      if (hideObserver) hideObserver.observe(document.body, { childList: true, subtree: true });
      statsKey();
      el = findStats();
    }
    if (el && statsOpenedByUs) hidePanel(panelBox(el));
    var parsed = el ? parseStats(textOf(el)) : null;
    if (parsed) statsCache = parsed;
    return parsed || statsCache;
  }
  if (IS_NETFLIX) setInterval(function () {
    // Popup closed for a few seconds: close the panel we opened and show anything we hid.
    if (!statsOpenedByUs || Date.now() - lastAsk < 4000) return;
    if (findStats()) statsKey();
    statsOpenedByUs = false;
    if (hideObserver) hideObserver.disconnect();
    setTimeout(function () {
      statsHidden.forEach(function (el) { el.style.removeProperty('visibility'); el.style.removeProperty('pointer-events'); });
      statsHidden = [];
    }, 300);
  }, 1000);

  // ---------- YouTube ----------
  // YouTube's own player offers its stats and a quality setting, so nothing is changed in its data:
  // the lock simply asks the player for the top quality it lists, whenever a video starts.
  var IS_YOUTUBE = /(^|\.)youtube\.com$/.test(location.hostname);
  // YouTube keeps the viewer's quality choice in its own setting (the same one its Quality menu writes). With the
  // lock on, ask for the top (4320 = the highest it offers, capped to what each video has) before the player
  // starts, so every video begins at its best quality instead of starting low and switching up.
  if (IS_YOUTUBE && lock) {
    try {
      var now = Date.now();
      localStorage.setItem('yt-player-quality', JSON.stringify({ data: JSON.stringify({ quality: 4320, previousQuality: 4320 }),
        expiration: now + 30 * 864e5, creation: now }));
    } catch (e) { /* storage blocked: the player calls below still apply */ }
  }
  var YT_HEIGHT = { highres: 4320, hd2880: 2880, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720,
    large: 480, medium: 360, small: 240, tiny: 144 };
  function ytPlayer() {
    var p = document.getElementById('movie_player');
    return p && typeof p.getAvailableQualityLevels === 'function' ? p : null;
  }
  function ytBest(p) {
    var levels = (p.getAvailableQualityLevels() || []).filter(function (q) { return q !== 'auto'; });
    return levels[0] || null; // YouTube lists the highest first
  }
  if (IS_YOUTUBE) setInterval(function () {
    var p = ytPlayer();
    if (!lock || !p) return;
    try {
      var best = ytBest(p);
      if (best && p.getPlaybackQuality() !== best) {
        if (p.setPlaybackQualityRange) p.setPlaybackQualityRange(best, best);
        if (p.setPlaybackQuality) p.setPlaybackQuality(best);
      }
    } catch (e) { /* the player is between videos */ }
  }, 1500);

  function youtubeMetrics() {
    var p = ytPlayer(), v = bigVideo(), out = { site: 'youtube', lock: lock, listCaught: !!p };
    if (v) { out.width = v.videoWidth; out.height = v.videoHeight; }
    if (!p) return out;
    var s = (p.getStatsForNerds && p.getStatsForNerds(0)) || {};
    var codecs = String(s.codecs || '').split(' / ');           // "av01.0.13M.08 (401) / opus (251)"
    var itag = function (x) { var m = /\((\d+)\)/.exec(x || ''); return m ? Number(m[1]) : null; };
    var formats = [];
    try { formats = (p.getPlayerResponse().streamingData || {}).adaptiveFormats || []; } catch (e) { /* none */ }
    var byItag = function (n) { return formats.filter(function (f) { return f.itag === n; })[0]; };
    var vf = byItag(itag(codecs[0])), af = byItag(itag(codecs[1]));
    var fam = family(codecs[0]);
    out.codec = NAMES[fam] || (codecs[0] || '').split(' ')[0] || null;
    if (/2020|2084|hlg|pq/i.test(String(s.color || ''))) out.codec = (out.codec || '') + ' · HDR10';
    if (vf) {
      out.kbps = Math.round((vf.averageBitrate || vf.bitrate) / 1000);
      out.nominalFps = vf.fps || null;
      if (!out.width) { out.width = vf.width; out.height = vf.height; }
    }
    var res = /@(\d+(?:\.\d+)?)/.exec(String(s.resolution || ''));
    if (!out.nominalFps && res) out.nominalFps = Number(res[1]);
    var afam = family(codecs[1]);
    out.audioCodec = afam ? NAMES[afam] : /opus/i.test(codecs[1] || '') ? 'Opus' : null;
    if (af) { out.audioKbps = Math.round((af.averageBitrate || af.bitrate) / 1000); out.channels = af.audioChannels === 6 ? '5.1' : af.audioChannels === 2 ? '2.0' : null; }
    var best = ytBest(p);
    if (best && YT_HEIGHT[best]) out.best = { h: YT_HEIGHT[best], w: Math.round(YT_HEIGHT[best] * 16 / 9), kbps: null };
    // What is actually being decoded right now (the stream's own size and frame rate), like YouTube's own menu
    // shows it ("2160p60 HDR"), not the quality last asked for, which can differ while YouTube switches.
    var playing = /^(\d+)x(\d+)@(\d+(?:\.\d+)?)/.exec(String(s.resolution || ''));
    var ph = playing ? Number(playing[2]) : out.height, pf = playing ? Number(playing[3]) : out.nominalFps;
    if (playing) { out.width = Number(playing[1]); out.height = ph; }
    var hdr = /HDR10/.test(out.codec || '');
    // YouTube names a stream by its 16:9 height: a 3840x1608 widescreen film is still "2160p".
    var cls = function (w, h) {
      var t = Math.max(h || 0, Math.round((w || 0) * 9 / 16)), sizes = [4320, 2880, 2160, 1440, 1080, 720, 480, 360, 240, 144];
      for (var i = 0; i < sizes.length; i++) if (t >= sizes[i] * 0.9) return sizes[i];
      return t || null;
    };
    var nowH = cls(out.width, ph);
    var q = p.getPlaybackQuality();
    out.quality = nowH ? nowH + 'p' + (pf && pf > 32 ? Math.round(pf) : '') + (hdr ? ' HDR' : '') : (YT_HEIGHT[q] ? YT_HEIGHT[q] + 'p' : q);
    var bestH = best && YT_HEIGHT[best];
    out.extra = { label: 'Best offered', value: bestH ? bestH + 'p' + (nowH && nowH >= bestH ? ' ✓' : '') : '–' };
    return out;
  }

  addEventListener('message', function (e) {
    if (e.source !== window || typeof e.data !== 'string' || e.data.indexOf('isa-ask:') !== 0) return;
    var id = e.data.slice(8);
    var data = {};
    try { data = IS_YOUTUBE ? youtubeMetrics() : netflixMetrics(); } catch (err) { data = { error: String(err) }; }
    postMessage('isa-reply:' + id + ':' + JSON.stringify(data), location.origin);
  });
})(this);
