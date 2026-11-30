// Netflix Max: runs inside Netflix's page.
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

  if (root.__noBarsMaxPage) return;
  root.__noBarsMaxPage = true;
  if (document.documentElement) document.documentElement.setAttribute('data-nbm', '1');

  var lock = true;
  try { lock = localStorage.getItem('netflixMaxQuality') !== 'off'; } catch (e) { /* stays on */ }
  var list = null;  // the latest stream list
  var codecs = { video: '', audio: '' };

  var parse = JSON.parse;
  JSON.parse = function (source) {
    var data = parse.apply(this, arguments);
    if (typeof source === 'string' && source.length > 2000 &&
        (source.indexOf('ideoTracks') !== -1 || source.indexOf('ideo_tracks') !== -1)) {
      try { var info = process(data, lock); if (info) list = info; } catch (e) { console.warn('[Netflix Max]', e); }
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

  function metrics() {
    var v = bigVideo(), out = { lock: lock, listCaught: !!list };
    if (list) {
      out.kept = list.after; out.total = list.before;
      var all = list.allVideo.slice().sort(function (a, b) { return (b.h || 0) - (a.h || 0) || b.kbps - a.kbps; });
      out.best = all[0] || null;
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
      if (b.t > a.t) out.fps = (b.f - a.f) / ((b.t - a.t) / 1000);
    }
    return out;
  }

  addEventListener('message', function (e) {
    if (e.source !== window || typeof e.data !== 'string' || e.data.indexOf('nbm-ask:') !== 0) return;
    var id = e.data.slice(8);
    var data = {};
    try { data = metrics(); } catch (err) { data = { error: String(err) }; }
    postMessage('nbm-reply:' + id + ':' + JSON.stringify(data), location.origin);
  });
})(this);
