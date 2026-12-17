// Isa: the orb. A small WebGL sphere of slow moving light that shows what Isa is doing: resting,
// listening, thinking, speaking. Falls back to the CSS orb when WebGL is not available.
(function (root) {
  'use strict';

  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    'precision mediump float;',
    'uniform vec2 res;uniform float t;uniform float think;uniform float speak;uniform float hear;uniform float level;uniform vec2 turn;uniform float near;',
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}',
    'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}',
    'void main(){',
    ' vec2 uv=(gl_FragCoord.xy-.5*res)/(.5*min(res.x,res.y));',
    // The sphere fills 78% of the canvas; the rest is its glow. Speaking and hearing make it swell a little.
    ' float R=.74+.035*sin(t*1.35)+.022*level*(speak+hear);',
    ' float d=length(uv);',
    ' float glow=exp(-max(d-R,0.)*7.)*(.42+.35*level*(speak+hear)+.12*think);',
    ' vec3 halo=mix(vec3(.16,.42,1.),vec3(.45,.3,1.),.5+.5*sin(t*.6))*glow;',
    ' if(d>R){gl_FragColor=vec4(halo,glow);return;}',
    ' vec2 q=uv/R;float z=sqrt(max(1.-dot(q,q),0.));vec3 n=vec3(q,z);',
    // Light moving inside the glass: two layers of noise wrapped on the sphere, turning.
    ' float sp=.16+.55*think+.2*speak;',
    // The pattern lives on the sphere: turning it (by itself, or by hand) carries the light around the globe.
    ' float ya=turn.x+t*sp,xa=turn.y;',
    ' vec3 m=vec3(n.x*cos(ya)+n.z*sin(ya),n.y,-n.x*sin(ya)+n.z*cos(ya));',
    ' m=vec3(m.x,m.y*cos(xa)-m.z*sin(xa),m.y*sin(xa)+m.z*cos(xa));',
    ' vec2 s=m.xy*1.15+m.z*vec2(.83,.57);',
    ' float f1=fbm(s*1.7+vec2(t*.11,-t*.07));',
    ' float f2=fbm(s*2.9-vec2(t*.09,t*.13)+f1*1.6);',
    ' float band=smoothstep(.35,.85,f2+.25*sin(s.x*3.+t*(.7+2.*think)+f1*4.));',
    ' vec3 deep=vec3(.02,.06,.32),mid=vec3(.10,.36,1.),hi=vec3(.42,.86,1.),vio=vec3(.50,.32,1.);',
    ' vec3 c=mix(deep,mid,smoothstep(.15,.75,f1+.35*z));',
    ' c=mix(c,vio,.55*smoothstep(.45,.9,f2)*(.55+.45*sin(t*.5+f1*6.)));',
    ' c=mix(c,hi,band*(.38+.4*level*speak+.25*think));',
    // Hearing: rings travel outward from the centre with the voice.
    ' c+=hi*hear*(.10+.5*level)*smoothstep(.75,1.,sin(d*16.-t*7.));',
    // Glass: darker toward the bottom edge, a bright rim, one soft highlight up and to the left.
    ' float rim=pow(1.-z,2.4);',
    ' c*=.62+.5*z;c+=vec3(.25,.5,1.)*rim*.85;',
    ' c*=1.-.35*smoothstep(-.1,1.,-q.y)*(1.-z*.5);',
    ' float spec=pow(max(dot(n,normalize(vec3(-.42,.52,.74))),0.),26.);',
    ' c+=vec3(.9,.96,1.)*spec*.75;',
    ' c*=1.+.16*near;',
    ' float edge=smoothstep(R,R-.025,d);',
    ' gl_FragColor=vec4(mix(halo,c,edge),1.);',
    '}'
  ].join('\n');

  // box: the element the canvas goes into. Returns null when WebGL can't be used.
  function mount(box, size) {
    var cv = document.createElement('canvas'), gl = null;
    try { gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true, powerPreference: 'low-power' }); } catch (e) { gl = null; }
    if (!gl) return null;
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; }
    var vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    var pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ['res', 't', 'think', 'speak', 'hear', 'level', 'turn', 'near'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    var px = 2;
    cv.className = 'orbgl'; cv.setAttribute('aria-hidden', 'true');
    box.appendChild(cv);
    // Drawn at exactly the size it is shown (the orb is large on an empty chat and small above one), so it
    // stays crisp and does not shimmer when scaled down.
    // While the orb is changing size (it grows for voice mode) the drawing size is left alone and only catches
    // up once the size has settled: resizing on every frame of the change made it shiver.
    var seenW = 0, seenAt = 0;
    function fit(ts) {
      var w = cv.clientWidth || size || 128, want = Math.max(32, Math.min(512, Math.round(w * Math.min(2, root.devicePixelRatio || 1))));
      if (w !== seenW) { seenW = w; seenAt = ts || 0; if (px > 2) return; }
      if (want !== px && (px <= 2 || !ts || ts - seenAt > 180)) { px = want; cv.width = cv.height = px; }
    }
    fit();

    // Turning by hand: a drag spins the globe, and it keeps going and slows down after the hand lets go.
    var yaw = 0, pitch = 0, vy = 0, vx = 0, held = false, lastX = 0, lastY = 0, moved = 0, nearWant = 0, nearNow = 0;
    box.style.touchAction = 'none';
    box.addEventListener('pointerenter', function () { nearWant = 1; wake(); });
    box.addEventListener('pointerleave', function () { nearWant = 0; });
    box.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      held = true; moved = 0; lastX = e.clientX; lastY = e.clientY; vy = vx = 0;
      try { box.setPointerCapture(e.pointerId); } catch (x) { /* no capture */ }
      box.classList.add('held'); wake();
    });
    box.addEventListener('pointermove', function (e) {
      if (!held) return;
      var dx = e.clientX - lastX, dy = e.clientY - lastY, k = 3.2 / Math.max(40, box.clientWidth);
      lastX = e.clientX; lastY = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * k; pitch = Math.max(-1.2, Math.min(1.2, pitch - dy * k));
      vy = -dx * k * 60; vx = -dy * k * 60;
    });
    var let_go = function (e) { if (!held) return; held = false; box.classList.remove('held'); try { box.releasePointerCapture(e.pointerId); } catch (x) { /* none */ } };
    box.addEventListener('pointerup', let_go); box.addEventListener('pointercancel', let_go);

    var want = { think: 0, speak: 0, hear: 0 }, now = { think: 0, speak: 0, hear: 0 }, level = 0, levelNow = 0, kick = 0;
    var running = false, raf = 0, t0 = performance.now(), last = t0, lost = false;
    var still = false;
    try { still = root.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* no media queries */ }
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; });

    function draw(ts) {
      raf = 0;
      if (lost) return;
      var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
      // States cross-fade instead of switching, so the orb never jumps.
      ['think', 'speak', 'hear'].forEach(function (k) { now[k] += (want[k] - now[k]) * Math.min(1, dt * 5); });
      fit(ts);
      if (!held) {
        // Coasting after a throw, then the tilt eases back upright.
        yaw += vy * dt; vy *= Math.pow(0.12, dt); vx = 0;
        pitch += (0 - pitch) * Math.min(1, dt * 1.6);
      }
      nearNow += (nearWant - nearNow) * Math.min(1, dt * 6);
      kick *= Math.pow(0.02, dt);
      var target = Math.max(level, kick);
      levelNow += (target - levelNow) * Math.min(1, dt * (target > levelNow ? 9 : 4));
      gl.viewport(0, 0, px, px); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(U.res, px, px); gl.uniform1f(U.t, still ? 3.2 : (ts - t0) / 1000);
      gl.uniform1f(U.think, now.think); gl.uniform1f(U.speak, now.speak); gl.uniform1f(U.hear, now.hear); gl.uniform1f(U.level, levelNow); gl.uniform2f(U.turn, yaw, pitch); gl.uniform1f(U.near, nearNow);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (running && !still) raf = requestAnimationFrame(draw);
    }
    function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); } }

    return {
      canvas: cv,
      // True when the last press on the orb was a drag, not a click.
      dragged: function () { return moved > 6; },
      // '', 'think', 'speak' or 'hear'
      set: function (state) { want.think = state === 'think' ? 1 : 0; want.speak = state === 'speak' ? 1 : 0; want.hear = state === 'hear' ? 1 : 0; wake(); },
      // 0..1: how loud the voice is right now (the mic while hearing, Isa's voice while speaking).
      level: function (v) { level = Math.max(0, Math.min(1, v || 0)); },
      // A short swell, for each piece of an answer as it arrives.
      pulse: function () { kick = Math.min(1, kick + 0.45); },
      start: function () { running = true; wake(); },
      stop: function () { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    };
  }

  var api = { mount: mount };
  if (typeof module !== 'undefined') module.exports = api;
  else { root.ISA = root.ISA || {}; root.ISA.orb = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
