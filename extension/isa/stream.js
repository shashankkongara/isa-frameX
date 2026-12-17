// Isa: reading a reply while it is still arriving.
// JSON is only complete at the end, so partialAnswer() reads the "answer" text out of unfinished JSON
// for live display. sseEvents() and ndjsonLines() split a network stream into its messages.
(function (root) {
  'use strict';

  // The value of the top-level "answer" string as far as it has arrived. Returns '' until it starts.
  function partialAnswer(raw) {
    var s = String(raw || ''), m = /"answer"\s*:\s*"/.exec(s);
    if (!m) return '';
    var out = '', i = m.index + m[0].length;
    for (; i < s.length; i++) {
      var c = s[i];
      if (c === '"') break;
      if (c !== '\\') { out += c; continue; }
      var n = s[i + 1];
      if (n === undefined) break;                      // escape cut off mid-way: wait for more
      if (n === 'u') {
        var hex = s.slice(i + 2, i + 6);
        if (hex.length < 4) break;
        var code = parseInt(hex, 16);
        if (isNaN(code)) break;
        // A high surrogate needs its partner before it can be shown.
        if (code >= 0xd800 && code <= 0xdbff) {
          var next = /^\\u([0-9a-fA-F]{4})/.exec(s.slice(i + 6, i + 12));
          if (!next) break;
          out += String.fromCharCode(code, parseInt(next[1], 16)); i += 11; continue;
        }
        out += String.fromCharCode(code); i += 5; continue;
      }
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '' : n === 'b' || n === 'f' ? '' : n;
      i++;
    }
    return out;
  }

  // Feed text chunks in, get complete lines out. Used for both stream formats.
  function lineSplitter(onLine) {
    var buf = '';
    return {
      push: function (chunk) {
        buf += chunk;
        var i;
        while ((i = buf.indexOf('\n')) !== -1) { var line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); onLine(line); }
      },
      end: function () { if (buf) { var l = buf; buf = ''; onLine(l.replace(/\r$/, '')); } }
    };
  }

  // Server-sent events: calls onEvent({ event, data }) for each one. data is the raw text.
  function sseEvents(onEvent) {
    var event = '', data = [];
    function flush() { if (data.length) onEvent({ event: event || 'message', data: data.join('\n') }); event = ''; data = []; }
    var lines = lineSplitter(function (line) {
      if (line === '') { flush(); return; }
      if (line[0] === ':') return;
      var i = line.indexOf(':'), k = i === -1 ? line : line.slice(0, i), v = i === -1 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (k === 'event') event = v; else if (k === 'data') data.push(v);
    });
    return { push: lines.push, end: function () { lines.end(); flush(); } };
  }

  // One JSON object per line (Ollama).
  function ndjsonLines(onObject) {
    var lines = lineSplitter(function (line) {
      if (!line.trim()) return;
      try { onObject(JSON.parse(line)); } catch (e) { /* a broken line is skipped */ }
    });
    return lines;
  }

  var api = { partialAnswer: partialAnswer, sseEvents: sseEvents, ndjsonLines: ndjsonLines };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.stream = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
