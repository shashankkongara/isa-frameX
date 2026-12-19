// Isa: reading caption files (YouTube json3, Netflix TTML, WebVTT) into lines { s, e, t } with times in
// seconds, and turning them into the transcript the model reads.
(function (root) {
  'use strict';

  function clean(t) {
    return String(t || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function parseJson3(data) {
    var j = typeof data === 'string' ? JSON.parse(data) : data, out = [];
    (j && j.events || []).forEach(function (ev) {
      if (!ev.segs) return;
      var t = clean(ev.segs.map(function (s) { return s.utf8 || ''; }).join(''));
      if (!t) return;
      var s = (ev.tStartMs || 0) / 1000;
      out.push({ s: s, e: s + (ev.dDurationMs || 0) / 1000, t: t });
    });
    return dedupe(out);
  }

  function clock(v, tickRate) {
    v = String(v || '').trim();
    var m;
    if ((m = /^(\d+)t$/.exec(v))) return Number(m[1]) / (tickRate || 10000000);
    if ((m = /^([\d.]+)(ms|s|m|h)$/.exec(v))) return Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2]];
    if ((m = /^(?:(\d+):)?(\d+):(\d+(?:[.,]\d+)?)$/.exec(v))) return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3].replace(',', '.'));
    return NaN;
  }

  function parseTTML(xml) {
    xml = String(xml || '');
    var tr = /tickRate="(\d+)"/.exec(xml), tickRate = tr ? Number(tr[1]) : 10000000, out = [];
    var re = /<p\b([^>]*)>([\s\S]*?)<\/p>/g, m;
    while ((m = re.exec(xml))) {
      var b = /\bbegin="([^"]+)"/.exec(m[1]), e = /\bend="([^"]+)"/.exec(m[1]);
      var s = b ? clock(b[1], tickRate) : NaN, t = clean(m[2].replace(/<br\s*\/?>/g, ' '));
      if (isNaN(s) || !t) continue;
      var end = e ? clock(e[1], tickRate) : s + 3;
      out.push({ s: s, e: isNaN(end) ? s + 3 : end, t: t });
    }
    return dedupe(out);
  }

  function parseVTT(text) {
    var out = [], blocks = String(text || '').replace(/\r/g, '').split(/\n\n+/);
    blocks.forEach(function (b) {
      var lines = b.split('\n'), i = lines.findIndex(function (l) { return l.indexOf('-->') !== -1; });
      if (i === -1) return;
      var p = lines[i].split('-->'), s = clock(p[0]), e = clock(p[1].trim().split(/\s+/)[0]);
      var t = clean(lines.slice(i + 1).join(' '));
      if (isNaN(s) || !t) return;
      out.push({ s: s, e: isNaN(e) ? s + 3 : e, t: t });
    });
    return dedupe(out);
  }

  // Picks the parser from what the file looks like.
  function parseAny(text) {
    var t = String(text || '').trim();
    if (!t) return [];
    try {
      if (t[0] === '{') return parseJson3(t);
      if (/^WEBVTT/.test(t)) return parseVTT(t);
      if (t[0] === '<') return parseTTML(t);
    } catch (e) { /* unreadable: no captions */ }
    return [];
  }

  // Rolling auto captions repeat each line as it scrolls; keep one copy.
  function dedupe(lines) {
    lines.sort(function (a, b) { return a.s - b.s; });
    var out = [];
    lines.forEach(function (l) {
      var p = out[out.length - 1];
      if (p && p.t === l.t && l.s - p.s < 10) { p.e = Math.max(p.e, l.e); return; }
      out.push(l);
    });
    return out;
  }

  function stamp(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }

  // The transcript as the model reads it: "[seconds] text" in chunks of about 20 seconds, with a marker
  // at the viewer's position. When it is too long for maxChars, what is nearest to now is kept, favouring
  // what has already played.
  function transcript(lines, now, maxChars) {
    maxChars = maxChars || 90000;
    var chunks = [], cur = null;
    lines.forEach(function (l) {
      if (!cur || l.s - cur.s > 20 || cur.t.length > 400) { cur = { s: l.s, t: l.t }; chunks.push(cur); }
      else cur.t += ' ' + l.t;
    });
    var total = chunks.reduce(function (n, c) { return n + c.t.length + 10; }, 0), cut = false;
    if (total > maxChars) {
      cut = true;
      var idx = chunks.findIndex(function (c) { return c.s > now; });
      if (idx === -1) idx = chunks.length;
      var lo = idx, hi = idx, used = 0, back = maxChars * 0.7, fwd = maxChars * 0.3;
      while (lo > 0 && used < back) { lo--; used += chunks[lo].t.length + 10; }
      used = 0;
      while (hi < chunks.length && used < fwd) { used += chunks[hi].t.length + 10; hi++; }
      chunks = chunks.slice(lo, hi);
    }
    var out = [], marked = false;
    chunks.forEach(function (c) {
      if (!marked && c.s > now) { out.push('>>> THE VIEWER IS HERE (' + Math.floor(now) + ' seconds, ' + stamp(now) + ') <<<'); marked = true; }
      out.push('[' + Math.floor(c.s) + '] ' + c.t);
    });
    if (!marked) out.push('>>> THE VIEWER IS HERE (' + Math.floor(now) + ' seconds, ' + stamp(now) + ') <<<');
    return { text: out.join('\n'), cut: cut };
  }

  // Filter cues before transcript() groups them into paragraphs.
  function scopeVideo(info, scope) {
    if (scope !== 'minute' && scope !== 'past') return info;
    var end = Math.max(0, Number(info.time) || 0);
    var start = scope === 'minute' ? Math.max(0, end - 60) : 0;
    return Object.assign({}, info, {
      scope: scope, from: start, description: '', chapters: [],
      lines: (info.lines || []).filter(function (cue) { return cue.s >= start && cue.s <= end; })
    });
  }

  var api = { scopeVideo: scopeVideo, parseJson3: parseJson3, parseTTML: parseTTML, parseVTT: parseVTT, parseAny: parseAny, transcript: transcript, stamp: stamp, clock: clock };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.captions = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
