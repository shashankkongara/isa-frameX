// Isa: the panel on the player. A sparkle button next to the ISA FrameX button opens it. It gathers what
// is playing, sends the question to the background worker, shows the answer while it arrives, and
// carries out the player actions of a reply once the reply has passed its check.
(function () {
  'use strict';
  if (window.top !== window || window.__isaAskPanel) return;
  window.__isaAskPanel = true;
  var api = globalThis.browser || globalThis.chrome, ISA = globalThis.ISA;
  var SVG = 'http://www.w3.org/2000/svg';

  var host = null, shadow = null, ui = {}, isOpen = false, view = 'chat';
  var settings = null, port = null, busy = null, askSeq = 0;
  var chat = newChat(), videoKey = '', capCache = { key: '', lines: [], lang: '' };
  var inspected = [], breakNext = '';

  function newChat() { return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), videoId: '', site: '', title: '', when: Date.now(), turns: [] }; }

  // ---------- keys typed in the panel never reach the site's player ----------
  // Registered before any of the site's own scripts run, so it is first in line. The key still types
  // into the field (that is the browser's own doing); only the site's shortcuts are kept from seeing it.
  ['keydown', 'keyup', 'keypress'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (type === 'keydown' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyI' && findVideo()) {
        e.preventDefault(); e.stopImmediatePropagation(); toggle(); return;
      }
      // Only real key presses: a key sent by a script (FrameX asking Netflix for its stats) passes through.
      if (!e.isTrusted || !host || !isOpen || !e.composedPath) return;
      if (e.composedPath().indexOf(host) === -1) {
        // Typing a moment ago and the site took focus in between: the key still belongs to the panel.
        if (Date.now() - lastTyped > 1500 || Date.now() - outsideDown < 600 || shadow.activeElement || !ui.input || e.metaKey || e.ctrlKey) return;
        e.stopImmediatePropagation(); e.preventDefault();
        if (type !== 'keydown') return;
        try { ui.input.focus({ preventScroll: true }); } catch (x) { /* gone */ }
        if (e.key.length === 1) { var at = ui.input.selectionStart != null ? ui.input.selectionStart : ui.input.value.length; ui.input.value = ui.input.value.slice(0, at) + e.key + ui.input.value.slice(ui.input.selectionEnd != null ? ui.input.selectionEnd : at); ui.input.selectionStart = ui.input.selectionEnd = at + 1; }
        else if (e.key === 'Backspace') { ui.input.value = ui.input.value.slice(0, -1); }
        else if (e.key === 'Enter') submit();
        lastTyped = Date.now();
        return;
      }
      e.stopImmediatePropagation();
      if (type === 'keydown') { if (e.composedPath()[0] === ui.input) lastTyped = Date.now(); onKey(e); }
    }, true);
  });

  // The last time the mouse went down outside the panel: focus leaving the panel then is the person's doing.
  var outsideDown = 0, lastTyped = 0;
  window.addEventListener('pointerdown', function (e) { if (!host || e.composedPath().indexOf(host) === -1) { outsideDown = Date.now(); closeMenu(); } }, true);

  // ---------- small helpers ----------
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function icon(paths, fill) {
    var s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', fill ? 'currentColor' : 'none');
    if (!fill) { s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); }
    paths.forEach(function (d) { var p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }
  var SPARK = ['M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9L11 3z', 'M18.5 14l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z'];
  function iconBtn(label, paths, onClick) {
    var b = h('button', 'ib'); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    b.appendChild(icon(paths)); b.addEventListener('click', onClick); return b;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function findVideo() {
    var best = null, area = 0;
    document.querySelectorAll('video').forEach(function (v) { var a = v.offsetWidth * v.offsetHeight; if (a > area && v.offsetWidth >= 200) { best = v; area = a; } });
    return best;
  }
  function send(msg) {
    return new Promise(function (resolve) {
      try {
        var p = api.runtime.sendMessage(msg, function (r) { void api.runtime.lastError; if (!p || !p.then) resolve(r); });
        if (p && p.then) p.then(resolve, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
  }
  var reqId = 0;
  function pageReq(cmd, arg, wait) {
    return new Promise(function (resolve) {
      var id = 'q' + (++reqId), timer = setTimeout(function () { removeEventListener('message', on); resolve(null); }, wait || 3000);
      function on(e) {
        var m = e.data;
        if (e.source !== window || !m || m.isaAsk !== 'res' || m.id !== id) return;
        clearTimeout(timer); removeEventListener('message', on); resolve(m.data);
      }
      addEventListener('message', on);
      postMessage({ isaAsk: 'req', id: id, cmd: cmd, arg: arg }, location.origin);
    });
  }
  function store(get, value) {
    return new Promise(function (resolve) {
      try {
        if (get) { var p = api.storage.local.get('isaChats', function (o) { if (!p || !p.then) resolve((o && o.isaChats) || []); }); if (p && p.then) p.then(function (o) { resolve((o && o.isaChats) || []); }, function () { resolve([]); }); }
        else { api.storage.local.set({ isaChats: value }); resolve(); }
      } catch (e) { resolve(get ? [] : undefined); }
    });
  }

  // ---------- the panel ----------
  function build() {
    if (host) return;
    host = h('div'); host.id = 'isa-ask-host';
    shadow = host.attachShadow({ mode: 'open' });
    var st = h('style'); st.textContent = ISA.css; shadow.appendChild(st);
    var panel = ui.panel = h('div', 'panel empty'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Isa');

    var head = h('div', 'head');
    var brand = h('div', 'brand', 'Isa');
    brand.appendChild(h('span', 'gpt', 'GPT')); head.appendChild(brand);
    head.appendChild(h('div', 'grow'));
    ui.bInspect = iconBtn('Reply inspector', ['M9 4H8a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h1', 'M15 4h1a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2h-1'], function () { show(view === 'inspect' ? 'chat' : 'inspect'); });
    // Compare: the panel widens to the left and two models answer the same question side by side.
    ui.bCompare = iconBtn('Compare models', ['M4 5h6v14H4z', 'M14 5h6v14h-6z'], function () { show(view === 'compare' ? 'chat' : 'compare'); });
    ui.bNew = iconBtn('New chat', ['M12 5v14', 'M5 12h14'], function () { startNewChat(); show('chat'); focusInput(); });
    ui.bHistory = iconBtn('History', ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4l3 2'], function () { show(view === 'history' ? 'chat' : 'history'); });
    ui.bSettings = iconBtn('Settings', ['M4 7h10', 'M18 7h2', 'M4 17h2', 'M10 17h10', 'M16 5v4', 'M8 15v4'], function () { show(view === 'settings' ? 'chat' : 'settings'); });
    ui.bClose = iconBtn('Close', ['M6 6l12 12', 'M18 6L6 18'], function () { setOpen(false); });
    [ui.bInspect, ui.bCompare, ui.bNew, ui.bHistory, ui.bSettings, ui.bClose].forEach(function (b) { head.appendChild(b); });
    panel.appendChild(head);

    var ow = h('div', 'orbwrap'), orb = h('div', 'orb');
    orb.appendChild(h('div', 'rib a')); orb.appendChild(h('div', 'rib b')); orb.appendChild(h('div', 'shine'));
    // A tap on the orb turns voice mode on or off (a drag only spins it).
    ui.orbEl = orb;
    if (ISA.speech.canListen()) {
      orb.tabIndex = 0; orb.setAttribute('role', 'button'); orb.setAttribute('aria-label', 'Voice mode'); orb.setAttribute('aria-pressed', 'false'); orb.title = 'Talk to Isa';
      orb.addEventListener('click', function () { if (!(ui.orb && ui.orb.dragged())) setVoice(!voiceMode); });
    }
    try { ui.orb = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : ISA.orb.mount(orb, 142); } catch (e) { ui.orb = null; }
    if (ui.orb) orb.classList.add('gl');
    ow.appendChild(orb);
    ui.vlabel = h('div', 'vlabel'); ui.vlabel.setAttribute('aria-live', 'polite'); ow.appendChild(ui.vlabel);
    // Voice mode: what you say shows under the orb while you say it, then rises into the orb as it is sent.
    ui.vcap = h('div', 'vcap'); ow.appendChild(ui.vcap);
    ow.appendChild(h('div', 'hello', 'Ask about what you\'re watching'));
    if (ISA.speech.canListen()) ow.appendChild(h('div', 'hint', 'Tap the orb to talk'));
    panel.appendChild(ow);

    ui.vChat = h('div', 'view on'); ui.vChat.setAttribute('aria-live', 'polite');
    ui.vHistory = h('div', 'view'); ui.vSettings = h('div', 'view'); ui.vInspect = h('div', 'view'); ui.vCompare = h('div', 'view cmp');
    [ui.vChat, ui.vHistory, ui.vSettings, ui.vInspect, ui.vCompare].forEach(function (v) { panel.appendChild(v); });

    buildTimeline(panel);
    ui.chips = h('div', 'chips'); panel.appendChild(ui.chips);
    var bar = ui.bar = h('div', 'bar');
    ui.input = h('input'); ui.input.type = 'text'; ui.input.id = 'isa-q'; ui.input.placeholder = 'Ask Isa'; ui.input.autocomplete = 'off';
    ui.input.setAttribute('aria-label', 'Ask Isa'); ui.input.maxLength = 2000;
    // Netflix moves focus back to its player now and then (when its controls show or hide). While you type here,
    // focus is put straight back, so the next key is not taken as a player shortcut (space would play the video).
    ui.input.addEventListener('blur', function (e) {
      if (!isOpen || (view !== 'chat' && view !== 'compare') || Date.now() - outsideDown < 600 || !document.hasFocus()) return;
      if (e.relatedTarget && shadow.contains(e.relatedTarget)) return;
      setTimeout(function () { if (isOpen && !shadow.activeElement && Date.now() - outsideDown > 600) try { ui.input.focus({ preventScroll: true }); } catch (x) { /* gone */ } }, 0);
    });
    ui.send = h('button', 'send'); ui.send.type = 'button';
    ui.send.addEventListener('click', function () { if (view === 'compare') { if (cmpBusy) cmpStop(); else submit(); } else if (busy) stop(); else submit(); });
    bar.appendChild(ui.input);
    // The mic is only there when this browser can listen.
    if (ISA.speech.canListen()) {
      ui.mic = h('button', 'mic'); ui.mic.type = 'button'; ui.mic.setAttribute('aria-label', 'Speak'); ui.mic.setAttribute('aria-pressed', 'false');
      ui.mic.appendChild(icon(['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5.5 11.5a6.5 6.5 0 0 0 13 0', 'M12 18v3']));
      ui.mic.addEventListener('click', function () { if (voiceMode) return setVoice(false); if (hearing) hearing.finish(); else startListening(false); });
      bar.appendChild(ui.mic);
    }
    bar.appendChild(ui.send);
    panel.appendChild(bar);
    syncSend();

    shadow.appendChild(panel);
    shadow.addEventListener('pointerdown', function (e) { if (ui.openMenu && e.composedPath().indexOf(ui.openMenu.menu) === -1 && e.composedPath().indexOf(ui.openMenu.btn) === -1) closeMenu(); }, true);
    // Clicks and scrolling in the panel are the panel's own: the player underneath must not pause or seek.
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'contextmenu', 'touchstart', 'touchend'].forEach(function (t) {
      host.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true });
    });
    renderChips();
  }
  function setSendIcon(stopIcon) {
    clear(ui.send);
    ui.send.setAttribute('aria-label', stopIcon ? 'Stop' : 'Send');
    ui.send.appendChild(stopIcon ? icon(['M7 7h10v10H7z'], true) : icon(['M12 19V5', 'M6 11l6-6 6 6']));
  }
  function syncSend() { if (ui.send) setSendIcon(view === 'compare' ? !!cmpBusy : !!busy); }
  function focusInput() { if (ui.input && (view === 'chat' || view === 'compare')) setTimeout(function () { try { ui.input.focus({ preventScroll: true }); } catch (e) { ui.input.focus(); } }, 30); }

  function mount() {
    var parent = document.fullscreenElement || document.webkitFullscreenElement || document.documentElement;
    if (parent.tagName === 'VIDEO') parent = document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }
  function playerRect() {
    var fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    var box = document.getElementById('movie_player');
    if (!box && /netflix\.com$/.test(location.hostname)) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    var r = (box || findVideo() || document.documentElement).getBoundingClientRect();
    return { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(innerWidth, r.right), bottom: Math.min(innerHeight, r.bottom) };
  }
  function place() {
    if (!host || !isOpen) return;
    var r = playerRect(), w = r.right - r.left, hgt = r.bottom - r.top;
    var gap = w < 560 ? 8 : 16, bottomGap = hgt < 460 ? 56 : 84;
    var pw = Math.min(view === 'compare' ? 820 : 372, Math.max(260, w - gap * 2));
    var ph = Math.min(view === 'compare' ? 920 : 720, Math.max(260, hgt - gap - bottomGap));
    var top = r.top + gap + Math.max(0, (hgt - gap - bottomGap - ph) / 2);
    // A player scrolled partly out of view: keep the panel on screen.
    if (top + ph > innerHeight - 8) ph = Math.max(220, innerHeight - 8 - top);
    var s = ui.panel.style;
    s.width = pw + 'px'; s.height = ph + 'px'; s.top = top + 'px'; s.left = Math.max(8, r.right - gap - pw) + 'px';
    ui.panel.classList.toggle('small', ph < 490);
    ui.panel.classList.toggle('tiny', ph < 355);
    ui.panel.classList.toggle('tight', pw < 600);
  }
  var placeTimer = 0, orbOff = 0;
  function setOpen(on) {
    build();
    isOpen = on;
    if (on) { mount(); place(); refreshSettings(); checkVideo(); }
    // The orb only draws while the panel is open.
    clearTimeout(orbOff);
    if (ui.orb) { if (on) ui.orb.start(); else orbOff = setTimeout(function () { if (!isOpen) ui.orb.stop(); }, 450); }
    if (!on) { if (voiceMode) setVoice(false); if (hearing) hearing.cancel(); hush(); }
    // The class goes on a frame later so the slide-in has a starting point.
    requestAnimationFrame(function () { ui.panel.classList.toggle('open', on); });
    clearInterval(placeTimer);
    if (on) { placeTimer = setInterval(function () { place(); checkVideo(); }, 500); focusInput(); }
    if (btn) btn.classList.toggle('isa-ask-on', on);
    if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function toggle() { setOpen(!isOpen); }
  addEventListener('resize', place);
  addEventListener('scroll', place, true);
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, function () { if (host && isOpen) { mount(); setTimeout(place, 60); setTimeout(place, 300); } });
  });

  var narrowTimer = 0;
  function show(v) {
    // Leaving Compare: the panel narrows first, then the view fades in at its final width (no text reflowing).
    if (view === 'compare' && v !== 'compare' && ui.panel) { ui.panel.classList.add('narrowing'); clearTimeout(narrowTimer); narrowTimer = setTimeout(function () { ui.panel.classList.remove('narrowing'); }, 700); }
    view = v;
    ui.timeline.hidden = v !== 'chat' && v !== 'compare';
    ui.undo.hidden = !ui.undo.onclick || ui.timeline.hidden;
    ui.reader.classList.toggle('on', v === 'reader');
    ui.latest.hidden = v !== 'chat' || following;
    ui.panel.classList.toggle('reading', v === 'reader');
    ui.vChat.classList.toggle('on', v === 'chat'); ui.vHistory.classList.toggle('on', v === 'history');
    ui.vSettings.classList.toggle('on', v === 'settings'); ui.vInspect.classList.toggle('on', v === 'inspect'); ui.vCompare.classList.toggle('on', v === 'compare');
    ui.bHistory.classList.toggle('on', v === 'history'); ui.bSettings.classList.toggle('on', v === 'settings'); ui.bInspect.classList.toggle('on', v === 'inspect'); ui.bCompare.classList.toggle('on', v === 'compare');
    ui.panel.classList.toggle('wide', v === 'compare');
    ui.input.placeholder = v === 'compare' ? 'Ask both models' : 'Ask Isa';
    ui.bar.style.display = v === 'chat' || v === 'compare' ? '' : 'none';
    ui.chips.style.display = v === 'chat' ? '' : 'none';
    ui.panel.classList.toggle('empty', v === 'chat' && !chat.turns.length && !busy);
    if (v === 'reader') readCaptions();
    if (v === 'history') renderHistory();
    if (v === 'settings') renderSettings();
    if (v === 'inspect') renderInspect();
    if (v === 'compare') renderCompare();
    syncSend(); place();
    if (v === 'chat' || v === 'compare') focusInput();
  }
  function orbState(s) {
    ui.panel.classList.toggle('think', s === 'think'); ui.panel.classList.toggle('speak', s === 'speak'); ui.panel.classList.toggle('hear', s === 'hear');
    if (ui.orb) ui.orb.set(s);
  }

  // ---------- settings ----------
  function refreshSettings() {
    return send({ isa: 'settings' }).then(function (s) {
      if (!s) return;
      settings = s;
      if (ui.bInspect) ui.bInspect.style.display = s.inspector ? '' : 'none';
      if (view === 'settings') renderSettings();
    });
  }
  function patch(p) { return send({ isa: 'set', patch: p }).then(function (s) { if (s) { settings = s; ui.bInspect.style.display = s.inspector ? '' : 'none'; } renderSettings(); }); }
  function row(label, control) { var r = h('div', 'row'); r.appendChild(h('div', '', label)); r.appendChild(control); return r; }
  function switchRow(label, on, onChange) {
    var b = h('button', 'sw' + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.setAttribute('aria-label', label);
    b.appendChild(h('i')); b.addEventListener('click', function () { onChange(!on); });
    return row(label, b);
  }
  var modelLists = {};
  function renderSettings() {
    var v = ui.vSettings; clear(v);
    if (!settings) { v.appendChild(h('div', 'note', 'Loading')); return; }
    var seg = h('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Provider');
    Object.keys(settings.providers).forEach(function (p) {
      var b = h('button', p === settings.provider ? 'on' : '', settings.providers[p].name); b.type = 'button';
      b.addEventListener('click', function () { patch({ provider: p }); }); seg.appendChild(b);
    });
    v.appendChild(seg);
    var prov = settings.providers[settings.provider], g = h('div', 'group');
    var sel = h('select'); sel.id = 'isa-model'; sel.setAttribute('aria-label', 'Model');
    var current = settings.models[settings.provider] || '';
    function fill(list) {
      clear(sel);
      var all = list.slice(); if (current && all.indexOf(current) === -1) all.unshift(current);
      if (!all.length) { var o0 = h('option', '', settings.provider === 'ollama' ? 'No models found' : 'No models'); o0.value = ''; sel.appendChild(o0); }
      all.forEach(function (m) { var o = h('option', '', ISA.providers.displayName(m)); o.value = m; if (m === current) o.selected = true; sel.appendChild(o); });
      if (!current && all.length) patch({ model: all[0] });
    }
    fill(modelLists[settings.provider] || prov.models);
    sel.addEventListener('change', function () { patch({ model: sel.value }); });
    g.appendChild(row('Model', sel));
    if (prov.needsKey) {
      // Not a password field: on a site where Chrome keeps a login (Netflix), a password field next to another text
      // field looks like a sign-in form, and Chrome filled the site's email and password into them. The key is
      // hidden with dots by CSS instead, and anything the browser fills in by itself is ignored.
      var key = h('input', 'secret'); key.type = 'text'; key.id = 'isa-key'; key.name = 'isa-api-key-' + Date.now().toString(36); key.autocomplete = 'off'; key.spellcheck = false;
      key.setAttribute('autocapitalize', 'off'); key.setAttribute('data-lpignore', 'true'); key.setAttribute('data-1p-ignore', 'true'); key.setAttribute('data-form-type', 'other');
      key.placeholder = settings.keys[settings.provider] || 'Paste key'; key.setAttribute('aria-label', prov.name + ' key');
      var filled = function () { try { return key.matches(':autofill') || key.matches(':-webkit-autofill'); } catch (e) { return false; } };
      var saveKey = function () { if (filled()) { key.value = ''; return; } var val = key.value.trim(); if (val) { delete modelLists[settings.provider]; patch({ key: val }).then(loadModels); } };
      key.addEventListener('change', saveKey);
      key.addEventListener('paste', function () { setTimeout(saveKey, 0); });
      g.appendChild(row('Key', key));
    }
    v.appendChild(g);
    var g2 = h('div', 'group');
    if (settings.provider !== 'ollama') g2.appendChild(switchRow('Web search', settings.search, function (on) { patch({ search: on }); }));
    g2.appendChild(switchRow('Reply inspector', settings.inspector, function (on) { patch({ inspector: on }); }));
    v.appendChild(g2);
    if (ui.modelNote) v.appendChild(h('div', 'note', ui.modelNote));
    if (!modelLists[settings.provider] && (!prov.needsKey || settings.keys[settings.provider])) loadModels();
  }
  function loadModels() {
    var p = settings.provider;
    return send({ isa: 'models' }).then(function (r) {
      if (!r || !settings || settings.provider !== p) return;
      modelLists[p] = r.models || []; ui.modelNote = r.error || '';
      if (view === 'settings') renderSettings();
    });
  }

  // ---------- the chat ----------
  // The three starting suggestions fit the moment: paused or playing, early or far in, captions or none.
  var lastInfo = null, startersShown = '';
  function starters() {
    var i = lastInfo || {}, out = [];
    if (scope !== 'all' && i.captionTracks && i.captionTracks.length) {
      return [scope === 'minute' ? 'Recap the last minute' : 'Catch me up so far', 'What did they just say?', 'Explain this scene'];
    }
    if (i.paused && i.time > 1) out.push('What am I looking at?');
    out.push(i.time > 120 ? 'Catch me up' : 'What is this video about?');
    if (i.captionTracks && i.captionTracks.length) out.push('What did they just say?');
    ['Who is on screen?', 'What is this video about?', 'Catch me up'].forEach(function (c) { if (out.length < 3 && out.indexOf(c) === -1) out.push(c); });
    return out.slice(0, 3);
  }
  function renderChips(list) {
    clear(ui.chips);
    var mine = list || (chat.turns.length ? [] : starters());
    startersShown = list || chat.turns.length ? '' : mine.join('|');
    mine.slice(0, 3).forEach(function (t) {
      var b = h('button', 'chip', t); b.type = 'button';
      b.addEventListener('click', function () { if (!busy) ask(t); });
      ui.chips.appendChild(b);
    });
  }
  // The scope applies at submission time. The reader stays local, even without a model key.
  var scope = 'all', following = true, readerSeq = 0;
  function buildTimeline(panel) {
    ui.reader = h('div', 'view reader'); panel.appendChild(ui.reader);
    ui.latest = h('button', 'latest', '↓ Latest'); ui.latest.hidden = true;
    ui.latest.onclick = function () { following = true; scrollDown(); focusInput(); };
    panel.appendChild(ui.latest);
    ui.vChat.addEventListener('scroll', function () {
      var box = ui.vChat;
      if (!box.clientHeight || view !== 'chat') return;
      following = box.scrollHeight - box.scrollTop - box.clientHeight < 36;
      ui.latest.hidden = following;
    });
    ui.undo = h('button', 'back undo'); ui.undo.hidden = true;
    panel.appendChild(ui.undo);
    var row = ui.timeline = h('div', 'timeline');
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Video context');
    var clock = ui.clock = h('button', 'clock', '0:00');
    clock.title = 'Search captions'; clock.setAttribute('aria-label', clock.title);
    clock.onclick = function () { show('reader'); };
    row.appendChild(clock);
    [['minute', 'Last 60s'], ['past', 'So far'], ['all', 'Full video']].forEach(function (pair) {
      var b = h('button', 'range', pair[1]);
      b.setAttribute('aria-pressed', String(scope === pair[0]));
      b.title = pair[0] === 'all' ? 'Use available video context and chat history' : 'Limit captions, omit web search and earlier chat';
      b.onclick = function () {
        scope = pair[0];
        if (!busy && !chat.turns.length) renderChips(null);
        row.querySelectorAll('.range').forEach(function (n) { n.setAttribute('aria-pressed', String(n === b)); });
        focusInput();
      };
      row.appendChild(b);
    });
    panel.appendChild(row);
  }
  function jumpTo(seconds) {
    var pos = lastInfo && lastInfo.time, key = currentKey;
    runActions([{ type: 'seek', value: seconds, text: '' }]).then(function (notes) {
      if (key !== currentKey || notes.length || !Number.isFinite(pos)) return;
      ui.undo.textContent = '↶ Return to ' + ISA.captions.stamp(pos);
      ui.undo.hidden = ui.timeline.hidden;
      ui.undo.onclick = function () {
        ui.undo.hidden = true; ui.undo.onclick = null;
        if (key === currentKey) runActions([{ type: 'seek', value: pos, text: '' }]);
        focusInput();
      };
    });
  }
  function readCaptions() {
    var seq = ++readerSeq, box = ui.reader;
    clear(box);
    var tools = h('div', 'readerTools'), back = h('button', 'back', '‹ Chat');
    back.onclick = function () { show('chat'); };
    var input = h('input'); input.type = 'search'; input.autocomplete = 'off';
    input.placeholder = 'Find in captions'; input.setAttribute('aria-label', input.placeholder);
    tools.appendChild(back); tools.appendChild(input); box.appendChild(tools);
    var status = h('div', 'count', 'Reading captions…'), list = h('div', 'cues');
    status.setAttribute('role', 'status'); box.appendChild(status); box.appendChild(list);
    input.focus({ preventScroll: true });
    gather(scope).then(function (ctx) {
      if (seq !== readerSeq || view !== 'reader') return;
      var key = currentKey, lines = ctx.lines || [];
      function draw() {
        var query = input.value.trim().toLowerCase();
        var matches = query ? lines.filter(function (l) { return l.t.toLowerCase().includes(query); }) : lines;
        var nearest = matches.findIndex(function (l) { return l.s > ctx.time; });
        if (nearest < 0) nearest = matches.length;
        var first = query ? 0 : Math.max(0, nearest - 4);
        clear(list); list.scrollTop = 0;
        status.textContent = !lines.length ? (ctx.scope ? 'No captions in this range. Try Full video.' : 'No readable captions for this video.') :
          !matches.length ? 'No matches' : matches.length + (matches.length === 1 ? ' line' : ' lines') + ' · Select a line to jump';
        function page(start) {
          clear(list); list.scrollTop = 0;
          function nav(label, offset) {
            var link = h('button', 'back', label); link.onclick = function () { page(offset); }; list.appendChild(link);
          }
          if (start) nav('↑ Earlier', Math.max(0, start - 50));
          matches.slice(start, start + 50).forEach(function (l, i) {
            var cue = h('button', 'cue');
            if (!query && start + i === nearest - 1) cue.classList.add('here');
            cue.appendChild(h('span', 'tc', ISA.captions.stamp(l.s)));
            cue.appendChild(h('span', '', l.t));
            cue.onclick = function () {
              if (currentKey !== key) return;
              jumpTo(l.s); show('chat');
            };
            list.appendChild(cue);
          });
          if (start + 50 < matches.length) nav('Later ↓', start + 50);
        }
        page(first);
      }
      input.oninput = draw; draw();
    });
  }
  function scrollDown() {
    if (!following) return;
    ui.latest.hidden = true;
    ui.vChat.scrollTop = ui.vChat.scrollHeight;
  }
  function addQuestion(text) { following = true; var q = h('div', 'q', text); ui.vChat.appendChild(q); scrollDown(); return q; }
  // Plain text with **bold** and "- " list lines, built node by node.
  function renderText(box, text) {
    clear(box);
    var list = null;
    String(text || '').split(/\n+/).forEach(function (line) {
      var t = line.trim(); if (!t) return;
      var bullet = /^[-*•]\s+(.*)$/.exec(t), target;
      if (bullet) { if (!list) { list = h('ul'); box.appendChild(list); } target = h('li'); list.appendChild(target); t = bullet[1]; }
      else { list = null; target = h('p'); box.appendChild(target); }
      t.split(/(\*\*[^*]+\*\*)/).forEach(function (part) {
        if (!part) return;
        var b = /^\*\*([^*]+)\*\*$/.exec(part);
        if (b) target.appendChild(h('strong', '', b[1])); else target.appendChild(document.createTextNode(part));
      });
    });
  }
  function addAnswer() {
    var a = h('div', 'a'), status = h('div', 'status'), body = h('div', 'a');
    body.style.padding = '0';
    a.appendChild(status); a.appendChild(body); ui.vChat.appendChild(a); scrollDown();
    return { box: a, status: status, body: body };
  }
  function finishAnswer(slot, turn) {
    if (slot.status.parentNode) slot.status.remove();
    if (turn.failed) {
      clear(slot.body); slot.body.appendChild(h('p', 'err', turn.failed));
      if (turn.q && turn.q !== 'Spoken question') {
        var edit = h('button', 'back edit', 'Edit question');
        edit.onclick = function () { ui.input.value = turn.q; focusInput(); };
        slot.box.appendChild(edit);
      }
      jsonTag(slot.box, turn); scrollDown(); return;
    }
    renderText(slot.body, turn.reply.answer);
    (turn.notes || []).forEach(function (n) { slot.body.appendChild(h('p', 'err', n)); });
    if (turn.reply.moments && turn.reply.moments.length) {
      var ms = h('div', 'moments');
      turn.reply.moments.forEach(function (m) {
        var b = h('button', 'moment'); b.type = 'button';
        b.appendChild(h('span', '', m.label)); b.appendChild(h('span', 'tc', ISA.captions.stamp(m.seconds)));
        b.lastChild.style.flex = 'none';
        b.addEventListener('click', function () { jumpTo(m.seconds); });
        ms.appendChild(b);
      });
      slot.box.appendChild(ms);
    }
    var foot = h('div', 'foot'), srcBox = null;
    if (turn.sources && turn.sources.length) {
      var sb = h('button', '', 'Sources \u25b8'); sb.type = 'button'; sb.setAttribute('aria-expanded', 'false');
      srcBox = h('div', 'sources'); srcBox.style.display = 'none';
      turn.sources.slice(0, 8).forEach(function (s) {
        if (!/^https?:\/\//.test(s.url)) return;
        var l = h('a', '', s.title || s.url); l.href = s.url; l.target = '_blank'; l.rel = 'noopener noreferrer'; srcBox.appendChild(l);
      });
      sb.addEventListener('click', function () {
        var on = srcBox.style.display === 'none';
        srcBox.style.display = on ? '' : 'none'; sb.textContent = 'Sources ' + (on ? '\u25be' : '\u25b8'); sb.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) scrollDown();
      });
      foot.appendChild(sb);
    }
    foot.appendChild(h('div', 'grow'));
    if (turn.model) foot.appendChild(h('div', 'modelName', turn.model));
    if (turn.reply.answer) foot.appendChild(copyBtn(function () { return turn.reply.answer; }, 'Copy answer'));
    slot.box.appendChild(foot);
    if (srcBox) slot.box.appendChild(srcBox);
    jsonTag(slot.box, turn);
    scrollDown();
  }
  // The structured reply behind the answer, shown in the chat itself: a small tag saying whether the JSON passed
  // the schema check (first time, after the retry, or not at all), and one click opens the JSON and any error.
  function jsonTag(box, turn, always) {
    var c = turn.check;
    if (!c || !c.length || !(always || (settings && settings.inspector))) return;
    var ok = !turn.failed, label = ok ? (c.length > 1 ? 'JSON \u2713 valid after 1 retry' : 'JSON \u2713 valid') : 'JSON \u2717 rejected twice';
    var tag = h('button', 'jtag ' + (ok ? (c.length > 1 ? 'retry' : 'good') : 'bad'), label); tag.type = 'button'; tag.setAttribute('aria-expanded', 'false');
    var body = h('div', 'jbody'); body.style.display = 'none';
    var built = false;
    // Built on first open: what was sent (the whole conversation so far, as the model got it) and what came back.
    function build() {
      built = true;
      c.forEach(function (a, i) {
        body.appendChild(h('div', 'jline ' + (a.ok ? 'good' : 'bad'), 'Request ' + (i + 1) + ': reply ' + (a.ok ? 'valid' : 'rejected') + (a.damaged ? ' (broken on purpose)' : '') + (a.error ? ' \u00b7 ' + a.error : '')));
        if (a.request) {
          var req = typeof a.request === 'string' ? a.request : JSON.stringify(Object.assign(turn.model ? { model: turn.model } : {}, a.request), null, 2);
          var turns = typeof a.request === 'object' && a.request.messages ? a.request.messages.length : 0;
          body.appendChild(jblock('Sent to the model' + (turns ? ' \u00b7 ' + turns + ' message' + (turns > 1 ? 's' : '') : ''), req, true));
        }
        var raw = a.raw; try { raw = JSON.stringify(JSON.parse(a.raw), null, 2); } catch (e) { /* shown as it came */ }
        body.appendChild(jblock('Reply', raw || '(empty)', false));
      });
    }
    tag.addEventListener('click', function () { if (!built) build(); var on = body.style.display === 'none'; body.style.display = on ? '' : 'none'; tag.setAttribute('aria-expanded', on ? 'true' : 'false'); if (on && view === 'chat') scrollDown(); });
    box.appendChild(tag); box.appendChild(body);
  }
  // One JSON block with a title, a Copy button and, for the long request, a fold.
  function jblock(title, text, folded) {
    var wrap = h('div', 'jblock'), head = h('div', 'jhead');
    var t = h('button', 'jtitle', title); t.type = 'button'; t.setAttribute('aria-expanded', folded ? 'false' : 'true');
    head.appendChild(t); head.appendChild(h('div', 'grow')); head.appendChild(copyBtn(function () { return text; }, 'Copy JSON'));
    var pre = h('pre', 'jraw', text); if (folded) pre.style.display = 'none';
    t.addEventListener('click', function () { var on = pre.style.display === 'none'; pre.style.display = on ? '' : 'none'; t.setAttribute('aria-expanded', on ? 'true' : 'false'); });
    wrap.appendChild(head); wrap.appendChild(pre); return wrap;
  }
  function renderChat() {
    clear(ui.vChat);
    chat.turns.forEach(function (t) { addQuestion(t.q); finishAnswer(addAnswer(), t); });
    ui.panel.classList.toggle('empty', view === 'chat' && !chat.turns.length);
    var last = chat.turns[chat.turns.length - 1];
    renderChips(last && last.reply ? last.reply.follow_ups : null);
  }
  function startNewChat() {
    stop(true);
    chat = newChat(); videoKey = currentKey || videoKey;
    if (host) renderChat();
  }
  function saveChat() {
    if (!chat.turns.length) return;
    var saved = chat;
    store(true).then(function (list) {
      // Pictures stay in this chat only; they are not written to History.
      var copy = JSON.parse(JSON.stringify(saved, function (k, val) { return k === 'image' || k === 'check' ? undefined : val; }));
      list = [copy].concat(list.filter(function (c) { return c.id !== saved.id; })).slice(0, 200);
      store(false, list);
    });
  }

  // ---------- what is playing ----------
  var currentKey = '';
  // A different video means a fresh chat (the old one is in History).
  function checkVideo() {
    return pageReq('info', null, 1500).then(function (info) {
      if (!info) return null;
      var key = info.site + ':' + (info.id || info.title);
      currentKey = key; lastInfo = info;
      // Starting suggestions follow the player (paused, further in) while the chat is still empty.
      if (host && !busy && !chat.turns.length && view === 'chat' && startersShown && startersShown !== starters().join('|')) renderChips(null);
      if (ui.clock) ui.clock.textContent = ISA.captions.stamp(info.time || 0);
      if (videoKey && key !== videoKey) {
        stop(true); cmpStop(); cmpRounds = []; readerSeq++;
        chat = newChat();
        if (host) {
          ui.undo.onclick = null; ui.undo.hidden = true; ui.input.value = ''; renderChat(); syncSend();
          if (view === 'reader' || view === 'compare') show('chat');
        }
      }
      videoKey = key;
      return info;
    });
  }
  function gather(range) {
    return checkVideo().then(function (info) {
      info = info || { site: location.hostname, title: document.title, duration: 0, time: 0, paused: true };
      var key = currentKey;
      var caps = capCache.key === key && capCache.lines.length ? Promise.resolve(capCache)
        : pageReq('captions', null, 7000).then(function (c) {
          var lines = c && c.text ? ISA.captions.parseAny(c.text) : [];
          capCache = { key: key, lines: lines, lang: c ? c.lang : '' };
          return capCache;
        });
      return Promise.all([caps, send({ isa: 'fill' })]).then(function (r) {
        info.lines = r[0].lines; info.transcriptLang = r[0].lang;
        if (r[1] && r[1].state) info.fill = { on: !!r[1].state.fill, zoom: r[1].zoom || 1 };
        return ISA.captions.scopeVideo(info, range);
      });
    });
  }

  // ---------- a word in the subtitles ----------
  // Option-click a word in the subtitles on screen and Isa explains it in that line.
  var CAPTION_SEL = '.ytp-caption-segment, .player-timedtext-text-container span, .player-timedtext span';
  function wordsOf(text) {
    var out = [];
    try {
      var seg = new Intl.Segmenter(undefined, { granularity: 'word' }), it = seg.segment(text)[Symbol.iterator](), s;
      while (!(s = it.next()).done) if (s.value.isWordLike) out.push({ at: s.value.index, text: s.value.segment });
    } catch (e) {
      var re = /[^\s.,!?;:"()\[\]]+/g, m;
      while ((m = re.exec(text))) out.push({ at: m.index, text: m[0] });
    }
    return out;
  }
  function captionWordAt(x, y) {
    var els = document.querySelectorAll(CAPTION_SEL), found = null, lines = [];
    Array.prototype.forEach.call(els, function (el) {
      if (el.querySelector(CAPTION_SEL)) return;            // only the innermost pieces
      var t = el.textContent.trim(); if (t && lines.indexOf(t) === -1) lines.push(t);
      if (found) return;
      var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), node;
      while (!found && (node = w.nextNode())) {
        wordsOf(node.nodeValue).some(function (wd) {
          var r = document.createRange(); r.setStart(node, wd.at); r.setEnd(node, wd.at + wd.text.length);
          return Array.prototype.some.call(r.getClientRects(), function (b) {
            if (x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2) { found = wd.text; return true; }
            return false;
          });
        });
      }
    });
    return found ? { word: found, line: lines.join(' ').replace(/\s+/g, ' ').slice(0, 300) } : null;
  }
  addEventListener('click', function (e) {
    if (!e.altKey || e.button !== 0 || (host && e.composedPath().indexOf(host) !== -1)) return;
    var hit = captionWordAt(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (busy) return;
    pageReq('act', { type: 'pause', value: 0, text: '' }, 2000);
    setOpen(true);
    ask(hit.word === hit.line ? 'What does "' + hit.word + '" mean?' : 'What does "' + hit.word + '" mean in "' + hit.line + '"?');
  }, true);

  // ---------- a click on the video puts Isa away ----------
  // The click only closes the panel: it does not also pause or play the video underneath.
  addEventListener('click', function (e) {
    if (!isOpen || e.button !== 0 || e.altKey) return;
    var path = e.composedPath();
    if (host && path.indexOf(host) !== -1) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (btn && (t === btn || btn.contains(t))) return;
    // Buttons, sliders and the control bars keep working as usual with the panel open.
    if (t.closest('button, a, input, select, textarea, [role="button"], [role="slider"], [role="menu"], [role="menuitem"], .ytp-chrome-bottom, .ytp-chrome-top, .ytp-popup, .ytp-ce-element, [data-uia^="control"], [data-uia*="controls"], .isa-framex-btn')) return;
    var v = mainVideo(), r = v && v.getBoundingClientRect(), pr = playerRect();
    var inPlayer = e.clientX >= pr.left && e.clientX <= pr.right && e.clientY >= pr.top && e.clientY <= pr.bottom;
    var onVideo = t.tagName === 'VIDEO' || (r && inPlayer && (t.contains(v) || !!t.closest('#movie_player, .watch-video, [data-uia="player"], [data-uia="video-canvas"]')));
    if (!onVideo) return;
    e.preventDefault(); e.stopImmediatePropagation();
    setOpen(false);
  }, true);

  // ---------- voice ----------
  var hearing = null, talking = null, ducked = null;
  // The video goes quiet while Isa listens or talks, and comes back after.
  function duck(on) {
    var v = mainVideo();
    if (on) { if (v && !ducked && !v.muted && v.volume > 0.12) { ducked = { v: v, was: v.volume }; try { v.volume = 0.12; } catch (e) { ducked = null; } } }
    else if (ducked) { try { if (Math.abs(ducked.v.volume - 0.12) < 0.02) ducked.v.volume = ducked.was; } catch (e) { /* video gone */ } ducked = null; }
  }
  // Two ways to use the microphone, and they never mix:
  //  - the mic in the bar is dictation: your words are typed and sent, and the answer is text only;
  //  - the orb is voice mode: Isa listens, answers aloud, and listens again until the orb is tapped again.
  var voiceMode = false, transcribing = false;
  function setVoice(on) {
    if (on === voiceMode) return;
    if (on && !ISA.speech.canListen()) return;
    voiceMode = on;
    ui.panel.classList.toggle('voice', on);
    ui.orbEl.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) { show('chat'); if (busy) voiceLabel('Thinking'); else startListening(true); }
    else { if (hearing) hearing.cancel(); hush(); voiceLabel(''); caption(''); }
  }
  var capTimer = 0;
  function caption(t, sent) {
    if (!ui.vcap) return;
    clearTimeout(capTimer);
    if (sent) {
      if (!ui.vcap.textContent) return;
      ui.vcap.classList.add('sent'); if (ui.orb) ui.orb.pulse();
      capTimer = setTimeout(function () { ui.vcap.textContent = ''; ui.vcap.classList.remove('sent'); }, 520);
      return;
    }
    ui.vcap.classList.remove('sent'); ui.vcap.textContent = t;
  }
  function voiceLabel(t) { if (ui.vlabel) ui.vlabel.textContent = t; }
  function startListening(conversation) {
    if (busy || hearing || transcribing) return;
    hush(); if (conversation || view !== 'compare') show('chat');
    var forCompare = !conversation && view === 'compare';
    var typed = conversation ? '' : ui.input.value;
    duck(true); orbState('hear'); if (conversation) voiceLabel('Listening');
    if (ui.mic && !conversation) { ui.mic.classList.add('on'); ui.mic.setAttribute('aria-pressed', 'true'); }
    if (!conversation) ui.input.placeholder = 'Listening';
    caption('');
    // With a Gemini key the recording is written out a second time by the model, which hears names and
    // accents far better than the browser does; the browser's words are what shows while speaking.
    var better = !!(settings && settings.keys && settings.keys.gemini);
    hearing = ISA.speech.listen({
      record: better,
      // Voice mode hands over after a second of quiet; dictation waits a little longer for the next thought.
      quiet: conversation ? 1000 : 1600,
      onText: function (t) { if (conversation) caption(t); else ui.input.value = t; if (ui.orb) ui.orb.pulse(); },
      onLevel: function (v) { if (ui.orb) ui.orb.level(v); },
      onEnd: function (t, why, audio) {
        hearing = null; duck(false); orbState(''); if (ui.orb) ui.orb.level(0);
        if (ui.mic) { ui.mic.classList.remove('on'); ui.mic.setAttribute('aria-pressed', 'false'); }
        ui.input.placeholder = view === 'compare' ? 'Ask both models' : 'Ask Isa';
        var quit = function (say) { caption(''); ui.input.value = typed; if (conversation && voiceMode) setVoice(false); if (say) notice(say); };
        if (why === 'denied') return quit('Allow the microphone for this site to talk to Isa.');
        if (why === 'failed' && !audio) return quit('The microphone is not available here.');
        // Cancelled, or nothing was said: voice mode ends quietly rather than listening forever.
        if (why === 'cancelled' || (!t && !audio)) return quit('');
        if (!conversation) ui.input.value = '';
        // Dictated in Compare: the words (written out again by Gemini when there is a recording) go to both models.
        if (forCompare) {
          if (!audio) return t ? askCompare(t) : quit('');
          ui.input.placeholder = 'Writing it down';
          return send({ isa: 'stt', audio: audio, hint: lastInfo ? lastInfo.title || '' : '' }).then(function (r) {
            ui.input.placeholder = 'Ask both models';
            var words = (r && r.text) || t; if (words) askCompare(words); else quit('');
          });
        }
        if (conversation && !voiceMode) return caption('');
        if (conversation) { if (!ui.vcap.textContent) caption('…'); caption('', true); voiceLabel('Thinking'); }
        // Short commands ("pause") are done at once from the browser's words. Anything else goes with the
        // recording, so the model that answers also hears exactly what was said.
        if (t && ISA.commands.parse(t)) return ask(t, conversation);
        ask(t, conversation, audio);
      }
    });
    if (!hearing) { duck(false); orbState(''); if (ui.mic) ui.mic.classList.remove('on'); if (conversation) setVoice(false); }
  }
  // A quiet line in the chat that is not part of the conversation.
  function notice(text) { var n = h('div', 'a'); n.appendChild(h('p', 'err', text)); ui.vChat.appendChild(n); ui.panel.classList.remove('empty'); scrollDown(); }
  function sayAnswer(text) {
    var again = function () { if (voiceMode && isOpen && !busy && !hearing) startListening(true); };
    text = ISA.speech.plain(text);
    if (!text) return again();
    var mine = talking = { id: 's' + (++askSeq), stop: function () {}, player: null, local: false };
    var level = function (v) { if (ui.orb && talking === mine) ui.orb.level(v); };
    var over = function () {
      if (talking !== mine) return;
      talking = null; duck(false); if (!busy) orbState(''); if (ui.orb) ui.orb.level(0);
      again();                                       // her turn is over: in voice mode it is yours again
    };
    var started = function () { duck(true); orbState('speak'); voiceLabel('Speaking'); };
    // The computer's own voice, when the natural one can't be had.
    mine.fallback = function () {
      if (talking !== mine || mine.local) return;
      mine.local = true;
      var p = ISA.speech.sayLocal(text, level);
      if (!p) return over();
      mine.stop = p.stop; started(); p.done.then(over);
    };
    // Pieces of her voice arrive over the port (see onPort) and play as they come.
    mine.piece = function (data, rate) {
      if (talking !== mine || mine.local) return;
      if (!mine.player) { mine.player = ISA.speech.player(level); if (!mine.player) return mine.fallback(); mine.stop = mine.player.stop; started(); mine.player.done.then(over); }
      mine.player.push(data, rate);
    };
    mine.last = function (ok) { if (talking !== mine || mine.local) return; if (mine.player && mine.player.pieces) mine.player.end(); else mine.fallback(); };
    try { connect().postMessage({ t: 'say', id: mine.id, text: text }); } catch (e) { mine.fallback(); }
    // Nothing after three seconds: don't leave her silent.
    setTimeout(function () { if (talking === mine && !mine.player && !mine.local) mine.fallback(); }, 3000);
  }
  // Stops Isa talking.
  function hush() {
    if (!talking) return;
    var t = talking; talking = null; t.stop();
    try { if (port) port.postMessage({ t: 'hush' }); } catch (e) { /* gone */ }
    duck(false); if (ui.orb) ui.orb.level(0); if (!busy) orbState('');
  }

  // ---------- seeing the picture ----------
  // Questions that are plainly about what is on screen get the frame with the first request. For the
  // rest, the model asks for it when it needs it (the "look" action).
  var VISUAL = /\b(who(?:'s| is| are|se)?\b.{0,24}\b(this|that|he|she|they|these|those|guy|man|woman|girl|boy|person|people|actor|actress|on screen|speaking|talking)|what(?:'s| is| are)? (this|that|these|those|he|she|they|it)\b|on (the )?screen|in (the|this) (frame|shot|scene|picture|image|background)|look(s|ing)? (at|like)|see (this|that|the)|can you see|wearing|holding|what colou?r|read (this|that|the)|what does (it|that|this|the sign|the text) say|where is (this|that)|what (place|city|car|brand|logo|game|animal|plant|building|song is playing)|describe|this (frame|shot|scene|guy|man|woman|person|place|thing))\b/i;

  function mainVideo() {
    var best = null, area = 0;
    Array.prototype.forEach.call(document.querySelectorAll('video'), function (v) {
      var r = v.getBoundingClientRect(), a = r.width * r.height;
      if (a > area && v.readyState >= 2) { best = v; area = a; }
    });
    return best;
  }
  // True when a canvas is (nearly) all black: what a protected video gives when it is read.
  function blank(cv) {
    try {
      var s = document.createElement('canvas'); s.width = 32; s.height = 18;
      var c = s.getContext('2d'); c.drawImage(cv, 0, 0, 32, 18);
      var d = c.getImageData(0, 0, 32, 18).data, top = 0;
      for (var i = 0; i < d.length; i += 4) top = Math.max(top, d[i], d[i + 1], d[i + 2]);
      return top < 14;
    } catch (e) { return true; }
  }
  function toImage(cv) {
    try { var u = cv.toDataURL('image/jpeg', 0.82), k = u.indexOf(','); return k > 0 ? { mime: 'image/jpeg', data: u.slice(k + 1) } : null; }
    catch (e) { return null; }
  }
  function sized(w, hgt) {
    var k = Math.min(1, 1024 / Math.max(1, w)), cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(w * k)); cv.height = Math.max(2, Math.round(hgt * k));
    return cv;
  }
  // The frame on screen as { mime, data }, or null when the site does not let it be read.
  function grabFrame() {
    var v = mainVideo();
    if (!v) return Promise.resolve(null);
    try {
      if (v.videoWidth) {
        var cv = sized(v.videoWidth, v.videoHeight);
        cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
        if (!blank(cv)) { var img = toImage(cv); if (img) return Promise.resolve(img); }
      }
    } catch (e) { /* protected or cross-origin: try the tab picture */ }
    // Second way: a picture of the tab with Isa hidden for a moment, cut down to the video.
    return new Promise(function (resolve) {
      // Opacity, not visibility: parts of the panel set their own visibility and would stay in the picture.
      if (host) host.style.opacity = '0';
      var back = function () { if (host) host.style.opacity = ''; };
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        send({ isa: 'shot' }).then(function (r) {
          back();
          if (!r || !r.url) return resolve(null);
          var im = new Image();
          im.onload = function () {
            try {
              var k = im.naturalWidth / Math.max(1, window.innerWidth), b = v.getBoundingClientRect();
              var x = Math.max(0, b.left), y = Math.max(0, b.top), w = Math.min(window.innerWidth, b.right) - x, hh = Math.min(window.innerHeight, b.bottom) - y;
              if (w < 40 || hh < 40) return resolve(null);
              var out = sized(w * k, hh * k);
              out.getContext('2d').drawImage(im, x * k, y * k, w * k, hh * k, 0, 0, out.width, out.height);
              resolve(blank(out) ? null : toImage(out));
            } catch (e) { resolve(null); }
          };
          im.onerror = function () { resolve(null); };
          im.src = r.url;
        }, function () { back(); resolve(null); });
      }); });
    });
  }

  // ---------- acting on the player ----------
  function runActions(actions) {
    var notes = [], chain = Promise.resolve();
    (actions || []).forEach(function (a) {
      chain = chain.then(function () {
        var fill = a.type === 'fill_on' ? { fill: true, mode: 'fill' } : a.type === 'fill_off' ? { fill: false }
          : a.type === 'set_zoom' ? { fill: true, mode: 'zoom', zoom: a.value / 100 } : null;
        if (fill) return send({ isa: 'fill', changes: fill }).then(function (r) { if (!r) notes.push('Fill screen did not answer.'); });
        return pageReq('act', a, 3000).then(function (r) { if (!r) notes.push('The player did not answer.'); else if (!r.ok && r.note) notes.push(r.note); });
      });
    });
    return chain.then(function () { return notes; });
  }

  // ---------- asking ----------
  function connect() {
    if (port) return port;
    port = api.runtime.connect({ name: 'isa' });
    port.onMessage.addListener(onPort);
    port.onDisconnect.addListener(function () {
      port = null;
      if (busy) endTurn(busy, { failed: 'The connection was lost. Try again.' });
    });
    return port;
  }
  function onPort(m) {
    if (m && (m.t === 'audio' || m.t === 'audioEnd')) {
      if (talking && talking.id === m.id) { if (m.t === 'audio') talking.piece(m.data, m.rate); else talking.last(m.ok); }
      return;
    }
    if (!busy || !m || m.id !== busy.id) return;
    // The words of a spoken question, once they are known, replace the browser's rough guess in the chat.
    if (m.t === 'heard') { if (m.text) { busy.q = m.text; busy.qEl.textContent = m.text; } return; }
    if (m.t === 'look') {
      // The model asked to see the frame.
      var lb = busy; lb.slot.status.textContent = 'Looking';
      if (!lb.slot.status.parentNode) lb.slot.box.insertBefore(lb.slot.status, lb.slot.body);
      clear(lb.slot.body); orbState('think');
      grabFrame().then(function (img) { if (busy !== lb) return; lb.image = img; try { port.postMessage({ t: 'frame', id: lb.id, image: img }); } catch (e) { /* gone */ } });
    } else if (m.t === 'delta') {
      if (m.answer) { if (busy.slot.status.parentNode) busy.slot.status.remove(); orbState('speak'); if (ui.orb) ui.orb.pulse(); renderText(busy.slot.body, m.answer); scrollDown(); }
    } else if (m.t === 'stage') {
      if (m.what === 'search' && busy.slot.status.parentNode) busy.slot.status.textContent = 'Searching the web';
    } else if (m.t === 'retry') {
      // The first reply failed its check: what was shown is withdrawn, and the second try takes its place.
      clear(busy.slot.body); busy.slot.box.insertBefore(busy.slot.status, busy.slot.body);
      busy.slot.status.textContent = 'Checking the answer'; orbState('think');
    } else if (m.t === 'done') {
      var b = busy, res = m.result;
      inspected.unshift({ q: b.q, attempts: res.attempts || [], ok: res.ok, when: Date.now() }); inspected = inspected.slice(0, 10);
      if (view === 'inspect') renderInspect();
      if (res.reply && typeof res.reply.heard === 'string') { if (res.reply.heard.trim()) { b.q = res.reply.heard.trim(); b.qEl.textContent = b.q; } delete res.reply.heard; }
      if (!b.q) { b.q = 'Spoken question'; b.qEl.textContent = b.q; }
      // What the schema check found, for the JSON tag under the answer (Assignment version).
      var check = (res.attempts || []).map(function (a) { return { ok: a.ok, error: a.error || '', raw: String(a.raw || '').slice(0, 6000), damaged: a.damaged || '', request: a.request || null }; });
      if (!res.ok) return endTurn(b, { failed: res.error, check: check, model: res.model });
      var actions = res.reply.actions;
      var guard = actions.length ? checkVideo() : Promise.resolve(true);
      guard.then(function (same) {
        if (busy !== b) return;
        if (!same) return endTurn(b, { failed: 'Could not verify the current video.' });
        runActions(actions).then(function (notes) {
          endTurn(b, { reply: res.reply, sources: res.sources, model: res.model, notes: notes, image: res.looked ? b.image : null, check: check });
        });
      });
    } else if (m.t === 'error') endTurn(busy, { failed: m.message });
    else if (m.t === 'stopped') endTurn(busy, { failed: 'Stopped.' });
  }
  function endTurn(b, turn) {
    if (busy !== b) return;
    busy = null;
    turn.q = b.q; chat.turns.push(turn);
    finishAnswer(b.slot, turn);
    orbState(''); syncSend();
    renderChips(turn.reply ? turn.reply.follow_ups : []);
    scrollDown();
    saveChat();
    // A question asked aloud is answered aloud.
    // Only voice mode talks. A failed turn in voice mode goes straight back to listening.
    if (voiceMode && isOpen) { if (b.spoken && turn.reply) sayAnswer(turn.reply.answer); else if (b.spoken) setVoice(false); }
  }
  function stop(discard) {
    if (!busy) return;
    if (port) try { port.postMessage({ t: 'stop' }); } catch (e) { /* gone */ }
    // The user can cancel while captions or a frame are still loading, before a port exists.
    if (discard) { busy = null; syncSend(); }
    else endTurn(busy, { failed: 'Stopped.' });
  }
  function submit() {
    // Send while the mic is on means "I'm done talking": the words go once, through the listening path.
    if (hearing) { hearing.finish(); return; }
    if (transcribing) return;
    var t = ui.input.value.trim();
    if (view === 'compare') { if (!t || cmpBusy) return; ui.input.value = ''; return askCompare(t); }
    if (!t || busy) return;
    // Typing is not voice mode.
    if (voiceMode) setVoice(false);
    ui.input.value = ''; ask(t);
  }
  function onKey(e) {
    if (e.key === 'Escape' && view === 'reader') { e.preventDefault(); show('chat'); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.composedPath()[0] === ui.orbEl) {
      e.preventDefault(); if (!e.repeat) setVoice(!voiceMode); return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (ui.openMenu || (e.composedPath()[0].classList && e.composedPath()[0].classList.contains('cbtn')))) {
      e.preventDefault();
      if (!ui.openMenu) { e.composedPath()[0].click(); return; }
      var opts = Array.prototype.slice.call(ui.openMenu.menu.querySelectorAll('.copt')), i = opts.indexOf(shadow.activeElement);
      var n = opts[Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (n) { n.focus({ preventScroll: true }); var mn = ui.openMenu.menu; if (n.offsetTop < mn.scrollTop) mn.scrollTop = n.offsetTop - 30; else if (n.offsetTop + n.offsetHeight > mn.scrollTop + mn.clientHeight) mn.scrollTop = n.offsetTop + n.offsetHeight - mn.clientHeight + 6; }
      return;
    }
    if (e.key === 'Escape' && ui.openMenu) { var mb = ui.openMenu.btn; closeMenu(); mb.focus({ preventScroll: true }); return; }
    if (e.key === 'Escape' && view === 'compare') { if (cmpBusy) cmpStop(); else show('chat'); return; }
    if (e.key === 'Escape') { if (voiceMode) setVoice(false); else if (hearing) hearing.cancel(); else if (talking) hush(); else if (busy) stop(); else setOpen(false); return; }
    if (e.key === 'Enter' && !e.isComposing && e.composedPath()[0] === ui.input) { e.preventDefault(); submit(); }
  }
  // What Isa shows while she works says what she is doing for this request, not one line for everything.
  var ACTING = /\b(play|pause|resume|stop|skip|rewind|go (back|to|forward)|jump|seek|speed|faster|slower|volume|louder|quieter|mute|unmute|subtitles?|captions?|audio|fill|zoom|full ?screen|restart|turn (on|off))\b/i;
  var SAID = /\b(sa(y|id|ys|ying)|recap|catch me up|summar|so far|happen|missed|explain|mean|quote|line|talk(ing|ed)? about|mention|what is this (video|about)|about\??$|why did|what did|when d(o|id|oes)|where d(o|id|oes) (he|she|they) (say|talk))\b/i;
  function statusFor(text, ctx) {
    if (ACTING.test(text) && text.length < 90) return 'On it';
    if (VISUAL.test(text)) return 'Looking';
    if (ctx.lines && ctx.lines.length && SAID.test(text)) return /recap|catch me up|so far|summar|missed/i.test(text) ? 'Going through the video' : 'Reading the captions';
    return 'Thinking';
  }

  function ask(text, spoken, audio) {
    if (busy) return;
    hush();
    show('chat');
    ui.panel.classList.remove('empty');
    var qEl = addQuestion(text || '\u2026'); renderChips([]);
    var b = busy = { id: 'a' + (++askSeq), q: text, qEl: qEl, scope: scope, slot: addAnswer(), spoken: !!spoken };
    // Short commands are done on the spot, without the model.
    var quick = text ? ISA.commands.parse(text) : null;
    if (quick) {
      return runActions(quick.actions).then(function (notes) {
        endTurn(b, { reply: { answer: notes.length ? notes.join(' ') : quick.say, moments: [], actions: quick.actions, follow_ups: [] }, quick: true });
      });
    }
    syncSend(); orbState('think'); b.slot.status.textContent = 'Thinking'; if (voiceMode) voiceLabel('Thinking');
    refreshSettings().then(function () {
      if (busy !== b) return;
      if (settings && !settings.ready) { endTurn(b, { failed: 'Add your ' + settings.providers[settings.provider].name + ' key in Settings.' }); show('settings'); return; }
      return gather(b.scope).then(function (ctx) {
        if (busy !== b) return;
        if (!chat.turns.length) { chat.videoId = ctx.id || ''; chat.site = ctx.site; chat.title = ctx.title; chat.when = Date.now(); }
        b.slot.status.textContent = statusFor(text, ctx);
        var told = ctx.scope ? [] : chat.turns.filter(function (t) { return t.reply && !t.quick; }).slice(-8), lastPic = -1;
        told.forEach(function (t, i) { if (t.image) lastPic = i; });
        var history = told.map(function (t, i) { return { q: t.q, a: JSON.stringify(t.reply), image: i === lastPic ? t.image : null }; });
        var mode = breakNext; breakNext = '';
        var go = function (img) {
          if (busy !== b) return;
          b.image = img || null;
          try { connect().postMessage({ t: 'ask', id: b.id, question: text, context: ctx, history: history, breakMode: mode, image: b.image, audio: audio || '', hint: [ctx.title, ctx.channel].filter(Boolean).join(', ') }); }
          catch (e) { port = null; endTurn(b, { failed: 'The extension was updated. Reload the page.' }); }
        };
        if (VISUAL.test(text)) { b.slot.status.textContent = 'Looking'; return grabFrame().then(go); }
        go(null);
      });
    });
  }

  // ---------- compare ----------
  // One question, two models, side by side: the same video context and (when "Frame" is on) the same picture of
  // the frame go to both. Each column shows its answer as it arrives, then its time, tokens, cost and JSON check.
  // Nothing is done to the player from here; a moment can still be clicked to jump there.
  var cmpRounds = [], cmpBusy = null, cmpPort = null, cmpLists = {}, cmpPicks = null, cmpFrame = true, cmpSeq = 0;
  function cmpStore(value) {
    return new Promise(function (resolve) {
      try {
        if (value === undefined) { var p = api.storage.local.get('isaCompare', function (o) { if (!p || !p.then) resolve((o && o.isaCompare) || {}); }); if (p && p.then) p.then(function (o) { resolve((o && o.isaCompare) || {}); }, function () { resolve({}); }); }
        else { api.storage.local.set({ isaCompare: value }); resolve(); }
      } catch (e) { resolve({}); }
    });
  }
  function cmpSave() { cmpStore({ picks: cmpPicks, frame: cmpFrame }); }
  // Models that make pictures, sound or transcripts, or drive a robot, can't answer a question here.
  var NOT_CHAT = /banana|image|tts|transcribe|live|robotics|computer-use|customtools|embedding|decision|genie|veo|lyria|imagen/i;
  function cmpReady(p) { var P = settings && settings.providers[p]; return !!P && (!P.needsKey || !!settings.keys[p]); }
  // The models that can answer: every provider with a key (Ollama when it runs on this computer).
  function cmpLoadLists() {
    return Promise.all(Object.keys(settings.providers).filter(function (p) { return cmpReady(p) && !cmpLists[p]; }).map(function (p) {
      return send({ isa: 'models', provider: p }).then(function (r) { cmpLists[p] = (r && r.models && r.models.length ? r.models : settings.providers[p].models).filter(function (m) { return !NOT_CHAT.test(m); }).slice(0, 40); });
    }));
  }
  function cmpDefaults() {
    var a = { provider: settings.provider, model: settings.models[settings.provider] };
    var list = cmpLists[a.provider] || [], other = list.filter(function (m) { return m !== a.model; });
    var lite = other.filter(function (m) { return /lite|haiku|mini|flash/i.test(m); })[0];
    return [a, { provider: a.provider, model: lite || other[0] || a.model }];
  }
  function cmpLabel(pick) { return pick ? ISA.providers.displayName(pick.model) : ''; }
  function renderCompare() {
    var v = ui.vCompare;
    if (!settings) { clear(v); v.appendChild(h('div', 'note', 'Loading')); return refreshSettings().then(function () { if (view === 'compare') renderCompare(); }); }
    Promise.all([cmpStore(), cmpLoadLists()]).then(function (r) {
      if (view !== 'compare') return;
      var saved = r[0] || {};
      if (!cmpPicks) { cmpPicks = saved.picks && saved.picks.length === 2 ? saved.picks : cmpDefaults(); if (saved.frame === false) cmpFrame = false; }
      drawCompare();
    });
  }
  // A model menu of our own (the system's dropdown can't be styled): the button shows the model and its price;
  // the list drops open with a short fade, grouped by provider, and works with the arrow keys, Enter and Escape.
  function priceOf(m) {
    var P = (settings && settings.prices) || {}, id = String(m || '').replace(/^models\//, '');
    return P[id] || null;
  }
  function priceText(pick) {
    if (!pick) return '';
    if (pick.provider === 'ollama') return 'Free, on this computer';
    var p = priceOf(pick.model);
    return p ? '$' + p.input.toFixed(2) + ' in \u00b7 $' + p.output.toFixed(2) + ' out per 1M tokens' : 'Price not listed';
  }
  function closeMenu() {
    var m = ui.openMenu; if (!m) return;
    ui.openMenu = null; m.menu.classList.remove('open'); m.btn.setAttribute('aria-expanded', 'false');
    setTimeout(function () { if (ui.openMenu !== m && m.menu.parentNode) m.menu.remove(); }, 180);
  }
  function modelMenu(side) {
    var slot = h('div', 'cslot' + (side ? ' b' : ''));
    var btn = h('button', 'cbtn'); btn.type = 'button'; btn.id = 'isa-cmp-' + (side ? 'b' : 'a');
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Model ' + (side ? 'B' : 'A'));
    btn.appendChild(h('span', 'ctag', side ? 'B' : 'A'));
    var txt = h('span', 'ctxt'), nm = h('span', 'cname', cmpLabel(cmpPicks[side])), pr = h('span', 'cprice', priceText(cmpPicks[side]));
    txt.appendChild(nm); txt.appendChild(pr); btn.appendChild(txt);
    btn.appendChild(icon(['M6 9l6 6 6-6']));
    btn.dataset.value = cmpPicks[side] ? cmpPicks[side].provider + '|' + cmpPicks[side].model : '';
    slot.appendChild(btn);
    function choose(pick) {
      cmpPicks[side] = pick; cmpSave();
      nm.textContent = cmpLabel(pick); pr.textContent = priceText(pick); btn.dataset.value = pick.provider + '|' + pick.model;
      closeMenu(); btn.focus({ preventScroll: true });
    }
    btn.addEventListener('click', function () {
      if (ui.openMenu && ui.openMenu.btn === btn) return closeMenu();
      closeMenu();
      Array.prototype.forEach.call(slot.querySelectorAll('.cmenu'), function (old) { old.remove(); });
      var menu = h('div', 'cmenu'); menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', 'Model ' + (side ? 'B' : 'A'));
      var cur = cmpPicks[side], opts = [];
      Object.keys(settings.providers).forEach(function (p) {
        if (!cmpReady(p)) return;
        var list = (cmpLists[p] || []).slice();
        if (cur && cur.provider === p && list.indexOf(cur.model) === -1) list.unshift(cur.model);
        if (!list.length) return;
        menu.appendChild(h('div', 'cgroup', settings.providers[p].name));
        list.forEach(function (m) {
          var pick = { provider: p, model: m }, on = cur && cur.provider === p && cur.model === m;
          var o = h('button', 'copt' + (on ? ' on' : '')); o.type = 'button'; o.setAttribute('role', 'option'); o.setAttribute('aria-selected', on ? 'true' : 'false');
          o.dataset.value = p + '|' + m;
          var t = h('span', 'ctxt'); t.appendChild(h('span', 'cname', ISA.providers.displayName(m))); t.appendChild(h('span', 'cprice', priceText(pick)));
          o.appendChild(t); o.appendChild(icon(['M5 12l5 5L19 7']));
          o.addEventListener('click', function () { choose(pick); });
          menu.appendChild(o); opts.push(o);
        });
      });
      slot.appendChild(menu);
      ui.openMenu = { menu: menu, btn: btn };
      btn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(function () {
        menu.classList.add('open');
        var sel = menu.querySelector('.copt.on') || opts[0];
        if (sel) { sel.focus({ preventScroll: true }); menu.scrollTop = Math.max(0, sel.offsetTop - menu.clientHeight / 2 + sel.offsetHeight / 2); }
      });
    });
    return slot;
  }
  function drawCompare() {
    closeMenu();
    var v = ui.vCompare; clear(v);
    var top = h('div', 'ctop');
    top.appendChild(modelMenu(0)); top.appendChild(modelMenu(1));
    var fr = h('button', 'cfr' + (cmpFrame ? ' on' : '')); fr.type = 'button'; fr.setAttribute('aria-pressed', cmpFrame ? 'true' : 'false');
    fr.title = 'Send the frame on screen with each question';
    fr.appendChild(icon(['M4 7V5a1 1 0 0 1 1-1h2', 'M17 4h2a1 1 0 0 1 1 1v2', 'M20 17v2a1 1 0 0 1-1 1h-2', 'M7 20H5a1 1 0 0 1-1-1v-2', 'M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0'])); fr.appendChild(h('span', '', 'Frame'));
    fr.addEventListener('click', function () { cmpFrame = !cmpFrame; fr.classList.toggle('on', cmpFrame); fr.setAttribute('aria-pressed', cmpFrame ? 'true' : 'false'); cmpSave(); });
    top.appendChild(fr);
    if (cmpRounds.length) {
      var cl = h('button', 'clearall', 'Clear'); cl.type = 'button';
      cl.addEventListener('click', function () { if (cmpBusy) cmpStop(); cmpRounds = []; drawCompare(); focusInput(); });
      top.appendChild(cl);
    }
    v.appendChild(top);
    ui.cList = h('div', 'clist'); v.appendChild(ui.cList);
    if (!cmpRounds.length) ui.cList.appendChild(h('div', 'note cempty', 'Ask both models about what\'s on screen'));
    cmpRounds.forEach(function (r) { drawRound(r); });
    ui.cList.scrollTop = ui.cList.scrollHeight;
  }
  function usd(c) { return c == null ? '\u2013' : c === 0 ? 'Free' : c < 0.0001 ? '< $0.0001' : '$' + c.toFixed(c < 0.01 ? 4 : 3); }
  function secs(ms) { return ms == null ? '\u2013' : (ms / 1000).toFixed(1) + ' s'; }
  function frameTag(r) {
    var fl = r.el && r.el.querySelector('.cq'); if (!fl) return;
    var old = fl.querySelector('.cfrm'); if (old) old.remove();
    if (r.framed) fl.appendChild(h('span', 'cfrm' + (r.framed === 'none' ? ' off' : ''), r.framed === 'none' ? 'frame not readable' : 'with frame'));
  }
  // A round: the question, then one grid with three rows (model, answer, numbers) so the numbers of both
  // answers always sit on the same line, however long either answer is.
  function drawRound(r) {
    var box = h('div', 'cround'); r.el = box;
    var qline = h('div', 'cq'); qline.appendChild(h('span', '', r.q)); box.appendChild(qline);
    var grid = h('div', 'cgrid'); box.appendChild(grid);
    var cells = r.sides.map(function (sd, i) {
      var k = i ? ' sb' : ' sa', head = h('div', 'ccell top' + k), body = h('div', 'ccell mid a' + k), stats = h('div', 'ccell bot' + k);
      head.appendChild(h('span', 'ctag', i ? 'B' : 'A')); head.appendChild(h('b', '', cmpLabel(sd.pick)));
      head.appendChild(h('div', 'grow')); var badges = h('div', 'cbadges'); head.appendChild(badges);
      // The JSON of an answer opens below both columns, full width, so the other column keeps its shape.
      var jslot = h('div', 'cjslot' + k);
      return { head: head, body: body, stats: stats, badges: badges, jslot: jslot, side: i, pick: sd.pick };
    });
    ['head', 'body', 'stats', 'jslot'].forEach(function (part) { cells.forEach(function (c) { grid.appendChild(c[part]); }); });
    r.cols = cells;
    r.sides.forEach(function (sd, i) { fillSide(cells[i], sd); });
    markWinners(r);
    ui.cList.appendChild(box);
    frameTag(r);
  }
  function metric(label, value, cls) { var m = h('div', 'cm' + (cls ? ' ' + cls : '')); m.appendChild(h('span', 'cml', label)); m.appendChild(h('span', 'cmv', value)); return m; }
  function copyText(text, btn) {
    var done = function () { var was = btn.getAttribute('aria-label'); btn.classList.add('done'); btn.title = 'Copied'; setTimeout(function () { btn.classList.remove('done'); btn.title = was; }, 1200); };
    var fallback = function () {
      try { var t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0;left:-9999px'; shadow.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch (e) { /* nothing to do */ }
    };
    try { navigator.clipboard.writeText(text).then(done, fallback); } catch (e) { fallback(); }
  }
  function copyBtn(get, label) {
    var b = h('button', 'ccopy'); b.type = 'button'; b.setAttribute('aria-label', label || 'Copy'); b.title = label || 'Copy';
    b.appendChild(icon(['M9 9h10v10H9z', 'M5 15V5h10'])); b.appendChild(icon(['M5 12l5 5L19 7']));
    b.addEventListener('click', function () { copyText(get(), b); });
    return b;
  }
  function fillSide(c, sd) {
    clear(c.body); clear(c.stats);
    c.body.classList.toggle('wait', !sd.res);
    if (!sd.res) {
      if (sd.text) renderText(c.body, sd.text); else c.body.appendChild(h('div', 'status', sd.looking ? 'Looking' : sd.retrying ? 'Checking the answer' : 'Thinking'));
      var sk = h('div', 'cmetrics ghost'); ['First text', 'Total', 'Tokens', 'Cost'].forEach(function (l) { sk.appendChild(metric(l, '\u00a0')); }); c.stats.appendChild(sk);
      return;
    }
    var res = sd.res, answer = res.ok ? res.reply.answer || '' : '';
    if (!res.ok) c.body.appendChild(h('p', 'err', res.error || 'No answer.'));
    else {
      renderText(c.body, answer || ((res.reply.actions || []).length ? '' : '(empty answer)'));
      if (res.reply.moments && res.reply.moments.length) {
        var ms = h('div', 'moments');
        res.reply.moments.forEach(function (m) {
          var b = h('button', 'moment'); b.type = 'button';
          b.appendChild(h('span', '', m.label)); b.appendChild(h('span', 'tc', ISA.captions.stamp(m.seconds)));
          b.addEventListener('click', function () { jumpTo(m.seconds); });
          ms.appendChild(b);
        });
        c.body.appendChild(ms);
      }
      var acts = (res.reply.actions || []).filter(function (a) { return a.type !== 'look'; });
      if (acts.length) c.body.appendChild(h('p', 'cwould', 'Would do: ' + acts.map(function (a) { return a.type.replace(/_/g, ' ') + (a.type === 'seek' ? ' ' + ISA.captions.stamp(a.value) : a.text ? ' ' + a.text : a.value ? ' ' + a.value : ''); }).join(', ')));
    }
    var mt = h('div', 'cmetrics');
    mt.appendChild(metric('First text', secs(res.firstMs)));
    mt.appendChild(metric('Total', secs(res.ms)));
    mt.appendChild(metric('Tokens', res.usage ? res.usage.input.toLocaleString() + ' / ' + res.usage.output.toLocaleString() : '\u2013'));
    var cm = metric('Cost', res.usage && res.cost == null ? 'Not listed' : usd(res.cost), 'cost'); if (res.usage && res.cost == null) cm.title = 'No list price for this model'; mt.appendChild(cm);
    c.stats.appendChild(mt);
    var line = h('div', 'cline');
    var holder = h('div', 'cjson'); jsonTag(holder, { check: res.attempts, failed: res.ok ? '' : 'x', model: res.model }, true);
    var jb = holder.querySelector('.jbody');
    if (jb && c.jslot) { clear(c.jslot); jb.insertBefore(h('div', 'jfor', (c.side ? 'B' : 'A') + ' \u00b7 ' + cmpLabel(c.pick)), jb.firstChild); c.jslot.appendChild(jb); }
    line.appendChild(holder);
    line.appendChild(h('div', 'grow'));
    if (answer) {
      var sp = h('button', 'ccopy'); sp.type = 'button'; sp.setAttribute('aria-label', 'Read aloud'); sp.title = 'Read aloud';
      sp.appendChild(icon(['M4 9v6h4l5 4V5L8 9H4z', 'M16 9a4 4 0 0 1 0 6', 'M18.5 6.5a8 8 0 0 1 0 11']));
      sp.addEventListener('click', function () { if (talking) hush(); else sayAnswer(answer); });
      line.appendChild(sp);
      line.appendChild(copyBtn(function () { return answer; }, 'Copy answer'));
    }
    if (res.ok && sd.pick && !(settings.provider === sd.pick.provider && settings.models[sd.pick.provider] === sd.pick.model)) {
      var use = h('button', 'cuse', 'Use in chat'); use.type = 'button'; use.title = 'Make this the model Isa uses';
      use.addEventListener('click', function () { patch({ provider: sd.pick.provider }).then(function () { return patch({ model: sd.pick.model }); }).then(function () { use.textContent = 'In use'; use.disabled = true; }); });
      line.appendChild(use);
    }
    c.stats.appendChild(line);
  }
  // When both are done: the quicker and the cheaper answer get a small badge.
  function markWinners(r) {
    r.cols.forEach(function (c) { clear(c.badges); });
    var a = r.sides[0].res, b = r.sides[1].res;
    if (!a || !b || !a.ok || !b.ok) return;
    if (a.ms != null && b.ms != null && Math.abs(a.ms - b.ms) > 150) r.cols[a.ms < b.ms ? 0 : 1].badges.appendChild(h('span', 'cbadge', 'Faster'));
    if (a.cost != null && b.cost != null && a.cost !== b.cost) r.cols[a.cost < b.cost ? 0 : 1].badges.appendChild(h('span', 'cbadge', 'Cheaper'));
  }
  function cmpConnect() {
    if (cmpPort) return cmpPort;
    cmpPort = api.runtime.connect({ name: 'compare' });
    cmpPort.onMessage.addListener(function (m) {
      var r = cmpBusy; if (!r || !m || m.id !== r.id) return;
      // A model asked to see the frame: one picture, sent back for both.
      if (m.t === 'look' && m.side == null) {
        grabFrame().then(function (img) {
          if (img && !r.framed) { r.framed = 'frame'; frameTag(r); } else if (!img && !r.framed) { r.framed = 'none'; frameTag(r); }
          try { cmpPort.postMessage({ t: 'frame', id: r.id, image: img }); } catch (e) { /* gone */ }
        });
        return;
      }
      var sd = r.sides[m.side], c = r.cols && r.cols[m.side]; if (!sd || sd.res) return;
      if (m.t === 'look') { sd.looking = true; sd.text = ''; }
      else if (m.t === 'delta' && m.answer) { sd.text = m.answer; sd.retrying = false; sd.looking = false; }
      else if (m.t === 'retry') { sd.text = ''; sd.retrying = true; }
      else if (m.t === 'done') {
        sd.res = m.result || { ok: false, error: 'No answer.', attempts: [] };
        if (sd.res.attempts) sd.res.attempts = sd.res.attempts.map(function (x) { return { ok: x.ok, error: x.error, raw: x.raw, request: x.request }; });
      } else return;
      if (c) fillSide(c, sd);
      if (r.sides.every(function (x) { return x.res; })) { markWinners(r); cmpBusy = null; syncSend(); }
      if (m.t !== 'delta' || ui.cList.scrollHeight - ui.cList.scrollTop - ui.cList.clientHeight < 120) ui.cList.scrollTop = ui.cList.scrollHeight;
    });
    cmpPort.onDisconnect.addListener(function () {
      cmpPort = null;
      var r = cmpBusy; if (!r) return;
      r.sides.forEach(function (sd, i) { if (!sd.res) { sd.res = { ok: false, error: 'The connection was lost. Try again.', attempts: [] }; if (r.cols) fillSide(r.cols[i], sd); } });
      cmpBusy = null; syncSend();
    });
    return cmpPort;
  }
  function cmpStop() {
    var r = cmpBusy; if (!r) return;
    try { if (cmpPort) cmpPort.postMessage({ t: 'stop' }); } catch (e) { /* gone */ }
    r.sides.forEach(function (sd, i) { if (!sd.res) { sd.res = { ok: false, error: 'Stopped.', attempts: [] }; if (r.cols) fillSide(r.cols[i], sd); } });
    cmpBusy = null; syncSend();
  }
  function askCompare(text) {
    if (!cmpPicks || cmpBusy) return;
    if (!cmpRounds.length) drawCompare();
    var empty = ui.cList.querySelector('.cempty'); if (empty) empty.remove();
    var r = cmpBusy = { id: 'c' + (++cmpSeq), q: text, sides: [{ pick: cmpPicks[0] }, { pick: cmpPicks[1] }], framed: '' };
    cmpRounds.push(r); if (cmpRounds.length > 20) cmpRounds.shift();
    if (cmpRounds.length === 1) drawCompare(); else { drawRound(r); ui.cList.scrollTop = ui.cList.scrollHeight; }
    syncSend();
    gather(scope).then(function (ctx) {
      if (cmpBusy !== r) return;
      return (cmpFrame ? grabFrame() : Promise.resolve(null)).then(function (img) {
        if (cmpBusy !== r) return;
        r.framed = cmpFrame ? (img ? 'frame' : 'none') : ''; frameTag(r);
        try { cmpConnect().postMessage({ t: 'ask', id: r.id, question: text, context: ctx, image: img, models: [cmpPicks[0], cmpPicks[1]] }); }
        catch (e) { cmpPort = null; r.sides.forEach(function (sd, i) { sd.res = { ok: false, error: 'The extension was updated. Reload the page.', attempts: [] }; fillSide(r.cols[i], sd); }); cmpBusy = null; syncSend(); }
      });
    });
  }

  // ---------- history ----------
  function renderHistory(filter) {
    var v = ui.vHistory;
    if (!ui.hSearch) {
      var s = h('div', 'search'); ui.hSearch = h('input'); ui.hSearch.type = 'search'; ui.hSearch.name = 'isa-history-search'; ui.hSearch.setAttribute('data-lpignore', 'true'); ui.hSearch.setAttribute('data-form-type', 'other'); ui.hSearch.id = 'isa-hsearch'; ui.hSearch.placeholder = 'Search chats';
      ui.hSearch.setAttribute('aria-label', 'Search chats'); ui.hSearch.autocomplete = 'off';
      ui.hSearch.addEventListener('input', function () { renderHistory(ui.hSearch.value); });
      s.appendChild(ui.hSearch);
      // Clear all asks once more before it empties History.
      ui.hClear = h('button', 'clearall', 'Clear all'); ui.hClear.type = 'button';
      ui.hClear.addEventListener('click', function () {
        if (!ui.hClear.classList.contains('sure')) { ui.hClear.classList.add('sure'); ui.hClear.textContent = 'Clear all chats?'; return; }
        ui.hClear.classList.remove('sure'); ui.hClear.textContent = 'Clear all';
        store(false, []); renderHistory(ui.hSearch.value);
      });
      s.appendChild(ui.hClear); v.appendChild(s); ui.hList = h('div'); ui.hList.style.cssText = 'display:flex;flex-direction:column;gap:8px'; v.appendChild(ui.hList);
    }
    if (ui.hClear && !arguments.length) { ui.hClear.classList.remove('sure'); ui.hClear.textContent = 'Clear all'; }
    store(true).then(function (list) {
      clear(ui.hList);
      ui.hClear.style.display = list.length ? '' : 'none';
      var f = String(filter || '').toLowerCase().trim(), day = '';
      list.filter(function (c) {
        return !f || (c.title + ' ' + c.turns.map(function (t) { return t.q + ' ' + (t.reply ? t.reply.answer : ''); }).join(' ')).toLowerCase().indexOf(f) !== -1;
      }).forEach(function (c) {
        var d = new Date(c.when), label = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        if (label !== day) { day = label; ui.hList.appendChild(h('div', 'day', label)); }
        var line = h('div', 'hrow'), b = h('button', 'chat'); b.type = 'button';
        b.appendChild(h('b', '', c.title || c.site || 'Chat')); b.appendChild(h('span', '', c.turns[0] ? c.turns[0].q : ''));
        b.addEventListener('click', function () { stop(true); chat = JSON.parse(JSON.stringify(c)); renderChat(); show('chat'); });
        var del = h('button', 'del'); del.type = 'button'; del.setAttribute('aria-label', 'Delete chat'); del.title = 'Delete chat';
        del.appendChild(icon(['M5 7h14', 'M10 7V5h4v2', 'M7 7l1 12h8l1-12']));
        del.addEventListener('click', function () {
          store(true).then(function (all) {
            store(false, all.filter(function (x) { return x.id !== c.id; }));
            // The chat on screen stays, but is no longer saved under that entry.
            if (chat.id === c.id) chat.id = newChat().id;
            renderHistory(ui.hSearch.value);
          });
        });
        line.appendChild(b); line.appendChild(del);
        ui.hList.appendChild(line);
      });
      if (!ui.hList.firstChild) ui.hList.appendChild(h('div', 'note', f ? 'Nothing found' : 'No chats yet'));
    });
  }

  // ---------- reply inspector ----------
  function pretty(raw) { try { return JSON.stringify(JSON.parse(raw), null, 2); } catch (e) { return raw; } }
  function renderInspect() {
    var v = ui.vInspect; clear(v);
    var g = h('div', 'group'), sel = h('select'); sel.id = 'isa-break'; sel.setAttribute('aria-label', 'Break the next reply');
    var off = h('option', '', 'Off'); off.value = ''; sel.appendChild(off);
    Object.keys((settings && settings.breakModes) || {}).forEach(function (k) { var o = h('option', '', settings.breakModes[k]); o.value = k; if (k === breakNext) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', function () { breakNext = sel.value; });
    g.appendChild(row('Break the next reply', sel)); v.appendChild(g);
    if (inspected.length) {
      var cl = h('button', 'clearall', 'Clear replies'); cl.type = 'button';
      cl.addEventListener('click', function () { inspected = []; renderInspect(); });
      var wrap = h('div', 'tools'); wrap.appendChild(cl); v.appendChild(wrap);
    }
    if (!inspected.length) v.appendChild(h('div', 'note', 'No replies yet'));
    inspected.forEach(function (it) {
      v.appendChild(h('div', 'iq', it.q));
      it.attempts.forEach(function (a) {
        var t = h('div', 'try'), head = h('h4', '', 'Attempt ' + a.n);
        head.appendChild(h('span', 'pill ' + (a.ok ? 'ok' : 'bad'), a.ok ? 'valid' : 'rejected'));
        t.appendChild(head);
        if (a.damaged) t.appendChild(h('p', '', 'Damaged on purpose: ' + ((settings && settings.breakModes[a.damaged]) || a.damaged)));
        if (a.error) t.appendChild(h('p', '', a.error));
        if (a.request) t.appendChild(jblock('Sent to the model \u00b7 ' + a.request.messages.length + ' message' + (a.request.messages.length > 1 ? 's' : ''), JSON.stringify(a.request, null, 2), true));
        t.appendChild(jblock('Reply', pretty(a.raw), false));
        if (a.sent) { t.appendChild(h('p', '', 'Sent back to the model:')); t.appendChild(h('pre', '', a.sent)); }
        v.appendChild(t);
      });
      if (!it.ok && it.attempts.length === 2) v.appendChild(h('div', 'note', 'Both attempts were rejected. No third request was sent.'));
    });
  }

  // ---------- the button in the site's control bar ----------
  var btn = null, holder = null, gapEl = null;
  function makeButton() {
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', 'Ask Isa'); b.setAttribute('aria-pressed', 'false'); b.title = 'Ask Isa · GPT Beta';
    b.appendChild(icon(SPARK, true));
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(); }, true);
    ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick'].forEach(function (t) { b.addEventListener(t, function (e) { e.stopPropagation(); }, true); });
    function hover(on) {
      var fx = document.querySelector('.isa-framex-btn');
      if (!fx) return;
      (fx.getAttribute('data-isa-hover') || '').split(/\s+/).forEach(function (c) { if (c) b.classList.toggle(c, on); });
      if (holder) (fx.getAttribute('data-isa-wrap-hover') || '').split(/\s+/).forEach(function (c) { if (c) holder.classList.toggle(c, on); });
    }
    b.addEventListener('mouseenter', function () { hover(true); });
    b.addEventListener('mouseleave', function () { hover(false); });
    return b;
  }
  function addPageStyle() {
    if (document.getElementById('isa-ask-style')) return;
    var st = document.createElement('style'); st.id = 'isa-ask-style';
    st.textContent = '.isa-ask-btn{color:#fff;cursor:pointer;background:none;border:0;margin:0;opacity:.95}.isa-ask-btn:hover{opacity:1}' +
      '.isa-ask-btn svg{pointer-events:none;overflow:visible}.isa-ask-btn.isa-ask-on{color:#7cc4ff}';
    (document.head || document.documentElement).appendChild(st);
  }
  function placeButton() {
    // The ISA FrameX button already matches the site's own buttons, so the Isa button copies it and sits
    // just before it. Where FrameX has no button (no video, or the control bar is hidden), neither has Isa.
    var fx = document.querySelector('.isa-framex-btn:not(.isa-framex-float)');
    // Switched off in the popup: no button in the player (the popup and the shortcut still open Isa).
    if (!showButton) { [btn, holder, gapEl].forEach(function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); }); return; }
    if (!fx || !fx.isConnected || !fx.parentNode) return;
    addPageStyle();
    if (!btn) btn = makeButton();
    var hov = (fx.getAttribute('data-isa-hover') || '').split(/\s+/), skip = ['isa-framex-btn', 'isa-on', 'ytp-fullscreen-button'];
    var resting = !fx.matches(':hover') && !btn.matches(':hover');
    if (resting || !btn.isConnected) {
      btn.className = fx.className.split(/\s+/).filter(function (c) { return c && skip.indexOf(c) === -1 && hov.indexOf(c) === -1; }).join(' ') + ' isa-ask-btn' + (isOpen ? ' isa-ask-on' : '');
      btn.style.cssText = fx.style.cssText;
      var theirs = fx.querySelector('svg'), mine = btn.querySelector('svg');
      if (theirs && mine) {
        mine.style.cssText = theirs.style.cssText;
        var w = theirs.getAttribute('width'), hh = theirs.getAttribute('height');
        if (w) mine.setAttribute('width', w); if (hh) mine.setAttribute('height', hh);
        if (!mine.style.width && !w) { mine.style.width = '24px'; mine.style.height = '24px'; }
      }
    }
    var fxHolder = fx.parentElement.classList.contains('isa-framex-wrap') ? fx.parentElement : null;
    var node = btn, before = fxHolder || fx, parent = before.parentNode;
    if (fxHolder) {
      if (!holder) holder = document.createElement('div');
      if (resting || !holder.className) holder.className = fxHolder.className.split(/\s+/).filter(function (c) { return c && c !== 'isa-framex-wrap'; }).join(' ') + ' isa-ask-wrap isa-framex-part';
      holder.style.cssText = fxHolder.style.cssText;
      if (btn.parentElement !== holder) holder.appendChild(btn);
      node = holder;
      // Netflix puts an empty spacer between buttons: FrameX copied one after itself, and Isa copies that.
      var sp = fxHolder.nextElementSibling;
      if (sp && sp.classList.contains('isa-framex-part') && !sp.querySelector('button')) {
        if (!gapEl || !gapEl.isConnected) { gapEl = sp.cloneNode(true); gapEl.classList.add('isa-ask-gap'); }
      } else gapEl = null;
    } else { holder = null; gapEl = null; }
    var next = gapEl || before;
    if (gapEl && (gapEl.parentNode !== parent || gapEl.nextSibling !== before)) parent.insertBefore(gapEl, before);
    if (node.parentNode !== parent || node.nextSibling !== next) parent.insertBefore(node, next);
  }
  var showButton = true;
  function readButtonSetting() { send({ isa: 'settings' }).then(function (s) { if (s) { showButton = s.button !== false; placeButton(); } }); }
  try { api.storage.onChanged.addListener(function (ch) { if (ch.isaSettings) readButtonSetting(); }); } catch (e) { /* no storage events */ }
  // The popup's Isa bar: open the panel, ask a question, or open the settings on this tab.
  try {
    api.runtime.onMessage.addListener(function (msg, sender, respond) {
      if (!msg || !msg.isaPanel || window.top !== window) return;
      if (msg.isaPanel === 'state') { respond({ ok: true, video: !!mainVideo(), open: isOpen }); return; }
      setOpen(true);
      if (msg.isaPanel === 'settings') show('settings');
      else if (msg.isaPanel === 'ask' && msg.text) { show('chat'); ask(String(msg.text).slice(0, 2000)); }
      respond({ ok: true });
    });
  } catch (e) { /* no messaging */ }
  function start() {
    readButtonSetting();
    setInterval(placeButton, 1000);
    if (window.MutationObserver) {
      var placing = false;
      new MutationObserver(function () {
        if (placing || (btn && btn.isConnected)) return;
        placing = true; try { placeButton(); } finally { placing = false; }
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
    // YouTube changes video without loading a new page.
    document.addEventListener('yt-navigate-finish', function () { capCache = { key: '', lines: [], lang: '' }; if (isOpen) setTimeout(checkVideo, 800); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
