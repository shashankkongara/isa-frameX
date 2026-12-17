// Isa: one question, start to finish. Builds what the model is told, streams the reply, checks it
// against the schema, and retries once with the error message when the check fails.
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined';
  var schema = node ? require('./schema.js') : root.ISA.schema;
  var stream = node ? require('./stream.js') : root.ISA.stream;
  var captions = node ? require('./captions.js') : root.ISA.captions;

  var SYSTEM = [
    'You are Isa, an assistant built into a video player in the browser. The person is watching a video and asks you about it, or asks you to control the player.',
    '',
    'Each message gives you what is known about the video: its title, the viewer\'s position, the player\'s state and, when the video has captions, a transcript with a time in seconds before each part.',
    '',
    'How to answer',
    '- Be brief and plain: one to four short sentences, or a few "- " lines for a list. No headings, no preamble, no "as an AI".',
    '- Answer in the language the person writes in.',
    '- What was said in the video comes only from the transcript. Quote it exactly. If there is no transcript, or it does not cover the moment, say so in one sentence. Never recall or invent dialogue.',
    '- Do not give away what happens after the viewer\'s position unless they ask about it. A recap stops at the viewer\'s position.',
    '- You cannot see the picture. If a question needs the picture, answer from the transcript and title when they are enough, and otherwise say in one sentence that you can\'t see the frame yet.',
    '- If you are not sure of a fact about the video or the people in it, say so. Do not guess names.',
    '',
    'How to reply',
    '- Reply with one JSON object and nothing else: {"answer", "moments", "actions", "follow_ups"}.',
    '- "answer": what you say. Do not write times or timestamps in it; put them in "moments".',
    '- "moments": parts of the video worth jumping to, as {"seconds", "label"}. Use the transcript\'s times. Never a time past the end of the video. Empty when none fit.',
    '- "actions": what the player should do now, as {"type", "value", "text"}; send value 0 and text "" when an action does not use them. Use them only when the person asks for something to happen ("pause", "go to the part where", "skip the intro", "faster", "turn on subtitles", "fill the screen"). Seek with {"type":"seek","value":<seconds from the start>}. When you act, "answer" is a few words saying what you did.',
    '- "follow_ups": up to three short questions the person might ask next, or an empty list.'
  ].join('\n');

  function describe(ctx) {
    var c = ctx || {}, L = [];
    L.push('VIDEO');
    L.push('Site: ' + (c.site || 'unknown'));
    if (c.title) L.push('Title: ' + c.title);
    if (c.channel) L.push((c.site === 'Netflix' ? 'Episode: ' : 'Channel: ') + c.channel);
    if (c.description) L.push('Description: ' + String(c.description).slice(0, 1500));
    if (c.chapters && c.chapters.length) L.push('Chapters: ' + c.chapters.slice(0, 40).map(function (ch) { return '[' + Math.floor(ch.s) + '] ' + ch.t; }).join(' | '));
    L.push(c.duration > 0 ? 'Length: ' + Math.floor(c.duration) + ' seconds (' + captions.stamp(c.duration) + ')' : 'Length: unknown (live)');
    L.push('Viewer position: ' + Math.floor(c.time || 0) + ' seconds (' + captions.stamp(c.time || 0) + '), ' + (c.paused ? 'paused' : 'playing') +
      ', speed ' + (c.rate || 1) + 'x, volume ' + (c.muted ? 'muted' : Math.round((c.volume == null ? 1 : c.volume) * 100) + '%'));
    if (c.captionTracks && c.captionTracks.length) L.push('Caption languages offered: ' + c.captionTracks.slice(0, 30).join(', ') + '. Showing now: ' + (c.captionsOn ? (c.captionLang || 'on') : 'off'));
    if (c.audioTracks && c.audioTracks.length > 1) L.push('Audio languages offered: ' + c.audioTracks.slice(0, 30).join(', '));
    if (c.fill) L.push('Fill screen: ' + (c.fill.on ? 'on, zoom ' + Math.round(c.fill.zoom * 100) + '%' : 'off'));
    L.push('');
    if (c.lines && c.lines.length) {
      var t = captions.transcript(c.lines, c.time || 0, c.maxChars);
      L.push('TRANSCRIPT' + (c.transcriptLang ? ' (' + c.transcriptLang + ')' : '') + (t.cut ? ', the part around the viewer\'s position' : '') + ', as [seconds] text');
      L.push(t.text);
    } else {
      L.push('TRANSCRIPT: none. This video has no captions you can read, so you do not know what was said.');
    }
    return L.join('\n');
  }

  // Damages a reply on purpose, for showing and testing the retry. Returns the damaged text.
  function damage(raw, mode, ctx) {
    if (mode === 'cut' || mode === 'both') return raw.slice(0, Math.max(1, Math.floor(raw.length * 0.6)));
    var p = schema.parseReply(raw);
    if (!p.ok || !p.value || typeof p.value !== 'object') return raw.slice(0, Math.max(1, Math.floor(raw.length * 0.6)));
    var v = p.value;
    if (mode === 'no_answer') delete v.answer;
    else if (mode === 'seconds_text') {
      if (!Array.isArray(v.moments) || !v.moments.length) v.moments = [{ seconds: 0, label: 'Start' }];
      v.moments[0].seconds = captions.stamp(Number(v.moments[0].seconds) || 0);
    } else if (mode === 'bad_action') {
      v.actions = (Array.isArray(v.actions) ? v.actions : []).concat([{ type: 'rewind_fast', value: 0, text: '' }]);
    } else if (mode === 'past_end') {
      v.moments = (Array.isArray(v.moments) ? v.moments : []).concat([{ seconds: (ctx && ctx.duration > 0 ? ctx.duration : 0) + 5940, label: 'After the end' }]);
    }
    return JSON.stringify(v);
  }
  var BREAK_MODES = { cut: 'Cut-off JSON', no_answer: 'No answer field', seconds_text: 'Seconds as text', bad_action: 'Unknown action', past_end: 'Time past the end', both: 'Both attempts fail' };

  function retryMessage(error) {
    return 'Your reply was rejected and has not been shown or acted on. The problem: ' + error +
      ' Reply again with one JSON object that follows the schema exactly, with the same content corrected.';
  }

  // o: { question, context, history: [{ q, a }], breakMode?, search?, call(messages, onDelta) -> { text, sources } }
  // emit(type, data): 'delta' { answer }, 'retry' { error }.
  // Resolves to { ok, reply?, sources, attempts: [{ n, raw, ok, error, sent? }], error? }. Never more than two attempts.
  async function ask(o, emit) {
    emit = emit || function () {};
    var messages = [];
    (o.history || []).slice(-8).forEach(function (h) {
      messages.push({ role: 'user', content: h.q });
      messages.push({ role: 'assistant', content: h.a });
    });
    messages.push({ role: 'user', content: describe(o.context) + '\n\nQUESTION\n' + o.question });

    var attempts = [], sources = [], ctx = { duration: o.context && o.context.duration };
    for (var n = 1; n <= 2; n++) {
      var raw = '';
      var res = await o.call(messages, function (d) { raw += d; emit('delta', { answer: stream.partialAnswer(raw) }); });
      raw = res.text != null ? res.text : raw;
      if (res.sources && res.sources.length) sources = res.sources;
      var breakNow = o.breakMode && (n === 1 || o.breakMode === 'both');
      if (breakNow) raw = damage(raw, o.breakMode, ctx);
      var c = schema.check(raw, ctx);
      attempts.push({ n: n, raw: raw, ok: c.ok, error: c.ok ? '' : c.error, damaged: breakNow ? o.breakMode : '' });
      if (c.ok) return { ok: true, reply: c.value, sources: sources, attempts: attempts };
      if (n === 2) break;
      var again = retryMessage(c.error);
      attempts[0].sent = again;
      emit('retry', { error: c.error });
      messages.push({ role: 'assistant', content: raw || '(empty)' });
      messages.push({ role: 'user', content: again });
    }
    return { ok: false, sources: [], attempts: attempts, error: 'I couldn\'t answer that. Try again.' };
  }

  var api = { SYSTEM: SYSTEM, describe: describe, damage: damage, BREAK_MODES: BREAK_MODES, retryMessage: retryMessage, ask: ask };
  if (node) module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.brain = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
