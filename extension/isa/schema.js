// Isa: the shape every reply from the model must have, and the check that enforces it.
// The model is asked for JSON that follows REPLY_SCHEMA. Nothing from a reply is shown as final or acted
// on until validate() passes; brain.js retries once with the error text when it does not.
(function (root) {
  'use strict';

  // Player actions Isa may ask for. `value` is a number, `text` a string; a rule says which one an
  // action uses and its allowed range. Actions that use neither send value 0 and text "".
  var ACTIONS = {
    play: {}, pause: {}, mute: {}, unmute: {},
    seek: { value: 'time' },                         // seconds from the start
    skip: { value: [-7200, 7200] },                  // seconds, relative
    set_speed: { value: [0.25, 3] },
    set_volume: { value: [0, 100] },
    captions_on: {}, captions_off: {},
    set_captions: { text: true },                    // language name or code
    set_audio: { text: true },
    fill_on: {}, fill_off: {},
    set_zoom: { value: [100, 200] },                 // percent
    fullscreen_on: {}, fullscreen_off: {},
    look: {}                                         // asks for a picture of the frame on screen; never reaches the player
  };

  // Kept to the JSON Schema subset that Gemini, Ollama, Claude and OpenAI structured outputs all take:
  // every property required, no extra properties, no numeric limits (ranges are checked in validate()).
  var REPLY_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['answer', 'moments', 'actions', 'follow_ups'],
    properties: {
      answer: { type: 'string', description: 'What Isa says. Short. Plain text; **bold** and "- " list lines are allowed.' },
      moments: {
        type: 'array',
        description: 'Moments in the video worth jumping to, each shown as a clickable time. Empty when none.',
        items: {
          type: 'object', additionalProperties: false, required: ['seconds', 'label'],
          properties: { seconds: { type: 'number', description: 'Seconds from the start of the video.' },
            label: { type: 'string', description: 'A few words on what happens there.' } }
        }
      },
      actions: {
        type: 'array',
        description: 'Player actions to carry out now. Empty when the person only asked a question.',
        items: {
          type: 'object', additionalProperties: false, required: ['type', 'value', 'text'],
          properties: { type: { type: 'string', enum: Object.keys(ACTIONS) },
            value: { type: 'number', description: 'The number the action needs, else 0.' },
            text: { type: 'string', description: 'The text the action needs, else "".' } }
        }
      },
      follow_ups: { type: 'array', description: 'Up to three short follow-up questions. May be empty.', items: { type: 'string' } }
    }
  };

  // A question asked aloud arrives as a recording. Then the reply also says what was heard, so the chat can
  // show the person's own words, and the model that answers is the one that listened.
  var VOICE_SCHEMA = JSON.parse(JSON.stringify(REPLY_SCHEMA));
  VOICE_SCHEMA.required = ['heard'].concat(REPLY_SCHEMA.required);
  VOICE_SCHEMA.properties = Object.assign({ heard: { type: 'string', description: 'The exact words the person says in the recording, in their language. "" when nothing can be made out.' } }, REPLY_SCHEMA.properties);

  var LIMITS = { answer: 6000, moments: 12, actions: 6, followUps: 3, label: 160, followUp: 120 };

  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function typeName(x) { return x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x; }

  // Models sometimes wrap JSON in a ```json fence or add a line of text around it. Only the fence is
  // forgiven: anything else that is not one JSON object is an error the model is told about.
  function parseReply(text) {
    var t = String(text == null ? '' : text).trim();
    var fence = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/.exec(t);
    if (fence) t = fence[1].trim();
    if (!t) return { ok: false, error: 'The reply was empty. Reply with one JSON object.' };
    try { return { ok: true, value: JSON.parse(t) }; }
    catch (e) { return { ok: false, error: 'The reply is not valid JSON (' + e.message + '). Reply with one complete JSON object and nothing else.' }; }
  }

  function keysCheck(obj, allowed, where, errors) {
    allowed.forEach(function (k) { if (!(k in obj)) errors.push(where + ' is missing the required field "' + k + '".'); });
    Object.keys(obj).forEach(function (k) { if (allowed.indexOf(k) === -1) errors.push(where + ' has an unknown field "' + k + '".'); });
  }

  // ctx.duration: the video's length in seconds (0 or missing when unknown, e.g. a live stream).
  function validate(reply, ctx) {
    var errors = [], dur = ctx && isNum(ctx.duration) && ctx.duration > 0 ? ctx.duration : 0;
    if (!isObj(reply)) return { ok: false, errors: ['The reply must be a JSON object, but it is ' + typeName(reply) + '.'] };
    keysCheck(reply, ctx && ctx.voice ? VOICE_SCHEMA.required : REPLY_SCHEMA.required, 'The reply', errors);
    if (ctx && ctx.voice && 'heard' in reply) {
      if (typeof reply.heard !== 'string') errors.push('"heard" must be a string, but it is ' + typeName(reply.heard) + '.');
      else if (reply.heard.length > 2000) errors.push('"heard" is too long (at most 2000 characters).');
    }

    if ('answer' in reply) {
      if (typeof reply.answer !== 'string') errors.push('"answer" must be a string, but it is ' + typeName(reply.answer) + '.');
      else if (reply.answer.length > LIMITS.answer) errors.push('"answer" is too long (' + reply.answer.length + ' characters, at most ' + LIMITS.answer + ').');
    }
    if ('moments' in reply) {
      if (!Array.isArray(reply.moments)) errors.push('"moments" must be an array, but it is ' + typeName(reply.moments) + '.');
      else {
        if (reply.moments.length > LIMITS.moments) errors.push('"moments" has ' + reply.moments.length + ' items, at most ' + LIMITS.moments + '.');
        reply.moments.forEach(function (m, i) {
          var w = '"moments[' + i + ']"';
          if (!isObj(m)) { errors.push(w + ' must be an object, but it is ' + typeName(m) + '.'); return; }
          keysCheck(m, ['seconds', 'label'], w, errors);
          if ('seconds' in m) {
            if (!isNum(m.seconds)) errors.push(w + '.seconds must be a number, but it is ' + typeName(m.seconds) + '.');
            else if (m.seconds < 0) errors.push(w + '.seconds is ' + m.seconds + ', which is before the start of the video.');
            else if (dur && m.seconds > dur) errors.push(w + '.seconds is ' + m.seconds + ', which is past the end of the video (' + Math.floor(dur) + ' seconds long).');
          }
          if ('label' in m) {
            if (typeof m.label !== 'string') errors.push(w + '.label must be a string, but it is ' + typeName(m.label) + '.');
            else if (!m.label.trim()) errors.push(w + '.label is empty.');
            else if (m.label.length > LIMITS.label) errors.push(w + '.label is too long (at most ' + LIMITS.label + ' characters).');
          }
        });
      }
    }
    if ('actions' in reply) {
      if (!Array.isArray(reply.actions)) errors.push('"actions" must be an array, but it is ' + typeName(reply.actions) + '.');
      else {
        if (reply.actions.length > LIMITS.actions) errors.push('"actions" has ' + reply.actions.length + ' items, at most ' + LIMITS.actions + '.');
        reply.actions.forEach(function (a, i) {
          var w = '"actions[' + i + ']"';
          if (!isObj(a)) { errors.push(w + ' must be an object, but it is ' + typeName(a) + '.'); return; }
          keysCheck(a, ['type', 'value', 'text'], w, errors);
          if ('value' in a && !isNum(a.value)) errors.push(w + '.value must be a number, but it is ' + typeName(a.value) + '.');
          if ('text' in a && typeof a.text !== 'string') errors.push(w + '.text must be a string, but it is ' + typeName(a.text) + '.');
          if (!('type' in a)) return;
          if (typeof a.type !== 'string' || !Object.prototype.hasOwnProperty.call(ACTIONS, a.type)) {
            errors.push(w + '.type is ' + JSON.stringify(a.type) + ', which is not an allowed action. Allowed: ' + Object.keys(ACTIONS).join(', ') + '.');
            return;
          }
          var rule = ACTIONS[a.type];
          if (rule.value && isNum(a.value)) {
            if (rule.value === 'time') {
              if (a.value < 0) errors.push(w + ' seeks to ' + a.value + ' seconds, which is before the start of the video.');
              else if (dur && a.value > dur) errors.push(w + ' seeks to ' + a.value + ' seconds, which is past the end of the video (' + Math.floor(dur) + ' seconds long).');
            } else if (a.value < rule.value[0] || a.value > rule.value[1]) {
              errors.push(w + ' (' + a.type + ') has value ' + a.value + ', which must be between ' + rule.value[0] + ' and ' + rule.value[1] + '.');
            }
          }
          if (rule.text && typeof a.text === 'string' && !a.text.trim()) errors.push(w + ' (' + a.type + ') needs "text" to say which language.');
        });
      }
    }
    if ('follow_ups' in reply) {
      if (!Array.isArray(reply.follow_ups)) errors.push('"follow_ups" must be an array, but it is ' + typeName(reply.follow_ups) + '.');
      else {
        if (reply.follow_ups.length > LIMITS.followUps) errors.push('"follow_ups" has ' + reply.follow_ups.length + ' items, at most ' + LIMITS.followUps + '.');
        reply.follow_ups.forEach(function (f, i) {
          if (typeof f !== 'string') errors.push('"follow_ups[' + i + ']" must be a string, but it is ' + typeName(f) + '.');
          else if (f.length > LIMITS.followUp) errors.push('"follow_ups[' + i + ']" is too long (at most ' + LIMITS.followUp + ' characters).');
        });
      }
    }
    if (!errors.length && !reply.answer.trim() && !reply.actions.length) errors.push('"answer" is empty and there are no actions. Say something or do something.');
    return { ok: !errors.length, errors: errors };
  }

  // Parse and validate in one step. Returns { ok, value } or { ok: false, error } with one message that
  // is sent back to the model word for word.
  function check(text, ctx) {
    var p = parseReply(text);
    if (!p.ok) return { ok: false, error: p.error };
    var v = validate(p.value, ctx);
    if (!v.ok) return { ok: false, error: v.errors.slice(0, 8).join(' ') };
    return { ok: true, value: p.value };
  }

  var api = { ACTIONS: ACTIONS, REPLY_SCHEMA: REPLY_SCHEMA, VOICE_SCHEMA: VOICE_SCHEMA, LIMITS: LIMITS, parseReply: parseReply, validate: validate, check: check };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.schema = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
