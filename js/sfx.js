/* Nexus Clash — tiny synthesized sound effects (no audio files). */
(function (root) {
  'use strict';
  var SFX = {};
  var ac = null, master = null, muted = false;
  try { muted = root.localStorage.getItem('nxc-muted') === '1'; } catch (e) { /* storage unavailable */ }

  function ensure() {
    if (ac) return true;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    try {
      ac = new AC();
      master = ac.createGain(); master.gain.value = 0.22; master.connect(ac.destination);
    } catch (e) { ac = null; return false; }
    return true;
  }
  SFX.unlock = function () { if (ensure() && ac.state === 'suspended') ac.resume(); };

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted || !ensure() || ac.state !== 'running') return;
    var t0 = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.5, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, vol, cutoff) {
    if (muted || !ensure() || ac.state !== 'running') return;
    var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff || 600;
    var g = ac.createGain(); g.gain.value = vol || 0.8;
    src.connect(f); f.connect(g); g.connect(master); src.start();
  }

  SFX.play = function (name) {
    switch (name) {
      case 'place': tone(420, 0.09, 'square', 0.25); tone(630, 0.1, 'square', 0.2, null, 0.06); break;
      case 'built': tone(520, 0.12, 'triangle', 0.4, 780); break;
      case 'error': tone(150, 0.16, 'sawtooth', 0.3, 110); break;
      case 'income': tone(880, 0.07, 'sine', 0.25); tone(1320, 0.12, 'sine', 0.2, null, 0.07); break;
      case 'research': tone(392, 0.1, 'triangle', 0.4); tone(523, 0.1, 'triangle', 0.4, null, 0.09); tone(784, 0.2, 'triangle', 0.4, null, 0.18); break;
      case 'sell': tone(500, 0.12, 'triangle', 0.3, 260); break;
      case 'strikeCall': tone(900, 0.5, 'sawtooth', 0.25, 200); break;
      case 'strike': noise(1.1, 1.0, 500); tone(70, 0.9, 'sine', 0.9, 30); break;
      case 'alarm': tone(660, 0.14, 'square', 0.3); tone(660, 0.14, 'square', 0.3, null, 0.2); break;
      case 'win': [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.45, null, i * 0.13); }); break;
      case 'lose': [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.35, 'triangle', 0.45, null, i * 0.16); }); break;
      case 'start': tone(330, 0.12, 'square', 0.25); tone(495, 0.2, 'square', 0.25, null, 0.12); break;
    }
  };
  SFX.isMuted = function () { return muted; };
  SFX.setMuted = function (m) {
    muted = !!m;
    try { root.localStorage.setItem('nxc-muted', muted ? '1' : '0'); } catch (e) { /* storage unavailable */ }
  };
  root.NXSfx = SFX;
})(typeof self !== 'undefined' ? self : this);
