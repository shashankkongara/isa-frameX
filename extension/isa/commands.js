// Isa: quick commands. Short, unambiguous requests ("pause", "2x", "skip 5 min", "go to 12:30") are
// carried out at once, without asking the model. Anything else returns null and goes to the model.
(function (root) {
  'use strict';

  function act(type, value, text) { return { type: type, value: value || 0, text: text || '' }; }

  function seconds(n, unit) {
    unit = (unit || 's').toLowerCase();
    return Number(n) * (/^h/.test(unit) ? 3600 : /^m/.test(unit) ? 60 : 1);
  }
  function clock(t) {
    var p = t.split(':').map(Number);
    if (p.some(isNaN)) return NaN;
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  }

  // Returns { actions, say } or null.
  function parse(input) {
    var t = String(input || '').trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
    if (!t || t.length > 48) return null;
    // "can you resume the video please" is still just "resume".
    t = t.replace(/^(hey |ok |okay )?(isa[, ]+)?(please |can you |could you |will you |would you |just )*/, '')
      .replace(/( please| for me| now| again)+$/, '')
      .replace(/^(pause|stop|play|resume|continue|start|mute|unmute|restart) (the |this |my )?(video|movie|film|episode|show|playback|playing|it|sound|audio)$/, '$1')
      .replace(/^(un)?mute (the |this )?(video|sound|audio|it)$/, '$1mute');
    var m;
    if (/^(pause|stop|hold on|wait)$/.test(t)) return { actions: [act('pause')], say: 'Paused.' };
    if (/^(play|resume|continue|start|unpause|keep going|go on)$/.test(t)) return { actions: [act('play')], say: 'Playing.' };
    if (/^mute$/.test(t)) return { actions: [act('mute')], say: 'Muted.' };
    if (/^unmute$/.test(t)) return { actions: [act('unmute')], say: 'Sound on.' };
    if ((m = /^(?:speed |x)?(\d(?:\.\d+)?) ?x?$/.exec(t)) && /x|speed/.test(t)) {
      var sp = Number(m[1]);
      if (sp >= 0.25 && sp <= 3) return { actions: [act('set_speed', sp)], say: 'Speed ' + sp + 'x.' };
    }
    if (/^(normal speed|1x)$/.test(t)) return { actions: [act('set_speed', 1)], say: 'Speed 1x.' };
    if ((m = /^(?:vol|volume) ?(\d{1,3}) ?%?$/.exec(t)) && Number(m[1]) <= 100) return { actions: [act('set_volume', Number(m[1]))], say: 'Volume ' + m[1] + '%.' };
    if ((m = /^(skip|forward|fwd|ahead|\+) ?(\d+(?:\.\d+)?) ?(s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?)?$/.exec(t))) {
      var f = seconds(m[2], m[3]);
      if (f > 0 && f <= 7200) return { actions: [act('skip', f)], say: 'Skipped ahead.' };
    }
    if ((m = /^(back|rewind|rw|-) ?(\d+(?:\.\d+)?) ?(s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?)?$/.exec(t))) {
      var b = seconds(m[2], m[3]);
      if (b > 0 && b <= 7200) return { actions: [act('skip', -b)], say: 'Went back.' };
    }
    if ((m = /^(?:go ?to|goto|jump to|seek|at) (\d{1,2}(?::\d{2}){1,2})$/.exec(t)) || (m = /^(\d{1,2}(?::\d{2}){1,2})$/.exec(t))) {
      var c = clock(m[1]);
      if (!isNaN(c)) return { actions: [act('seek', c)], say: 'Jumped to ' + m[1] + '.' };
    }
    if (/^(restart|start over|from the start|beginning)$/.test(t)) return { actions: [act('seek', 0)], say: 'Back to the start.' };
    if (/^(subs|subtitles|captions|cc)( on)?$/.test(t)) return { actions: [act('captions_on')], say: 'Subtitles on.' };
    if (/^(subs|subtitles|captions|cc) off$|^no (subs|subtitles|captions)$/.test(t)) return { actions: [act('captions_off')], say: 'Subtitles off.' };
    if ((m = /^([a-z]+) (subs|subtitles|captions)$/.exec(t)) && m[1] !== 'no') return { actions: [act('set_captions', 0, m[1])], say: 'Subtitles: ' + m[1] + '.' };
    if ((m = /^([a-z]+) audio$/.exec(t))) return { actions: [act('set_audio', 0, m[1])], say: 'Audio: ' + m[1] + '.' };
    if (/^(fill|fill screen|fill the screen|fill on)$/.test(t)) return { actions: [act('fill_on')], say: 'Filling the screen.' };
    if (/^(unfill|fill off|fit|original size)$/.test(t)) return { actions: [act('fill_off')], say: 'Back to the original size.' };
    if ((m = /^zoom ?(\d{3}) ?%?$/.exec(t)) && Number(m[1]) >= 100 && Number(m[1]) <= 200) return { actions: [act('set_zoom', Number(m[1]))], say: 'Zoom ' + m[1] + '%.' };
    if (/^(fullscreen|full screen)$/.test(t)) return { actions: [act('fullscreen_on')], say: 'Full screen.' };
    if (/^(exit fullscreen|exit full screen|window)$/.test(t)) return { actions: [act('fullscreen_off')], say: 'Left full screen.' };
    return null;
  }

  var api = { parse: parse };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.commands = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
