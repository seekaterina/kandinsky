import '../stylesheets/style.css'

(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var app = $('#app'), layer = $('#layer'), bar = $('#bar'), emptyEl = $('#empty');
  var selTools = $('#selTools'), selName = $('#selName');
  var btnSound = $('#btnSound'), btnClear = $('#btnClear');

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function rnd(a) { return a[Math.floor(Math.random() * a.length)]; }
  function chance(p) { return Math.random() < p; }

  /* ---------- music theory: D major pentatonic, index 0 = D2 ---------- */
  var SC = [0, 2, 4, 7, 9];
  function midi(i) { return 38 + 12 * Math.floor(i / 5) + SC[((i % 5) + 5) % 5]; }
  function freqOf(i) { return 440 * Math.pow(2, (midi(i) - 69) / 12); }
  var STEP = 60 / 76 / 2;      // eighth note at 76 bpm
  var PATTERN_LEN = 16;

  function fillDur(p, max) {
    var idxs = [];
    p.forEach(function (e, i) { if (e) idxs.push(i); });
    idxs.forEach(function (s, k) {
      var next = k + 1 < idxs.length ? idxs[k + 1] : idxs[0] + PATTERN_LEN;
      p[s].dur = Math.min(max, next - s);
    });
  }
  function empty16() { return new Array(PATTERN_LEN).fill(null); }

  function patCello() {
    var p = empty16(), last = rnd([0, 2, 3]);
    [0, 4, 8, 12].forEach(function (s) {
      if (s % 8 === 0 || chance(0.5)) {
        last = clamp(last + rnd([-2, -1, 0, 1, 2, 3]), 0, 8);
        p[s] = { notes: [last], vel: 0.75 + Math.random() * 0.2 };
      }
    });
    fillDur(p, 8);
    return p;
  }
  function patViolin() {
    var p = empty16(), d = rnd([15, 16, 17, 18]), s = 0;
    while (s < PATTERN_LEN) {
      if (chance(0.7)) {
        var len = rnd([2, 3, 4, 4, 6]);
        d = clamp(d + rnd([-2, -1, -1, 0, 1, 1, 2]), 15, 21);
        p[s] = { notes: [d], vel: 0.6 + Math.random() * 0.3, dur: Math.min(len, PATTERN_LEN - s) };
        s += len;
      } else { s += 2; }
    }
    if (!p.some(Boolean)) p[0] = { notes: [16], vel: 0.7, dur: 6 };
    return p;
  }
  function patPiano() {
    var p = empty16(), d = rnd([8, 10, 12]);
    for (var s = 0; s < PATTERN_LEN; s += 2) {
      if (s === 0 || chance(0.62)) {
        d = clamp(d + rnd([-3, -2, -1, 1, 2, 3]), 5, 17);
        var notes = [d];
        if (chance(0.3)) notes.push(clamp(d + rnd([2, 3, 5]), 5, 19));
        if (s % 8 === 0) notes.unshift(5 + rnd([0, 1, 2, 3]));
        p[s] = { notes: notes, vel: 0.55 + Math.random() * 0.35, dur: 2 };
      }
    }
    return p;
  }
  function patHarp() {
    var p = empty16(), base = rnd([5, 6, 7, 8, 10]);
    var up = [0, 1, 2, 3, 4, 5, 6, 7], dn = [7, 5, 6, 4, 3, 2, 1, 0];
    var seq = up.concat(dn);
    for (var s = 0; s < PATTERN_LEN; s++) {
      if (s % 4 === 0 || chance(0.85)) {
        p[s] = { notes: [clamp(base + seq[s], 5, 19)], vel: 0.45 + Math.random() * 0.25, dur: 4 };
      }
    }
    return p;
  }
  function patGuitar() {
    var p = empty16();
    var steps = rnd([[0, 3, 6, 8, 11, 14], [0, 2, 4, 8, 10, 12], [0, 4, 6, 8, 12, 14]]);
    var root = rnd([5, 6, 7, 8]);
    steps.forEach(function (s, k) {
      if (s === 8) root = rnd([5, 6, 7, 8, 9]);
      var notes = [root, root + 2, root + 3, root + 5].map(function (i) { return clamp(i, 5, 14); });
      var up = k % 3 === 2;
      if (up) notes = notes.slice(1).reverse();
      p[s] = { notes: notes, strum: true, vel: 0.5 + Math.random() * 0.3, dur: 4 };
    });
    return p;
  }
  function patCelesta() {
    var p = empty16(), d = rnd([16, 18, 20]);
    for (var s = 0; s < PATTERN_LEN; s++) {
      if (chance(0.28)) {
        d = clamp(d + rnd([-2, -1, 1, 2, 4]), 15, 25);
        p[s] = { notes: [d], vel: 0.4 + Math.random() * 0.4, dur: 1 };
      }
    }
    if (!p.some(Boolean)) p[0] = { notes: [17], vel: 0.5, dur: 1 };
    return p;
  }

  /* ---------- audio engine ---------- */
  var ctx = null, master = null, comp = null, revIn = null, noiseBuf = null, pianoWave = null;
  var muted = false, nextT = 0, stepN = 0, timer = null;

  function makeIR(sec) {
    var sr = ctx.sampleRate, len = Math.floor(sr * sec), b = ctx.createBuffer(2, len, sr);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), lp = 0;
      for (var i = 0; i < len; i++) {
        var t = i / len, n = Math.random() * 2 - 1;
        lp += (n - lp) * (0.25 + 0.6 * (1 - t));
        d[i] = lp * Math.pow(1 - t, 2.6);
      }
    }
    return b;
  }

  function ensureAudio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 3.5;
      comp.attack.value = 0.01; comp.release.value = 0.25;
      master.connect(comp); comp.connect(ctx.destination);

      revIn = ctx.createGain();
      var conv = ctx.createConvolver(); conv.buffer = makeIR(2.6);
      var revOut = ctx.createGain(); revOut.gain.value = 0.9;
      revIn.connect(conv); conv.connect(revOut); revOut.connect(master);

      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var nd = noiseBuf.getChannelData(0);
      for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

      var amps = [0, 1, 0.5, 0.33, 0.2, 0.12, 0.08, 0.05, 0.03, 0.02, 0.012, 0.008];
      pianoWave = ctx.createPeriodicWave(new Float32Array(amps.length), new Float32Array(amps));

      nextT = ctx.currentTime + 0.08;
      timer = setInterval(tick, 25);
    }
    if (ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} }
    return ctx;
  }

  function makeChain() {
    var input = ctx.createGain();
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8; lp.frequency.value = 2000;
    var vol = ctx.createGain(); vol.gain.value = 0;
    var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    var send = ctx.createGain(); send.gain.value = 0.3;
    input.connect(lp); lp.connect(vol);
    if (pan) { vol.connect(pan); pan.connect(master); } else { vol.connect(master); }
    vol.connect(send); send.connect(revIn);
    return { input: input, lp: lp, vol: vol, pan: pan, send: send };
  }

  /* instruments: (out, time, freq, durationSec, velocity) */
  function playBowed(out, t, f, dur, vel, vio) {
    var peak = vel * (vio ? 0.17 : 0.22);
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), lfo = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth';
    o1.frequency.value = f; o2.frequency.value = f;
    o1.detune.value = -5; o2.detune.value = 5;
    lfo.frequency.value = vio ? 6.2 : 5.2;
    var lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t); lg.gain.setTargetAtTime(vio ? 16 : 10, t + 0.25, 0.3);
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune);

    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(6500, f * 10 + 800); lp.Q.value = 0.6;
    var pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = vio ? 650 : 240; pk.gain.value = 5; pk.Q.value = 1.1;
    var g = ctx.createGain();
    var atk = vio ? 0.12 : 0.2;
    var endT = t + Math.max(dur, atk + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.setValueAtTime(peak, endT);
    g.gain.setTargetAtTime(0, endT, 0.14);
    o1.connect(lp); o2.connect(lp); lp.connect(pk); pk.connect(g); g.connect(out);

    var n = ctx.createBufferSource(); n.buffer = noiseBuf;
    var nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 2400; nb.Q.value = 1;
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 0.05, t); ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
    n.connect(nb); nb.connect(ng); ng.connect(g);

    var stopT = endT + 0.9;
    o1.start(t); o2.start(t); lfo.start(t); n.start(t, Math.random() * 0.5);
    n.stop(t + 0.2); o1.stop(stopT); o2.stop(stopT); lfo.stop(stopT);
  }

  function playPiano(out, t, f, dur, vel) {
    var peak = vel * 0.42;
    var T = Math.max(1.2, 3.4 - Math.log2(f / 65) * 0.55);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(peak * 0.32, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0006, t + T);
    g.connect(out);
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o1.setPeriodicWave(pianoWave); o2.setPeriodicWave(pianoWave);
    o1.frequency.value = f; o2.frequency.value = f; o2.detune.value = 3; g2.gain.value = 0.6;
    o1.connect(g); o2.connect(g2); g2.connect(g);
    o1.start(t); o2.start(t); o1.stop(t + T + 0.05); o2.stop(t + T + 0.05);

    var n = ctx.createBufferSource(); n.buffer = noiseBuf;
    var nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = Math.min(3000, f * 5);
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 0.12, t); ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
    n.connect(nf); nf.connect(ng); ng.connect(out);
    n.start(t, Math.random() * 0.5); n.stop(t + 0.06);
  }

  function playCelesta(out, t, f, dur, vel) {
    var peak = vel * 0.3;
    [[1, 1, 1.9], [4, 0.22, 0.5], [6.7, 0.07, 0.22]].forEach(function (p) {
      if (f * p[0] > 12000) return;
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * p[0];
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak * p[1], t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0005, t + p[2]);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + p[2] + 0.05);
    });
  }

  var ksCache = {};
  function ksBuf(kind, f) {
    var key = kind + ':' + Math.round(f * 10) + ':' + (Math.random() < 0.5 ? 0 : 1);
    if (ksCache[key]) return ksCache[key];
    var sr = ctx.sampleRate, N = Math.max(2, Math.round(sr / f));
    var harp = kind === 'harp';
    var T60 = harp ? 3.4 : 2.0, secs = harp ? 3.4 : 2.4;
    var len = Math.floor(sr * secs), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    var line = new Float32Array(N), p = 0, k = harp ? 0.35 : 0.6, mean = 0, i;
    for (i = 0; i < N; i++) { p = p * k + (Math.random() * 2 - 1) * (1 - k); line[i] = p; mean += p; }
    mean /= N;
    var pk = 1e-6;
    for (i = 0; i < N; i++) { line[i] -= mean; pk = Math.max(pk, Math.abs(line[i])); }
    for (i = 0; i < N; i++) line[i] /= pk;
    var rho = Math.pow(10, -3 * N / (sr * T60)), idx = 0;
    for (i = 0; i < len; i++) {
      var a = line[idx], b = line[(idx + 1) % N];
      d[i] = a;
      line[idx] = rho * 0.5 * (a + b);
      idx = (idx + 1) % N;
    }
    var e = { buf: buf, f0: sr / N };
    ksCache[key] = e;
    return e;
  }

  function playPluck(out, t, f, dur, vel, kind) {
    var e = ksBuf(kind, f), rate = f / e.f0 * Math.pow(2, (Math.random() - 0.5) * 0.003);
    var s = ctx.createBufferSource(); s.buffer = e.buf; s.playbackRate.value = rate;
    var len = e.buf.duration / rate;
    var g = ctx.createGain(), peak = vel * (kind === 'harp' ? 0.55 : 0.6);
    g.gain.setValueAtTime(peak, t);
    g.gain.setValueAtTime(peak, t + len - 0.25);
    g.gain.linearRampToValueAtTime(0, t + len - 0.02);
    var node = s;
    if (kind === 'guitar') {
      var body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 210; body.gain.value = 6; body.Q.value = 1.2;
      var top = ctx.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 4800;
      s.connect(body); body.connect(top); node = top;
    }
    node.connect(g); g.connect(out);
    s.start(t); s.stop(t + len);
  }

  /* ---------- instruments mapped to shapes ---------- */
  var TYPES = {
    tri:  { label: 'Виолончель', w: 81, h: 94, poly: '0,0 81,65 46,94', color: '--green', trim: 1,
            play: function (o, t, f, d, v) { playBowed(o, t, f, d, v, false); }, pattern: patCello },
    sq:   { label: 'Фортепиано', w: 77, h: 77, color: '--red', trim: 1, play: playPiano, pattern: patPiano },
    line: { label: 'Арфа', w: 4, h: 77, color: '--black', trim: 1.1, hit: true,
            play: function (o, t, f, d, v) { playPluck(o, t, f, d, v, 'harp'); }, pattern: patHarp },
    rect: { label: 'Гитара', w: 173, h: 70, color: '--yellow', trim: 1,
            play: function (o, t, f, d, v) { playPluck(o, t, f, d, v, 'guitar'); }, pattern: patGuitar },
    circ: { label: 'Челеста', w: 70, h: 70, circle: true, color: '--purple', trim: 1.1, play: playCelesta, pattern: patCelesta },
    tri2: { label: 'Скрипка', w: 75, h: 87, poly: '32,0 0,26 75,87', color: '--green', trim: 1,
            play: function (o, t, f, d, v) { playBowed(o, t, f, d, v, true); }, pattern: patViolin }
  };
  var ORDER = ['tri', 'sq', 'line', 'rect', 'circ', 'tri2'];

  function svgFor(t, forShape) {
    var st = 'style="fill:var(' + t.color + ')"', b;
    if (t.poly) b = '<polygon class="fill" points="' + t.poly + '" ' + st + '/>';
    else if (t.circle) b = '<circle class="fill" cx="' + t.w / 2 + '" cy="' + t.h / 2 + '" r="' + t.w / 2 + '" ' + st + '/>';
    else b = '<rect class="fill" width="' + t.w + '" height="' + t.h + '" ' + st + '/>';
    if (forShape && t.hit) b += '<rect class="hit" x="-14" y="0" width="' + (t.w + 28) + '" height="' + t.h + '" style="fill:transparent"/>';
    return '<svg viewBox="0 0 ' + t.w + ' ' + t.h + '" preserveAspectRatio="none" focusable="false" aria-hidden="true">' + b + '</svg>';
  }

  /* ---------- geometry ---------- */
  var W = 1, canvasH = 1;
  function measure() {
    var r = layer.getBoundingClientRect(), b = bar.getBoundingClientRect();
    W = Math.max(1, r.width);
    canvasH = Math.max(1, b.top - r.top);
  }
  function unit() { return clamp(Math.min(W / 1280, canvasH / 600), 0.45, 1.5); }
  function barScale() { return clamp(W / 1280, 0.6, 1.1); }
  var DROP_SCALE = 2.6;

  /* ---------- shapes ---------- */
  var shapes = [], selected = null, zTop = 1, nextId = 1;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function layoutShape(sh) {
    var inBar = sh.ny > 1;
    var s = inBar ? barScale() / unit() : sh.userS;
    var u = unit();
    sh.el.style.width = sh.type.w * s * u + 'px';
    sh.el.style.height = sh.type.h * s * u + 'px';
    sh.el.style.left = sh.nx * W + 'px';
    sh.el.style.top = sh.ny * canvasH + 'px';
    sh.el.style.transform = 'translate(-50%,-50%) rotate(' + sh.rot + 'deg)';
    sh.el.style.zIndex = sh.z;
    sh.el.classList.toggle('muted', inBar);
  }

  function applyParams(sh) {
    if (!sh.chain || !ctx) return;
    var inBar = sh.ny > 1;
    var y = clamp(sh.ny, 0, 1), x = clamp(sh.nx, 0, 1);
    var g = inBar ? 0 : Math.pow(10, (-44 * y) / 20) * sh.type.trim;     // top = loud, bottom = quiet
    var f = 280 * Math.pow(16000 / 280, x);                              // left = dull, right = bright
    var t = ctx.currentTime;
    sh.chain.vol.gain.setTargetAtTime(g, t, 0.04);
    sh.chain.lp.frequency.setTargetAtTime(f, t, 0.04);
    if (sh.chain.pan) sh.chain.pan.pan.setTargetAtTime((x * 2 - 1) * 0.55, t, 0.04);
  }

  function updateEmpty() { if (emptyEl) emptyEl.hidden = shapes.length > 0; }

  function front(sh) { sh.z = ++zTop; sh.el.style.zIndex = sh.z; }

  function select(sh) {
    if (selected && selected !== sh) selected.el.classList.remove('sel');
    selected = sh || null;
    if (sh) { sh.el.classList.add('sel'); selName.textContent = sh.type.label; }
    selTools.hidden = !sh;
  }

  function removeShape(sh) {
    var i = shapes.indexOf(sh);
    if (i < 0) return;
    shapes.splice(i, 1);
    if (selected === sh) select(null);
    sh.el.remove();
    if (sh.chain && ctx) {
      var c = sh.chain;
      c.vol.gain.cancelScheduledValues(ctx.currentTime);
      c.vol.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(function () {
        try { c.input.disconnect(); c.lp.disconnect(); c.vol.disconnect(); if (c.pan) c.pan.disconnect(); c.send.disconnect(); } catch (e) {}
      }, 700);
    }
    updateEmpty();
  }

  function pulse(sh) {
    if (reduceMotion || !sh.svg.isConnected || !sh.svg.animate) return;
    sh.svg.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.18 }, { transform: 'scale(1)' }],
      { duration: 420, easing: 'ease-out' }
    );
  }

  function moveTo(sh, e) {
    var r = layer.getBoundingClientRect(), d = sh.drag;
    var cx = clamp(e.clientX - r.left + d.dx, 0, W);
    var cy = clamp(e.clientY - r.top + d.dy, 0, r.height);
    sh.nx = cx / W; sh.ny = cy / canvasH;
    var dist = Math.hypot(e.clientX - d.x0, e.clientY - d.y0);
    if (dist > d.dist) d.dist = dist;
    layoutShape(sh); applyParams(sh);
  }

  function beginDrag(sh, e, dx, dy) {
    sh.drag = { id: e.pointerId, dx: dx, dy: dy, x0: e.clientX, y0: e.clientY, dist: 0 };
    sh.el.classList.add('dragging');
    try { sh.el.setPointerCapture(e.pointerId); } catch (err) {}
  }

  function bindShape(sh) {
    var el = sh.el;
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      ensureAudio();
      select(sh); front(sh);
      var r = layer.getBoundingClientRect();
      beginDrag(sh, e, sh.nx * W - (e.clientX - r.left), sh.ny * canvasH - (e.clientY - r.top));
    });
    el.addEventListener('pointermove', function (e) {
      if (sh.drag && e.pointerId === sh.drag.id) moveTo(sh, e);
    });
    function end(e) {
      if (!sh.drag || e.pointerId !== sh.drag.id) return;
      var d = sh.drag;
      sh.drag = null;
      el.classList.remove('dragging');
      if (sh.fresh) {
        sh.fresh = false;
        if (sh.ny > 1 && d.dist < 8) {         // a plain click on a bar tile drops the shape somewhere on the canvas
          sh.nx = 0.15 + Math.random() * 0.7;
          sh.ny = 0.2 + Math.random() * 0.5;
          layoutShape(sh); applyParams(sh);
          return;
        }
      }
      if (sh.ny > 1) removeShape(sh);          // released over the bar: shape goes back
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      select(sh);
      var dlt = e.deltaY || e.deltaX;
      if (e.shiftKey) sh.rot += dlt * 0.2;
      else sh.userS = clamp(sh.userS * Math.exp(-dlt * 0.0015), 0.5, 5);
      layoutShape(sh);
    }, { passive: false });
    el.addEventListener('focus', function () { select(sh); });
  }

  function createShape(typeId, nx, ny) {
    ensureAudio();
    var type = TYPES[typeId];
    var el = document.createElement('div');
    el.className = 'shape';
    el.tabIndex = 0;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', type.label);
    el.innerHTML = svgFor(type, true);
    layer.appendChild(el);
    var sh = {
      id: nextId++, type: type, el: el, svg: el.firstChild, nx: nx, ny: ny, rot: 0,
      userS: DROP_SCALE, z: ++zTop, drag: null, fresh: true, pattern: type.pattern(), chain: null
    };
    if (ctx) sh.chain = makeChain();
    shapes.push(sh);
    bindShape(sh);
    layoutShape(sh); applyParams(sh);
    updateEmpty();
    return sh;
  }

  /* ---------- scheduler ---------- */
  function scheduleStep(step, t) {
    var pos = step % PATTERN_LEN;
    shapes.forEach(function (sh) {
      if (!sh.chain || sh.ny > 1) return;
      var ev = sh.pattern[pos];
      if (!ev) return;
      var dur = ev.dur * STEP * 0.97, jit = Math.random() * 0.012;
      ev.notes.forEach(function (idx, k) {
        var delay = ev.strum ? k * 0.02 : (ev.notes.length > 1 ? k * 0.006 : 0);
        sh.type.play(sh.chain.input, t + delay + jit, freqOf(idx), dur, ev.vel * (1 - 0.05 * k));
      });
      setTimeout(function () { pulse(sh); }, Math.max(0, (t - ctx.currentTime) * 1000));
    });
  }
  function tick() {
    if (!ctx) return;
    var now = ctx.currentTime;
    if (nextT < now - 0.3) nextT = now + 0.05;
    while (nextT < now + 0.16) {
      scheduleStep(stepN, nextT);
      nextT += STEP; stepN++;
    }
  }

  /* ---------- bar ---------- */
  var tiles = [];
  ORDER.forEach(function (id) {
    var t = TYPES[id];
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tile';
    b.title = t.label;
    b.setAttribute('aria-label', 'Добавить на холст: ' + t.label);
    b.innerHTML = svgFor(t, false);
    bar.appendChild(b);
    tiles.push({ t: t, svg: b.firstChild });

    b.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      ensureAudio();
      var r = layer.getBoundingClientRect();
      var sh = createShape(id, (e.clientX - r.left) / W, (e.clientY - r.top) / canvasH);
      select(sh); front(sh);
      beginDrag(sh, e, 0, 0);
    });
    b.addEventListener('click', function (e) {
      if (e.detail !== 0) return;               // pointer clicks are handled on pointerdown; this is the keyboard path
      var sh = createShape(id, 0.15 + Math.random() * 0.7, 0.2 + Math.random() * 0.5);
      sh.fresh = false;
      select(sh); front(sh);
    });
  });

  function layoutBar() {
    var bs = barScale();
    tiles.forEach(function (x) {
      x.svg.setAttribute('width', x.t.w * bs);
      x.svg.setAttribute('height', x.t.h * bs);
    });
  }

  /* ---------- controls ---------- */
  btnSound.addEventListener('click', function () {
    muted = !muted;
    btnSound.setAttribute('aria-pressed', String(!muted));
    btnSound.textContent = muted ? 'Звук: выкл' : 'Звук: вкл';
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.03);
    else if (!muted) ensureAudio();
  });
  btnClear.addEventListener('click', function () { shapes.slice().forEach(removeShape); });

  function act(name) {
    var sh = selected;
    if (!sh) return;
    if (name === 'del') { removeShape(sh); return; }
    if (name === 'bigger') sh.userS = clamp(sh.userS * 1.12, 0.5, 5);
    if (name === 'smaller') sh.userS = clamp(sh.userS / 1.12, 0.5, 5);
    if (name === 'cw') sh.rot += 15;
    if (name === 'ccw') sh.rot -= 15;
    layoutShape(sh);
  }
  selTools.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (b) act(b.getAttribute('data-act'));
  });

  document.addEventListener('keydown', function (e) {
    var sh = selected;
    if (!sh || e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key, step = 0.01, handled = true;
    if (k === 'Delete' || k === 'Backspace') removeShape(sh);
    else if (k === 'Escape') { sh.el.blur(); select(null); }
    else if (k === '+' || k === '=') act('bigger');
    else if (k === '-' || k === '_') act('smaller');
    else if (k === ']') act('cw');
    else if (k === '[') act('ccw');
    else if (k.indexOf('Arrow') === 0 && e.target.closest && !e.target.closest('.btn')) {
      if (k === 'ArrowLeft') sh.nx = clamp(sh.nx - step, 0, 1);
      if (k === 'ArrowRight') sh.nx = clamp(sh.nx + step, 0, 1);
      if (k === 'ArrowUp') sh.ny = clamp(sh.ny - step, 0, 1);
      if (k === 'ArrowDown') sh.ny = clamp(sh.ny + step, 0, 1);
      layoutShape(sh); applyParams(sh);
    } else handled = false;
    if (handled) e.preventDefault();
  });

  app.addEventListener('pointerdown', function (e) {
    if (e.target === app || e.target.closest('.stage') && !e.target.closest('.cluster')) {
      if (!e.target.closest('.shape')) select(null);
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  function relayout() { measure(); shapes.forEach(layoutShape); layoutBar(); }
  if (window.ResizeObserver) new ResizeObserver(relayout).observe(app);
  window.addEventListener('resize', relayout);
  relayout();
  updateEmpty();
})();