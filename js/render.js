/* Nexus Clash — flat canvas renderer (fallback when WebGL is unavailable; also draws the small glyph icons).
   Draws in "view space": the local player is always on the left in blue, so
   player 1 simply sees the world mirrored. Nothing here feeds back into the sim. */
(function (root) {
  'use strict';

  var D = root.NXData;
  var S = root.NXSim;
  var U = D.UNITS;
  var R = {};

  var W = D.WORLD_W, H = D.WORLD_H;
  var TAU = Math.PI * 2;

  var COL = {
    ground: '#1f2740', lane: '#28324f', laneEdge: '#34405f', mark: 'rgba(160,180,230,0.10)',
    me: '#4cc2ff', meDark: '#12466b', meSoft: 'rgba(76,194,255,',
    foe: '#ff7448', foeDark: '#6e2410', foeSoft: 'rgba(255,116,72,',
    brass: '#f3c04b', heal: '#6ff0a8', white: '#f2f5ff', hpBack: 'rgba(8,12,24,0.75)',
    ok: '#7dffb0', bad: '#ff5d6c'
  };
  R.COL = COL;

  // ------------------------------------------------------------ unit shapes
  // Draws a unit glyph centred on the current origin. dir is +1 (facing right) or -1.
  function shape(ctx, key, r, dir, fill, dark, t) {
    var i;
    ctx.fillStyle = fill; ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, r * 0.22); ctx.lineJoin = 'round';
    switch (key) {
      case 'trooper':
        ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COL.white; ctx.lineWidth = Math.max(1, r * 0.3);
        ctx.beginPath(); ctx.moveTo(dir * r * 0.2, 0); ctx.lineTo(dir * r * 1.5, 0); ctx.stroke();
        break;
      case 'brawler':
        ctx.beginPath();
        ctx.moveTo(dir * r * 1.15, 0); ctx.lineTo(dir * r * 0.2, -r); ctx.lineTo(-dir * r, -r * 0.75);
        ctx.lineTo(-dir * r, r * 0.75); ctx.lineTo(dir * r * 0.2, r); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = COL.white; ctx.fillRect(dir * r * 0.15 - r * 0.14, -r * 0.5, r * 0.28, r);
        break;
      case 'scorcher':
        ctx.beginPath();
        ctx.moveTo(dir * r * 1.2, 0); ctx.lineTo(-dir * r * 0.9, -r); ctx.lineTo(-dir * r * 0.5, 0); ctx.lineTo(-dir * r * 0.9, r);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(dir * r * 1.25, 0, r * 0.32, 0, TAU); ctx.fill();
        break;
      case 'lancer':
        ctx.beginPath();
        ctx.moveTo(dir * r * 0.5, -r * 0.8); ctx.lineTo(-dir * r, -r * 0.8); ctx.lineTo(-dir * r, r * 0.8); ctx.lineTo(dir * r * 0.5, r * 0.8);
        ctx.lineTo(dir * r, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COL.white; ctx.lineWidth = Math.max(1, r * 0.26);
        ctx.beginPath(); ctx.moveTo(-dir * r * 0.3, 0); ctx.lineTo(dir * r * 1.9, 0); ctx.stroke();
        break;
      case 'burster':
        ctx.beginPath();
        for (i = 0; i < 8; i++) {
          var a = i / 8 * TAU, rr = i % 2 ? r * 0.7 : r * 1.25;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffd866'; ctx.beginPath(); ctx.arc(0, 0, r * (0.36 + 0.12 * Math.sin(t * 9)), 0, TAU); ctx.fill();
        break;
      case 'skewer':
        ctx.beginPath(); ctx.rect(-r * 0.85, -r * 0.6, r * 1.7, r * 1.2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COL.white; ctx.lineWidth = Math.max(1, r * 0.24);
        ctx.beginPath(); ctx.moveTo(0, -r * 0.2); ctx.lineTo(dir * r * 1.1, -r * 1.35);
        ctx.moveTo(0, r * 0.2); ctx.lineTo(dir * r * 1.1, r * 1.35); ctx.stroke();
        break;
      case 'wasp':
        ctx.beginPath();
        ctx.moveTo(dir * r * 1.2, 0); ctx.lineTo(-dir * r, -r * 1.15); ctx.lineTo(-dir * r * 0.35, 0); ctx.lineTo(-dir * r, r * 1.15);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      case 'mortar':
        ctx.beginPath(); ctx.rect(-r * 0.9, -r * 0.9, r * 1.8, r * 1.8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = COL.white; ctx.beginPath(); ctx.arc(dir * r * 0.15, 0, r * 0.45, 0, TAU); ctx.fill();
        ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(dir * r * 0.15, 0, r * 0.2, 0, TAU); ctx.fill();
        break;
      case 'mender':
        ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = COL.heal;
        ctx.fillRect(-r * 0.6, -r * 0.18, r * 1.2, r * 0.36); ctx.fillRect(-r * 0.18, -r * 0.6, r * 0.36, r * 1.2);
        break;
      case 'juggernaut':
        ctx.beginPath();
        for (i = 0; i < 6; i++) ctx.lineTo(Math.cos(i / 6 * TAU) * r, Math.sin(i / 6 * TAU) * r);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = dark; ctx.fillRect(-r * 0.5, -r * 0.5, r, r);
        ctx.fillStyle = COL.white; ctx.fillRect(dir > 0 ? r * 0.1 : -r * 1.15, -r * 0.16, r * 1.05, r * 0.32);
        break;
      case 'railgun':
        ctx.beginPath(); ctx.rect(-r * 0.9, -r * 0.55, r * 1.5, r * 1.1); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COL.white; ctx.lineWidth = Math.max(1, r * 0.2);
        ctx.beginPath(); ctx.moveTo(-dir * r * 0.6, -r * 0.2); ctx.lineTo(dir * r * 2.2, -r * 0.2);
        ctx.moveTo(-dir * r * 0.6, r * 0.2); ctx.lineTo(dir * r * 2.2, r * 0.2); ctx.stroke();
        break;
      case 'dreadnought':
        ctx.beginPath();
        ctx.moveTo(dir * r * 1.25, 0); ctx.lineTo(dir * r * 0.2, -r * 0.55); ctx.lineTo(-dir * r * 0.6, -r * 0.95);
        ctx.lineTo(-dir * r * 1.1, -r * 0.3); ctx.lineTo(-dir * r * 1.1, r * 0.3); ctx.lineTo(-dir * r * 0.6, r * 0.95);
        ctx.lineTo(dir * r * 0.2, r * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = COL.white; ctx.fillRect(-r * 0.45, -r * 0.12, r * 0.9, r * 0.24);
        break;
      case 'reactor':
        ctx.fillStyle = COL.brass; ctx.strokeStyle = '#7a5a10';
        ctx.beginPath(); ctx.moveTo(0, -r * 1.1); ctx.lineTo(r * 0.85, 0); ctx.lineTo(0, r * 1.1); ctx.lineTo(-r * 0.85, 0); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.lineTo(r * 0.38, 0); ctx.lineTo(0, r * 0.5); ctx.lineTo(-r * 0.38, 0); ctx.closePath(); ctx.fill();
        break;
      case 'turret':
        ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COL.white; ctx.lineWidth = Math.max(1.5, r * 0.3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(dir * r * 1.35, 0); ctx.stroke();
        break;
      case 'strike':
        ctx.strokeStyle = fill; ctx.lineWidth = Math.max(1.5, r * 0.2);
        ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, TAU);
        ctx.moveTo(-r * 1.3, 0); ctx.lineTo(-r * 0.4, 0); ctx.moveTo(r * 0.4, 0); ctx.lineTo(r * 1.3, 0);
        ctx.moveTo(0, -r * 1.3); ctx.lineTo(0, -r * 0.4); ctx.moveTo(0, r * 0.4); ctx.lineTo(0, r * 1.3); ctx.stroke();
        break;
      case 'w':
        ctx.strokeStyle = fill; ctx.lineWidth = Math.max(1.5, r * 0.28); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-r * 0.8, r * 0.8); ctx.lineTo(r * 0.8, -r * 0.8);
        ctx.moveTo(r * 0.1, -r * 0.9); ctx.lineTo(r * 0.9, -r * 0.9); ctx.lineTo(r * 0.9, -r * 0.1); ctx.stroke(); ctx.lineCap = 'butt';
        break;
      case 'a':
        ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.85, -r * 0.55); ctx.lineTo(r * 0.7, r * 0.45); ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.7, r * 0.45); ctx.lineTo(-r * 0.85, -r * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      case 't':
        for (i = 0; i < 3; i++) { ctx.fillRect(-r * 0.9 + i * r * 0.18, r * 0.5 - i * r * 0.62, r * (1.8 - i * 0.36), r * 0.4); }
        break;
      default:
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
    }
  }
  R.shape = shape;

  // Small icon canvases for the HUD cards.
  R.iconCanvas = function (key, size, color) {
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var c = document.createElement('canvas');
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = size + 'px';
    var ctx = c.getContext('2d');
    ctx.scale(dpr, dpr); ctx.translate(size / 2 - (U[key] ? 1 : 0), size / 2);
    var big = key === 'juggernaut' || key === 'dreadnought';
    shape(ctx, key, size * (big ? 0.34 : 0.27), 1, color || COL.me, COL.meDark, 0);
    return c;
  };

  // --------------------------------------------------------------- renderer
  R.create = function (canvas) {
    var ctx = canvas.getContext('2d');
    var cw = 1, ch = 1, dpr = 1;
    var cam = { x: W / 2, y: H / 2, scale: 0.5, min: 0.3 };
    var flip = false, viewer = 0;
    var session = null;
    var smooth = new Map();          // unit id -> smoothed draw position
    var fx = [];                     // particles and beams
    var floats = [];                 // floating text
    var shake = 0, lastNow = 0, time = 0;
    var flash = [0, 0];              // nexus hit flash per owner
    var lastHp = [0, 0];
    var seen = 0;

    function vx(x) { return flip ? W - x : x; }
    function colorOf(o) { return o === viewer ? COL.me : COL.foe; }
    function darkOf(o) { return o === viewer ? COL.meDark : COL.foeDark; }
    function softOf(o, a) { return (o === viewer ? COL.meSoft : COL.foeSoft) + a + ')'; }
    function dirOf(o) { return o === viewer ? 1 : -1; }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, root.devicePixelRatio || 1);
      cw = Math.max(1, rect.width); ch = Math.max(1, rect.height);
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      var old = cam.min;
      cam.min = Math.min(cw / W, ch / H);
      if (cam.scale <= old + 1e-6 || cam.scale < cam.min) cam.scale = cam.min;
      clampCam();
    }
    function clampCam() {
      if (cam.scale < cam.min) cam.scale = cam.min;
      if (cam.scale > 2.4) cam.scale = 2.4;
      var hw = cw / cam.scale / 2, hh = ch / cam.scale / 2;
      cam.x = hw >= W / 2 ? W / 2 : Math.max(hw, Math.min(W - hw, cam.x));
      cam.y = hh >= H / 2 ? H / 2 : Math.max(hh, Math.min(H - hh, cam.y));
    }
    function toScreen(wx, wy) {     // sim coords -> css pixels
      return { x: (vx(wx) - cam.x) * cam.scale + cw / 2, y: (wy - cam.y) * cam.scale + ch / 2 };
    }
    function toWorld(px, py) {      // css pixels -> sim coords
      var x = (px - cw / 2) / cam.scale + cam.x;
      return { x: flip ? W - x : x, y: (py - ch / 2) / cam.scale + cam.y };
    }
    function zoomAt(px, py, factor) {
      var before = toWorld(px, py);
      cam.scale *= factor; clampCam();
      var after = toWorld(px, py);
      cam.x += vx(before.x) - vx(after.x); cam.y += before.y - after.y;
      clampCam();
    }
    function pan(dxPx, dyPx) { cam.x -= dxPx / cam.scale; cam.y -= dyPx / cam.scale; clampCam(); }

    function setSession(s) {
      session = s;
      viewer = s.me >= 0 ? s.me : 0;
      flip = viewer === 1;
      smooth.clear(); fx.length = 0; floats.length = 0; shake = 0;
      lastHp[0] = D.NEXUS.hp; lastHp[1] = D.NEXUS.hp; flash[0] = flash[1] = 0;
      cam.scale = cam.min; cam.x = W / 2; cam.y = H / 2; clampCam();
    }

    // which of the owner's plots / pads is under a sim-space point
    function cellAt(owner, wx, wy) { return D.cellAt(owner, wx, wy); }
    function padAt(owner, wx, wy) {
      for (var p = 0; p < 2; p++) {
        var px = D.mirrorX(owner, D.TURRET.pads[p].x), py = D.TURRET.pads[p].y;
        var dx = wx - px, dy = wy - py;
        if (dx * dx + dy * dy <= 46 * 46) return p;
      }
      return -1;
    }

    // ------------------------------------------------------------ effects
    function spark(x, y, color, n, speed, life, size) {
      if (fx.length > 700) return;
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.65);
        fx.push({ type: 'p', x: x, y: y, dx: Math.cos(a) * sp, dy: Math.sin(a) * sp, t: 0, life: life * (0.6 + Math.random() * 0.4), color: color, size: size });
      }
    }
    function ring(x, y, r0, r1, life, color, width) {
      fx.push({ type: 'r', x: x, y: y, r0: r0, r1: r1, t: 0, life: life, color: color, w: width || 2 });
    }

    function onEvents(evs) {
      for (var i = 0; i < evs.length; i++) {
        var e = evs[i], x, y, tx, ty;
        switch (e.e) {
          case 'shot':
            if (fx.length > 700) break;
            x = vx(e.x); y = e.y - (e.air ? 26 : 0); tx = vx(e.tx); ty = e.ty - (e.tair ? 26 : 0);
            if (e.k === 'railgun') fx.push({ type: 'beam', x: x, y: y, tx: tx, ty: ty, t: 0, life: 0.28, color: '#dff6ff', w: 3 });
            else if (e.k === 'scorcher') fx.push({ type: 'flame', x: x, y: y, tx: tx, ty: ty, t: 0, life: 0.3 });
            else if (e.k === 'mortar') fx.push({ type: 'shell', x: x, y: y, tx: tx, ty: ty, t: 0, life: e.d / D.TICK_RATE, color: colorOf(e.o) });
            else if (e.k === 'brawler') ring(tx, ty, 2, 9, 0.15, COL.white, 1.5);
            else if (e.k === 'juggernaut') fx.push({ type: 'bolt', x: x, y: y, tx: tx, ty: ty, t: 0, life: 0.12, color: '#ffd9a0', w: 4 });
            else fx.push({ type: 'bolt', x: x, y: y, tx: tx, ty: ty, t: 0, life: 0.1, color: e.k === 'nexus' || e.k === 'turret' ? colorOf(e.o) : (e.k === 'lancer' ? '#ffe9a8' : COL.white), w: e.k === 'nexus' || e.k === 'turret' ? 2.5 : (e.k === 'lancer' ? 2 : 1.2) });
            break;
          case 'splash':
            if (e.k === 'burster') break;
            ring(vx(e.x), e.y, e.r * 0.3, e.r, 0.3, e.k === 'scorcher' ? 'rgba(255,170,70,0.7)' : 'rgba(255,230,190,0.8)', 2);
            if (e.k === 'mortar') spark(vx(e.x), e.y, '#ffd9a0', 6, 90, 0.4, 2.2);
            break;
          case 'boom':
            ring(vx(e.x), e.y, 8, 66, 0.35, '#ffcf5a', 4); spark(vx(e.x), e.y, '#ffb347', 10, 160, 0.45, 2.6);
            break;
          case 'die':
            spark(vx(e.x), e.y - (U[e.k].air ? 26 : 0), colorOf(e.o), U[e.k].r > 14 ? 14 : 5, U[e.k].r > 14 ? 150 : 80, 0.5, U[e.k].r > 14 ? 3 : 2);
            if (U[e.k].r > 14) ring(vx(e.x), e.y, 6, 44, 0.4, colorOf(e.o), 3);
            if (e.o !== viewer && session && session.me >= 0 && e.n >= 3 && floats.length < 40) floats.push({ x: vx(e.x), y: e.y - 14, text: '+' + e.n, t: 0, life: 0.9, color: COL.brass, size: 13 });
            break;
          case 'heal':
            if (fx.length < 700) fx.push({ type: 'bolt', x: vx(e.x), y: e.y, tx: vx(e.tx), ty: e.ty, t: 0, life: 0.22, color: COL.heal, w: 1.6 });
            break;
          case 'nuke':
            ring(vx(e.x), e.y, 20, D.NUKE.radius, 0.6, '#ffffff', 10);
            ring(vx(e.x), e.y, 10, D.NUKE.radius * 0.8, 0.9, '#ffb347', 6);
            fx.push({ type: 'blast', x: vx(e.x), y: e.y, r: D.NUKE.radius, t: 0, life: 0.7 });
            spark(vx(e.x), e.y, '#ffd9a0', 40, 420, 0.9, 3.5);
            shake = 14;
            break;
          case 'income':
            if (session && e.o === viewer && session.me >= 0) {
              var nx = S.nexusOf(session.state, e.o);
              floats.push({ x: vx(nx.x), y: nx.y - 96, text: '+' + e.n, t: 0, life: 1.6, color: COL.brass, size: 26 });
            }
            break;
          case 'built':
            var col = e.i % D.GRID.cols, row = (e.i - col) / D.GRID.cols, cc = D.cellCenter(e.o, col, row);
            ring(vx(cc.x), cc.y, 10, 46, 0.4, colorOf(e.o), 2);
            break;
          case 'upgrade':
            ring(vx(e.x), e.y, 10, 54, 0.5, COL.brass, 3);
            break;
          case 'turretDown':
            ring(vx(e.x), e.y, 10, e.f ? 130 : 80, 0.6, colorOf(e.o), 5); spark(vx(e.x), e.y, colorOf(e.o), e.f ? 40 : 24, 220, 0.8, 3); shake = Math.max(shake, e.f ? 10 : 6);
            break;
          case 'end':
            if (e.w === 0 || e.w === 1) {
              var dn = S.nexusOf(session.state, 1 - e.w);
              ring(vx(dn.x), dn.y, 20, 320, 1.2, '#ffffff', 12); spark(vx(dn.x), dn.y, colorOf(1 - e.w), 70, 520, 1.6, 4); shake = 22;
            }
            break;
        }
      }
    }

    // ------------------------------------------------------------- drawing
    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }

    function hpBar(x, y, w, frac, color, h) {
      h = h || 3;
      ctx.fillStyle = COL.hpBack; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, frac)), h);
    }

    function drawGround() {
      var px = 1 / cam.scale;
      ctx.fillStyle = COL.ground;
      ctx.fillRect(cam.x - cw / cam.scale, cam.y - ch / cam.scale, 2 * cw / cam.scale, 2 * ch / cam.scale);
      // the lane
      ctx.fillStyle = COL.lane;
      roundRect(-40, D.LANE_TOP - 40, W + 80, D.LANE_BOTTOM - D.LANE_TOP + 80, 60); ctx.fill();
      ctx.strokeStyle = COL.laneEdge; ctx.lineWidth = 2 * px; ctx.stroke();
      // base tints (left is always you)
      var g = ctx.createLinearGradient(0, 0, 900, 0);
      g.addColorStop(0, COL.meSoft + '0.16)'); g.addColorStop(1, COL.meSoft + '0)');
      ctx.fillStyle = g; ctx.fillRect(0, D.LANE_TOP - 40, 900, D.LANE_BOTTOM - D.LANE_TOP + 80);
      g = ctx.createLinearGradient(W, 0, W - 900, 0);
      g.addColorStop(0, COL.foeSoft + '0.16)'); g.addColorStop(1, COL.foeSoft + '0)');
      ctx.fillStyle = g; ctx.fillRect(W - 900, D.LANE_TOP - 40, 900, D.LANE_BOTTOM - D.LANE_TOP + 80);
      // distance marks
      ctx.strokeStyle = COL.mark; ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      for (var x = 900; x <= W - 900; x += 100) {
        var long = (x - W / 2) % 200 === 0;
        ctx.moveTo(x, D.LANE_TOP - 40); ctx.lineTo(x, D.LANE_TOP - 40 + (long ? 26 : 12));
        ctx.moveTo(x, D.LANE_BOTTOM + 40); ctx.lineTo(x, D.LANE_BOTTOM + 40 - (long ? 26 : 12));
      }
      ctx.stroke();
      ctx.setLineDash([14, 16]);
      ctx.beginPath();
      ctx.moveTo(W / 2, D.LANE_TOP - 20); ctx.lineTo(W / 2, D.MID_Y - D.DIVIDER.half);
      ctx.moveTo(W / 2, D.MID_Y + D.DIVIDER.half); ctx.lineTo(W / 2, D.LANE_BOTTOM + 20);
      ctx.stroke();
      ctx.setLineDash([]);
      // the divider between the two lanes: a wall out of each base, then the channel
      ctx.beginPath();
      var dx0 = D.DIVIDER.x0, dx;
      for (dx = dx0; dx <= W - dx0; dx += 20) { if (dx === dx0) ctx.moveTo(dx, D.MID_Y); else ctx.lineTo(dx, D.MID_Y - D.dividerHalf(dx)); }
      for (dx = W - dx0; dx >= dx0; dx -= 20) ctx.lineTo(dx, D.MID_Y + D.dividerHalf(dx));
      ctx.closePath();
      ctx.fillStyle = COL.ground; ctx.fill();
      ctx.strokeStyle = COL.laneEdge; ctx.lineWidth = 2 * px; ctx.stroke();
    }

    function drawBase(st, o, ui) {
      var p = st.players[o];
      var g = D.GRID, i, c, r, cc, b;
      var mine = session.me === o;
      var color = colorOf(o), px = 1 / cam.scale;
      var half = g.cell / 2 - 5;
      for (i = 0; i < D.GRID_CELLS; i++) {
        c = i % g.cols; r = (i - c) / g.cols;
        cc = D.cellCenter(o, c, r);
        var x = vx(cc.x), y = cc.y;
        b = p.grid[i];
        if (!b) {
          ctx.strokeStyle = softOf(o, mine && ui.placing && ui.placing !== 'turret' ? 0.5 : 0.16);
          ctx.lineWidth = 1.2 * px;
          roundRect(x - half, y - half, half * 2, half * 2, 8); ctx.stroke();
          continue;
        }
        var building = b.build > 0;
        ctx.globalAlpha = building ? 0.55 : 1;
        ctx.fillStyle = '#141b30';
        roundRect(x - half, y - half, half * 2, half * 2, 8); ctx.fill();
        ctx.strokeStyle = b.u === 'reactor' ? COL.brass : color; ctx.lineWidth = 2 * px; ctx.stroke();
        ctx.save(); ctx.translate(x, y - 3);
        var big = b.u === 'juggernaut' || b.u === 'dreadnought';
        shape(ctx, b.u, big ? 19 : 15, dirOf(o), color, darkOf(o), time);
        ctx.restore();
        ctx.globalAlpha = 1;
        if (building) {
          hpBar(x, y + half - 9, half * 1.5, 1 - b.build / D.BUILD_TICKS, COL.white, 4);
        } else if (b.u === 'reactor') {
          ctx.fillStyle = COL.brass;
          for (var l = 0; l < b.lvl; l++) ctx.fillRect(x - 17 + l * 9, y + half - 10, 6, 5);
        } else {
          // time until this building's next wave
          var per = U[b.u].periodTicks;
          var frac = (st.tick % per) / per;
          ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x - half + 6, y + half - 8, half * 2 - 12, 3);
          ctx.fillStyle = color; ctx.fillRect(x - half + 6, y + half - 8, (half * 2 - 12) * frac, 3);
        }
      }
      // turret pads
      for (i = 0; i < 2; i++) {
        var t = S.turretOf(st, o, i);
        var tx = vx(t.x), ty = t.y;
        if (t.lvl === 0) {
          ctx.strokeStyle = softOf(o, mine && ui.placing === 'turret' ? 0.7 : 0.22); ctx.lineWidth = 1.5 * px;
          ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(tx, ty, 30, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
          continue;
        }
        ctx.globalAlpha = t.build > 0 ? 0.55 : 1;
        ctx.fillStyle = '#141b30'; ctx.beginPath(); ctx.arc(tx, ty, 30, 0, TAU); ctx.fill();
        ctx.strokeStyle = color; ctx.lineWidth = 2 * px; ctx.stroke();
        if (t.lvl > 1) { ctx.beginPath(); ctx.arc(tx, ty, 35, 0, TAU); ctx.stroke(); }
        ctx.save(); ctx.translate(tx, ty); shape(ctx, 'turret', 20, dirOf(o), color, darkOf(o), time); ctx.restore();
        ctx.globalAlpha = 1;
        if (t.build > 0) hpBar(tx, ty + 38, 50, 1 - t.build / D.BUILD_TICKS, COL.white, 4);
        else hpBar(tx, ty - 44, 54, t.hp / t.maxHp, color, 4);
      }
      // forward turret (never rebuilt: only a scorched footing is left once it falls)
      var ft = S.frontOf(st, o), fx2 = vx(ft.x), fy2 = ft.y;
      ctx.beginPath();
      for (i = 0; i < 6; i++) ctx.lineTo(fx2 + Math.cos(i / 6 * TAU + TAU / 12) * 40, fy2 + Math.sin(i / 6 * TAU + TAU / 12) * 40);
      ctx.closePath();
      if (ft.lvl > 0) {
        ctx.fillStyle = '#141b30'; ctx.fill();
        ctx.strokeStyle = color; ctx.lineWidth = 3 * px; ctx.stroke();
        ctx.save(); ctx.translate(fx2, fy2); shape(ctx, 'turret', 25, dirOf(o), color, darkOf(o), time); ctx.restore();
        hpBar(fx2, fy2 - 54, 64, ft.hp / ft.maxHp, color, 5);
      } else {
        ctx.fillStyle = 'rgba(8,10,18,0.6)'; ctx.fill();
        ctx.strokeStyle = softOf(o, 0.3); ctx.lineWidth = 1.5 * px; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(fx2 - 14, fy2 - 14); ctx.lineTo(fx2 + 14, fy2 + 14); ctx.moveTo(fx2 + 14, fy2 - 14); ctx.lineTo(fx2 - 14, fy2 + 14); ctx.stroke();
      }
      // nexus
      var nx = S.nexusOf(st, o);
      var X = vx(nx.x), Y = nx.y;
      var pulse = 0.5 + 0.5 * Math.sin(time * 2 + o);
      ctx.fillStyle = softOf(o, 0.10 + 0.05 * pulse);
      ctx.beginPath(); ctx.arc(X, Y, 104, 0, TAU); ctx.fill();
      ctx.fillStyle = '#141b30'; ctx.strokeStyle = color; ctx.lineWidth = 4 * Math.max(px, 1);
      ctx.beginPath();
      for (i = 0; i < 6; i++) ctx.lineTo(X + Math.cos(i / 6 * TAU + TAU / 12) * 72, Y + Math.sin(i / 6 * TAU + TAU / 12) * 72);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = flash[o] > 0 ? COL.white : color;
      ctx.beginPath();
      for (i = 0; i < 6; i++) ctx.lineTo(X + Math.cos(i / 6 * TAU + time * 0.4 * dirOf(o)) * (34 + 4 * pulse), Y + Math.sin(i / 6 * TAU + time * 0.4 * dirOf(o)) * (34 + 4 * pulse));
      ctx.closePath(); ctx.fill();
      hpBar(X, Y - 98, 130, nx.hp / nx.maxHp, color, 7);
    }

    function drawUnits(st, air, dt) {
      var units = st.units, k = 1 - Math.exp(-dt * 16);
      for (var i = 0; i < units.length; i++) {
        var u = units[i], def = U[u.k];
        if (def.air !== air) continue;
        var s = smooth.get(u.id);
        if (!s) { s = { x: u.x, y: u.y, seen: seen }; smooth.set(u.id, s); }
        else { s.x += (u.x - s.x) * k; s.y += (u.y - s.y) * k; s.seen = seen; }
        var x = vx(s.x), y = s.y;
        if (air) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.beginPath(); ctx.ellipse(x, y + 4, def.r * 0.9, def.r * 0.45, 0, 0, TAU); ctx.fill();
          y -= 26 + Math.sin(time * 3 + u.id) * 2;
        }
        var vr = def.r * 1.2;        // drawn a little larger than the collision size, for legibility
        ctx.save(); ctx.translate(x, y);
        shape(ctx, u.k, vr, dirOf(u.o), colorOf(u.o), darkOf(u.o), time + u.id);
        ctx.restore();
        var full = D.unitOf(st.players[u.o], u.k).hp;       // upgrades can raise it
        if (u.bn > 0) { ctx.fillStyle = 'rgba(255,150,50,' + (0.5 + 0.3 * Math.sin(time * 20 + u.id)) + ')'; ctx.beginPath(); ctx.arc(x, y - vr * 0.4, vr * 0.5, 0, TAU); ctx.fill(); }
        if (u.sl > 0) { ctx.strokeStyle = 'rgba(120,200,255,0.8)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, vr + 3, 0, TAU); ctx.stroke(); }
        if (u.hp < full) hpBar(x, y - vr - 7, Math.max(16, vr * 2), u.hp / full, u.hp / full > 0.4 ? '#8dff9d' : '#ff6b6b', 3);
      }
    }

    function drawFx(dt) {
      var keep = 0, i, f, a, px, py;
      ctx.lineCap = 'round';
      for (i = 0; i < fx.length; i++) {
        f = fx[i]; f.t += dt;
        if (f.t >= f.life) continue;
        fx[keep++] = f;
        a = f.t / f.life;
        switch (f.type) {
          case 'p':
            f.x += f.dx * dt; f.y += f.dy * dt; f.dx *= 0.94; f.dy *= 0.94;
            ctx.globalAlpha = 1 - a; ctx.fillStyle = f.color;
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
            break;
          case 'r':
            ctx.globalAlpha = 1 - a; ctx.strokeStyle = f.color; ctx.lineWidth = f.w * (1 - a * 0.6);
            ctx.beginPath(); ctx.arc(f.x, f.y, f.r0 + (f.r1 - f.r0) * (1 - (1 - a) * (1 - a)), 0, TAU); ctx.stroke();
            break;
          case 'bolt':
            // a short streak travelling from shooter to target
            var h0 = Math.max(0, a - 0.35), h1 = Math.min(1, a + 0.25);
            ctx.globalAlpha = 0.95; ctx.strokeStyle = f.color; ctx.lineWidth = f.w;
            ctx.beginPath(); ctx.moveTo(f.x + (f.tx - f.x) * h0, f.y + (f.ty - f.y) * h0);
            ctx.lineTo(f.x + (f.tx - f.x) * h1, f.y + (f.ty - f.y) * h1); ctx.stroke();
            break;
          case 'beam':
            ctx.globalAlpha = 1 - a; ctx.strokeStyle = f.color; ctx.lineWidth = f.w * (1 - a) + 0.5;
            ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.tx, f.ty); ctx.stroke();
            break;
          case 'flame':
            ctx.globalAlpha = 0.55 * (1 - a); ctx.fillStyle = a < 0.4 ? '#ffe08a' : '#ff9a3c';
            px = f.x + (f.tx - f.x) * (0.4 + a * 0.6); py = f.y + (f.ty - f.y) * (0.4 + a * 0.6);
            ctx.beginPath(); ctx.arc(px, py, 8 + a * 22, 0, TAU); ctx.fill();
            break;
          case 'shell':
            px = f.x + (f.tx - f.x) * a; py = f.y + (f.ty - f.y) * a;
            ctx.globalAlpha = 0.3; ctx.fillStyle = '#000';
            ctx.beginPath(); ctx.arc(px, py, 4, 0, TAU); ctx.fill();
            ctx.globalAlpha = 1; ctx.fillStyle = '#ffe9c0';
            ctx.beginPath(); ctx.arc(px, py - Math.sin(a * Math.PI) * 90, 4.5, 0, TAU); ctx.fill();
            break;
          case 'blast':
            ctx.globalAlpha = 0.5 * (1 - a); ctx.fillStyle = '#fff3d6';
            ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.6 + 0.4 * a), 0, TAU); ctx.fill();
            break;
        }
      }
      fx.length = keep;
      ctx.globalAlpha = 1; ctx.lineCap = 'butt';

      keep = 0;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (i = 0; i < floats.length; i++) {
        f = floats[i]; f.t += dt;
        if (f.t >= f.life) continue;
        floats[keep++] = f;
        a = f.t / f.life;
        var size = Math.max(f.size, 11 / cam.scale * (f.size > 20 ? 1.5 : 1));
        ctx.globalAlpha = a < 0.7 ? 1 : (1 - a) / 0.3;
        ctx.font = '700 ' + size + 'px "Chakra Petch", sans-serif';
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(f.text, f.x + 1.5, f.y - a * 40 + 1.5);
        ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - a * 40);
      }
      floats.length = keep;
      ctx.globalAlpha = 1;
    }

    function drawOverlays(st, ui) {
      var px = 1 / cam.scale, i, cc;
      var me = session.me;
      // incoming orbital strikes
      for (i = 0; i < st.nukes.length; i++) {
        var nk = st.nukes[i];
        var a = 1 - nk.t / D.NUKE.delayTicks;
        var X = vx(nk.x);
        ctx.strokeStyle = '#ffdf8a'; ctx.lineWidth = 3 * px;
        ctx.setLineDash([16, 10]); ctx.lineDashOffset = -time * 60;
        ctx.beginPath(); ctx.arc(X, nk.y, D.NUKE.radius, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,200,90,' + (0.08 + 0.2 * a) + ')';
        ctx.beginPath(); ctx.arc(X, nk.y, D.NUKE.radius * a, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.3 + 0.7 * a) + ')'; ctx.lineWidth = (2 + 8 * a) * px;
        ctx.beginPath(); ctx.moveTo(X, nk.y - 1400 * (1 - a)); ctx.lineTo(X, nk.y - 1400 * (1 - a) - 500); ctx.stroke();
      }
      if (me < 0) return;
      var p = st.players[me];
      var half = D.GRID.cell / 2 - 5;
      // buildings on their way to the simulation (network delay)
      var pend = session.pendingCommands();
      for (i = 0; i < pend.length; i++) {
        var c = pend[i];
        if (c.t !== 'b') continue;
        cc = D.cellCenter(me, c.c, c.r);
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = COL.me; ctx.lineWidth = 2 * px;
        roundRect(vx(cc.x) - half, cc.y - half, half * 2, half * 2, 8); ctx.stroke();
        ctx.save(); ctx.translate(vx(cc.x), cc.y - 3); shape(ctx, c.u, 15, 1, COL.me, COL.meDark, time); ctx.restore();
        ctx.globalAlpha = 1;
      }
      // selection
      if (ui.selected) {
        var sx, sy, sr;
        if (ui.selected.pad !== undefined) { var t = S.turretOf(st, me, ui.selected.pad); sx = vx(t.x); sy = t.y; sr = 40; }
        else { cc = D.cellCenter(me, ui.selected.c, ui.selected.r); sx = vx(cc.x); sy = cc.y; sr = half + 6; }
        ctx.strokeStyle = COL.white; ctx.lineWidth = 2.5 * px; ctx.setLineDash([8, 6]); ctx.lineDashOffset = -time * 20;
        ctx.beginPath(); ctx.arc(sx, sy, sr + 4, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        if (ui.selected.pad !== undefined) {
          var tt = S.turretOf(st, me, ui.selected.pad);
          if (tt.lvl > 0) {
            ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5 * px;
            ctx.beginPath(); ctx.arc(sx, sy, D.TURRET.levels[tt.lvl - 1].range + tt.r, 0, TAU); ctx.stroke();
          }
        }
      }
      // placement preview
      if (ui.placing && ui.mouse) {
        if (ui.placing === 'strike') {
          ctx.strokeStyle = '#ffdf8a'; ctx.lineWidth = 3 * px; ctx.setLineDash([16, 10]); ctx.lineDashOffset = -time * 60;
          ctx.beginPath(); ctx.arc(vx(ui.mouse.x), ui.mouse.y, D.NUKE.radius, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,200,90,0.12)'; ctx.fill();
        } else if (ui.placing === 'turret') {
          var pad = padAt(me, ui.mouse.x, ui.mouse.y);
          if (pad >= 0) {
            var tp = S.turretOf(st, me, pad);
            var okT = tp.lvl === 0;
            ctx.strokeStyle = okT ? COL.ok : COL.bad; ctx.lineWidth = 3 * px;
            ctx.beginPath(); ctx.arc(vx(tp.x), tp.y, 34, 0, TAU); ctx.stroke();
            ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5 * px;
            ctx.beginPath(); ctx.arc(vx(tp.x), tp.y, D.TURRET.levels[0].range + tp.r, 0, TAU); ctx.stroke();
          }
        } else {
          var cell = cellAt(me, ui.mouse.x, ui.mouse.y);
          if (cell) {
            cc = D.cellCenter(me, cell.c, cell.r);
            var free = !p.grid[D.cellIndex(cell.c, cell.r)];
            for (i = 0; i < pend.length; i++) if (pend[i].t === 'b' && pend[i].c === cell.c && pend[i].r === cell.r) free = false;
            ctx.strokeStyle = free ? COL.ok : COL.bad; ctx.lineWidth = 3 * px;
            roundRect(vx(cc.x) - half, cc.y - half, half * 2, half * 2, 8); ctx.stroke();
            if (free) {
              ctx.globalAlpha = 0.6; ctx.save(); ctx.translate(vx(cc.x), cc.y - 3);
              shape(ctx, ui.placing, 15, 1, COL.me, COL.meDark, time); ctx.restore(); ctx.globalAlpha = 1;
            }
          }
        }
      }
    }

    function frame(now, ui) {
      if (!session) return;
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0.016;
      lastNow = now; time += dt; seen++;
      var st = session.state;

      // nexus hit flash
      for (var o = 0; o < 2; o++) {
        var hp = st.structs[o].hp;
        if (hp < lastHp[o] - 0.5) flash[o] = 0.08;
        else if (flash[o] > 0) flash[o] -= dt;
        lastHp[o] = hp;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = COL.ground; ctx.fillRect(0, 0, canvas.width, canvas.height);
      var sx = 0, sy = 0;
      if (shake > 0.2) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; shake *= Math.pow(0.02, dt); } else shake = 0;
      var s = cam.scale * dpr;
      ctx.setTransform(s, 0, 0, s, (cw / 2 - cam.x * cam.scale + sx) * dpr, (ch / 2 - cam.y * cam.scale + sy) * dpr);

      drawGround();
      drawBase(st, 0, ui); drawBase(st, 1, ui);
      drawUnits(st, false, dt);
      drawUnits(st, true, dt);
      drawFx(dt);
      drawOverlays(st, ui);

      if (seen % 120 === 0) smooth.forEach(function (v, id) { if (v.seen < seen - 2) smooth.delete(id); });
    }

    return {
      resize: resize, setSession: setSession, setMode: function () {}, frame: frame, onEvents: onEvents,
      toWorld: toWorld, toScreen: toScreen, zoomAt: zoomAt, pan: pan,
      cellAt: cellAt, padAt: padAt,
      camScale: function () { return cam.scale; },
      isZoomed: function () { return cam.scale > cam.min + 1e-4; }
    };
  };

  root.NXRender2D = R;
})(typeof self !== 'undefined' ? self : this);
