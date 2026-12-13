/* Nexus Clash — 3D renderer (three.js).
   Two lanes cross a land bridge between two fortified headlands on a frontier world,
   parted by a water channel in the open and by a spine wall at each base's gates:
   painted ground, low-poly terrain, a lagoon, a sky that runs from afternoon to
   night as the match heads for overtime, instanced low-poly units, bloom, a
   tilt-shift grade, smoke, scorch marks and debris.
   Like the flat renderer it draws in "view space": you are always on the left in
   azure. Nothing here feeds back into the simulation.
   Falls back to the flat canvas renderer when WebGL 2 is not available. */
(function (root) {
  'use strict';

  var T = root.THREE, D = root.NXData, S = root.NXSim, M = root.NXModels, R2 = root.NXRender2D;
  var U = D.UNITS;
  var W = D.WORLD_W, H = D.WORLD_H;
  var TAU = Math.PI * 2;

  var R = { COL: R2.COL, shape: R2.shape, is3d: false };
  var live = null;                 // the active 3D renderer (for portraits)

  var qs = new URLSearchParams(root.location ? root.location.search : '');
  var FORCE_2D = qs.get('r') === '2d';
  var FORCE_Q = qs.get('q');
  var FORCE_TOD = qs.get('tod') ? parseFloat(qs.get('tod')) : NaN;   // ?tod=9 pins the time of day (minutes)

  var FIELD = { x0: -170, x1: W + 170, z0: -90, z1: H + 90 };        // the painted, perfectly flat ground
  var FORT = { x0: -130, x1: 884, z0: -64, z1: H + 58 };            // base perimeter (left base; mirrored for the right)
  var EXT = (W - 2600) / 2;        // the headlands were shaped for a 2600-long map: a longer one stretches the causeway between them
  var FT = D.TURRET.front;
  var WATER_Y = -40;
  var FOV = 30;
  var CAP = 280;                   // instances per unit type and team
  var MENU_TIME = 6.6;             // the title screen sits in the golden hour

  function mulberry(s) {
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function sstep(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function hash2(ix, iz, seed) {
    var h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, z, seed, period) {
    var ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    var x1 = ix + 1, z1 = iz + 1;
    if (period) { ix = ((ix % period) + period) % period; iz = ((iz % period) + period) % period; x1 = ((x1 % period) + period) % period; z1 = ((z1 % period) + period) % period; }
    var a = hash2(ix, iz, seed), b = hash2(x1, iz, seed), c = hash2(ix, z1, seed), d = hash2(x1, z1, seed);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }
  function fbm(x, z, oct, seed) {
    var s = 0, a = 0.5, n = 0;
    for (var i = 0; i < oct; i++) { s += vnoise(x, z, seed + i * 17) * a; n += a; x *= 2.03; z *= 2.03; a *= 0.5; }
    return s / n;
  }

  // ================================================================= terrain
  // Signed distance to the shore, positive on land. The lane is a causeway between
  // two wide headlands, with a lagoon behind it and open water in front.
  function shoreDist(x, z) {
    var hl = sstep(470 + EXT, 1010 + EXT, Math.abs(x - W / 2));
    var wob = fbm(x * 0.0034, z * 0.0034, 3, 11) - 0.5;
    var half = 700 + hl * 1500 + wob * (70 + hl * 520);
    var sd = half - Math.abs(z - H / 2);
    var north = (-1750 + (fbm(x * 0.0017, 7.3, 3, 23) - 0.5) * 700) - z;
    return Math.max(sd, north);
  }
  function groundH(x, z) {
    var sd = shoreDist(x, z);
    var ox = Math.max(-270 - x, x - (W + 270), 0), oz = Math.max(-150 - z, z - (H + 150), 0);
    var dOut = Math.sqrt(ox * ox + oz * oz);
    var hill = sstep(0, 560, dOut);
    var n1 = fbm(x * 0.0019 + 3.1, z * 0.0019 - 1.7, 4, 5);
    var land = hill * (14 + n1 * n1 * 400);
    var cx = x - W / 2, cz = z - H / 2;
    var rad = Math.sqrt(cx * cx * 0.5 + cz * cz);
    var mount = sstep(3300, 5700, rad);
    land += mount * (120 + fbm(x * 0.0011, z * 0.0011, 4, 41) * 820);
    // carved terraces
    var th = 38, t = land / th, f = Math.floor(t);
    land = lerp(land, (f + sstep(0.3, 0.7, t - f)) * th, 0.75);
    var bed = -120 - fbm(x * 0.003, z * 0.003, 2, 9) * 40;
    var h = bed + (land - bed) * sstep(-80, 50, sd);
    if (mount > 0 && sd < 50) h = Math.max(h, bed + (land - bed) * mount);
    var cut = channelCut(x, z);
    if (cut > 0) h = lerp(h, bed, cut);
    return h;
  }
  // The channel that parts the two lanes: 0 on dry ground, 1 at its bed. The lip of
  // the bank sits BANK inside the line the simulation holds units to.
  var MID = D.MID_Y, DV = D.DIVIDER, BANK = 26;
  function channelCut(x, z) {
    var e = D.dividerHalf(x) - BANK - Math.abs(z - MID);
    return e <= 0 ? 0 : sstep(0, 50, e);
  }
  // swap a stretch of a grid axis for finer steps
  function refine(axis, lo, hi, step) {
    var out = axis.filter(function (v) { return v < lo - step * 0.5 || v > hi + step * 0.5; });
    for (var v = lo; v <= hi + 0.01; v += step) out.push(v);
    return out.sort(function (a, b) { return a - b; });
  }
  function gridAxis(lo, hi, c0, c1, fine, grow) {
    var a = [], x, st;
    for (x = c0; x <= c1 + 0.01; x += fine) a.push(x);
    st = fine; x = c0; while (x > lo) { st *= grow; x -= st; a.unshift(x); }
    st = fine; x = a[a.length - 1]; while (x < hi) { st *= grow; x += st; a.push(x); }
    return a;
  }
  var HEX = {};
  function rgbHex(hex) { return HEX[hex] || (HEX[hex] = (function () { var c = new T.Color(hex); return [c.r, c.g, c.b]; })()); }
  function mix3(a, b, k, out) { out[0] = lerp(a[0], b[0], k); out[1] = lerp(a[1], b[1], k); out[2] = lerp(a[2], b[2], k); return out; }

  function buildTerrain() {
    var xs = gridAxis(-5400, W + 5400, -760, W + 760, 58, 1.22), zs = gridAxis(-6400, 5400, -1400, 1740, 58, 1.22);
    zs = refine(zs, MID - 116, MID + 116, 14.5);                       // the channel's banks
    xs = refine(refine(xs, DV.x2, DV.x3 + 29, 29), W - DV.x3 - 29, W - DV.x2, 29);
    var nx = xs.length, nz = zs.length, hs = new Float32Array(nx * nz), i, j;
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) hs[j * nx + i] = groundH(xs[i], zs[j]);
    var pos = [], col = [], tmp = [0, 0, 0];
    var TURF_A = rgbHex(0x56764a), TURF_B = rgbHex(0x6d8c50), TURF_HI = rgbHex(0x8a9156), SAND = rgbHex(0xd3c49a), SAND_WET = rgbHex(0x8d8369),
      ROCK_A = rgbHex(0x8d8178), ROCK_B = rgbHex(0x74695f), ROCK_HI = rgbHex(0x8e88a2), SNOW = rgbHex(0xe0dcec);
    function shade(x, y, z, ny, k) {
      var c;
      if (ny < 0.78 && y > WATER_Y + 8) {
        c = (Math.floor((y + 800) / 24) % 2) ? ROCK_A : ROCK_B;
        if (y > 380) c = mix3(c, ROCK_HI, sstep(380, 700, y), tmp);
      } else if (y > 640) c = SNOW;
      else {
        c = mix3(TURF_A, TURF_B, fbm(x * 0.006, z * 0.006, 2, 77), tmp);
        if (y > 60) c = mix3(c, TURF_HI, sstep(60, 420, y) * 0.8, tmp);
        if (y < WATER_Y + 30) c = mix3(SAND, c, sstep(WATER_Y + 17, WATER_Y + 30, y), tmp);
        if (y < WATER_Y + 13) c = mix3(SAND_WET, c, sstep(WATER_Y + 2, WATER_Y + 13, y), tmp);
      }
      col.push(c[0] * k, c[1] * k, c[2] * k);
    }
    function tri(ax, ay, az, bx, by, bz, cx, cy, cz) {
      if (ay < WATER_Y - 46 && by < WATER_Y - 46 && cy < WATER_Y - 46) return;      // never seen: deep under the water
      var ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nxn = uy * vz - uz * vy, nyn = uz * vx - ux * vz, nzn = ux * vy - uy * vx;
      var ny = Math.abs(nyn) / (Math.sqrt(nxn * nxn + nyn * nyn + nzn * nzn) || 1);
      var my = (ay + by + cy) / 3;
      var k = 1 + (hash2(Math.round(ax + bx), Math.round(az + cz), 3) - 0.5) * (my > 6 ? 0.1 : 0.03);
      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      shade(ax, ay, az, ny, k); shade(bx, by, bz, ny, k); shade(cx, cy, cz, ny, k);
    }
    for (j = 0; j < nz - 1; j++) {
      for (i = 0; i < nx - 1; i++) {
        var x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
        var h00 = hs[j * nx + i] - 1, h10 = hs[j * nx + i + 1] - 1, h01 = hs[(j + 1) * nx + i] - 1, h11 = hs[(j + 1) * nx + i + 1] - 1;
        if ((i + j) % 2) { tri(x0, h00, z0, x0, h01, z1, x1, h10, z0); tri(x1, h10, z0, x0, h01, z1, x1, h11, z1); }
        else { tri(x0, h00, z0, x0, h01, z1, x1, h11, z1); tri(x0, h00, z0, x1, h11, z1, x1, h10, z0); }
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();

    // water: one sheet at sea level that knows how deep it is, for shallows and foam
    var wxs = gridAxis(-9000, W + 9000, -500, W + 500, 64, 1.3), wzs = gridAxis(-9000, 9000, -1500, 1800, 64, 1.3);
    wzs = refine(wzs, MID - 100, MID + 100, 12.5);
    wxs = refine(refine(wxs, DV.x2, DV.x3 + 30, 30), W - DV.x3 - 30, W - DV.x2, 30);
    var wn = wxs.length, wm = wzs.length, wp = new Float32Array(wn * wm * 3), wd = new Float32Array(wn * wm), idx = [];
    for (j = 0; j < wm; j++) for (i = 0; i < wn; i++) {
      var o = j * wn + i;
      wp[o * 3] = wxs[i]; wp[o * 3 + 1] = WATER_Y; wp[o * 3 + 2] = wzs[j];
      wd[o] = WATER_Y - groundH(wxs[i], wzs[j]);
    }
    for (j = 0; j < wm - 1; j++) for (i = 0; i < wn - 1; i++) {
      var a = j * wn + i, b = a + 1, c2 = a + wn, d = c2 + 1;
      if (wd[a] < -30 && wd[b] < -30 && wd[c2] < -30 && wd[d] < -30) continue;       // dry land
      idx.push(a, c2, b, b, c2, d);
    }
    var wgeo = new T.BufferGeometry();
    wgeo.setAttribute('position', new T.BufferAttribute(wp, 3));
    wgeo.setAttribute('depth', new T.BufferAttribute(wd, 1));
    wgeo.setIndex(idx);
    return { land: geo, water: wgeo };
  }

  // ================================================================ textures
  function cv(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function hexPath(c, x, y, r, rot) {
    c.beginPath();
    for (var i = 0; i < 6; i++) c.lineTo(x + Math.cos(i / 6 * TAU + rot) * r, y + Math.sin(i / 6 * TAU + rot) * r);
    c.closePath();
  }
  function blot(ctx, x, y, r, rgb, al) {
    var rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(' + rgb + ',' + al + ')'); rg.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /* The painted ground: turf verges, a packed-earth lane, and a paved, fortified
     plaza at each end. Returns albedo (with a feathered alpha edge so it melts into
     the terrain), an emissive layer for everything lit, and a roughness map. */
  function fieldTextures(maxSize) {
    var fw = FIELD.x1 - FIELD.x0, fh = FIELD.z1 - FIELD.z0;
    var tw = Math.min(4096, maxSize), s = tw / fw, th = Math.round(fh * s);
    var a = cv(tw, th), e = cv(tw, th), ro = cv(1024, Math.round(1024 * fh / fw));
    var c = a.getContext('2d'), g = e.getContext('2d'), q = ro.getContext('2d');
    var rs = 1024 / fw;
    var rnd = mulberry(77), i, j, k, side, x, z;
    function X(v) { return (v - FIELD.x0) * s; }
    function Y(v) { return (v - FIELD.z0) * s; }
    function wx(sd, v) { return sd === 0 ? v : W - v; }
    var ME = '76,194,255', FOE = '255,116,72';
    function rgbOf(sd) { return sd === 0 ? ME : FOE; }
    var G = D.GRID;

    // ---- turf
    c.fillStyle = '#5d7c4b'; c.fillRect(0, 0, tw, th);
    for (i = 0; i < 560; i++) blot(c, rnd() * tw, rnd() * th, (30 + rnd() * 120) * s, rnd() < 0.5 ? '120,152,84' : (rnd() < 0.6 ? '58,92,62' : '148,150,88'), 0.06 + rnd() * 0.12);
    c.lineWidth = Math.max(1, 0.8 * s);
    for (i = 0; i < 15000; i++) {
      var bx = rnd() * tw, by = rnd() < 0.5 ? rnd() * Y(104) : Y(896) + rnd() * (th - Y(896));
      c.strokeStyle = rnd() < 0.5 ? 'rgba(160,196,108,0.34)' : 'rgba(40,72,50,0.36)';
      c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + (rnd() - 0.5) * 3 * s, by - (2 + rnd() * 4) * s); c.stroke();
    }
    for (i = 0; i < 520; i++) {            // wildflowers
      var fx = rnd() * tw, fy = rnd() < 0.5 ? rnd() * Y(70) : Y(930) + rnd() * (th - Y(930));
      c.fillStyle = ['rgba(236,232,214,0.8)', 'rgba(232,196,96,0.8)', 'rgba(186,140,226,0.8)'][Math.floor(rnd() * 3)];
      c.beginPath(); c.arc(fx, fy, (0.7 + rnd() * 0.8) * s, 0, TAU); c.fill();
    }

    // ---- fortress yards: gravel inside the walls
    function fortPath(ctx, sd, inset, sx, sy, fx2, fy2) {
      var x0 = FORT.x0 + inset, x1 = FORT.x1 - inset, z0 = FORT.z0 + inset, z1 = FORT.z1 - inset;
      ctx.beginPath();
      [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(function (p, n) {
        var px = fx2(wx(sd, p[0])), py = fy2(p[1]);
        if (n) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
    }
    for (side = 0; side < 2; side++) {
      fortPath(c, side, 0, s, s, X, Y);
      c.fillStyle = '#7b7365'; c.fill();
      c.save(); c.clip();
      var fx0 = Math.min(X(wx(side, FORT.x0)), X(wx(side, FORT.x1))), fwid = Math.abs(X(FORT.x1) - X(FORT.x0));
      for (i = 0; i < 260; i++) blot(c, fx0 + rnd() * fwid, rnd() * th, (16 + rnd() * 60) * s, rnd() < 0.5 ? '60,54,48' : '150,140,122', 0.08 + rnd() * 0.12);
      for (i = 0; i < 5200; i++) {
        c.fillStyle = rnd() < 0.5 ? 'rgba(48,44,40,0.45)' : 'rgba(176,166,146,0.45)';
        c.fillRect(fx0 + rnd() * fwid, rnd() * th, (0.8 + rnd() * 1.4) * s, (0.8 + rnd() * 1.4) * s);
      }
      c.restore();
      fortPath(q, side, 0, rs, rs, function (v) { return (v - FIELD.x0) * rs; }, function (v) { return (v - FIELD.z0) * rs; });
    }

    // ---- the lane: packed earth with a ragged edge
    function lanePath(ctx, sx, sy) {
      ctx.beginPath();
      for (x = -150; x <= W + 150; x += 26) {
        z = 86 + (fbm(x * 0.012, 1.5, 3, 61) - 0.5) * 30;
        if (x === -150) ctx.moveTo((x - FIELD.x0) * sx, (z - FIELD.z0) * sy); else ctx.lineTo((x - FIELD.x0) * sx, (z - FIELD.z0) * sy);
      }
      for (x = W + 150; x >= -150; x -= 26) ctx.lineTo((x - FIELD.x0) * sx, (914 + (fbm(x * 0.012, 8.5, 3, 62) - 0.5) * 30 - FIELD.z0) * sy);
      ctx.closePath();
    }
    q.fillStyle = '#f2f2f2'; q.fillRect(0, 0, ro.width, ro.height);
    lanePath(c, s, s);
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(140,119,92,0.3)'; c.lineWidth = 30 * s; c.stroke();
    c.strokeStyle = 'rgba(140,119,92,0.5)'; c.lineWidth = 13 * s; c.stroke();
    c.fillStyle = '#8c775c'; c.fill();
    lanePath(q, rs, rs); q.fillStyle = '#e2e2e2'; q.fill();
    c.save(); lanePath(c, s, s); c.clip();
    for (i = 0; i < 620; i++) blot(c, rnd() * tw, Y(70) + rnd() * (Y(930) - Y(70)), (20 + rnd() * 90) * s, rnd() < 0.5 ? '108,90,68' : (rnd() < 0.5 ? '166,144,112' : '122,108,90'), 0.08 + rnd() * 0.14);
    for (k = 0; k < 16; k++) {             // wheel and track ruts
      var z0 = (k % 2 ? 640 : 130) + rnd() * 230, ph = rnd() * 9, off = 9 + rnd() * 8;
      for (j = 0; j < 2; j++) {
        c.strokeStyle = 'rgba(62,50,40,' + (0.1 + rnd() * 0.1) + ')'; c.lineWidth = (2 + rnd() * 2) * s;
        c.beginPath();
        for (x = 840; x <= W - 840; x += 30) {
          z = z0 + j * off + Math.sin(x * 0.004 + ph) * 18 + (fbm(x * 0.006, k * 3.1, 2, 90) - 0.5) * 34;
          if (x === 840) c.moveTo(X(x), Y(z)); else c.lineTo(X(x), Y(z));
        }
        c.stroke();
      }
    }
    for (i = 0; i < 30; i++) blot(c, X(900 + rnd() * (W - 1800)), Y(120 + rnd() * 760), (16 + rnd() * 34) * s, '30,26,26', 0.2 + rnd() * 0.22);   // old scorch
    for (i = 0; i < 12; i++) {             // shell craters
      var crx = X(930 + rnd() * (W - 1860)), cry = Y(130 + rnd() * 740), crr = (9 + rnd() * 14) * s;
      blot(c, crx, cry, crr * 1.5, '36,30,28', 0.55);
      c.strokeStyle = 'rgba(186,166,134,0.22)'; c.lineWidth = 2.6 * s;
      c.beginPath(); c.arc(crx, cry, crr * 1.05, 0, TAU); c.stroke();
    }
    for (i = 0; i < 4200; i++) {           // pebbles
      c.fillStyle = rnd() < 0.5 ? 'rgba(58,50,44,0.5)' : 'rgba(196,182,154,0.5)';
      c.beginPath(); c.arc(rnd() * tw, Y(70) + rnd() * (Y(930) - Y(70)), (0.6 + rnd() * 1.3) * s, 0, TAU); c.fill();
    }
    c.strokeStyle = 'rgba(52,42,36,0.16)'; c.lineWidth = Math.max(1, 0.9 * s);
    for (i = 0; i < 90; i++) {             // cracks
      var kx = X(880 + rnd() * (W - 1760)), ky = Y(100 + rnd() * 800);
      c.beginPath(); c.moveTo(kx, ky);
      for (j = 0; j < 4; j++) { kx += (rnd() - 0.5) * 26 * s; ky += (rnd() - 0.5) * 26 * s; c.lineTo(kx, ky); }
      c.stroke();
    }
    // halfway line, chalked into the dirt
    c.strokeStyle = 'rgba(236,230,214,0.34)'; c.lineWidth = 3.4 * s; c.setLineDash([24 * s, 18 * s]);
    c.beginPath(); c.moveTo(X(W / 2), Y(96)); c.lineTo(X(W / 2), Y(MID - DV.half)); c.moveTo(X(W / 2), Y(MID + DV.half)); c.lineTo(X(W / 2), Y(904)); c.stroke(); c.setLineDash([]);
    D.LANES.forEach(function (ln) {            // a marker at the middle of each lane
      c.strokeStyle = 'rgba(236,230,214,0.34)'; c.lineWidth = 3 * s; hexPath(c, X(W / 2), Y(ln.y), 58 * s, 0); c.stroke();
      c.fillStyle = 'rgba(96,82,64,0.9)'; hexPath(c, X(W / 2), Y(ln.y), 40 * s, 0); c.fill();
      c.strokeStyle = 'rgba(236,230,214,0.3)'; hexPath(c, X(W / 2), Y(ln.y), 40 * s, 0); c.stroke();
    });
    c.restore();

    // ---- the bank between the lanes: a strip of turf either side of the channel
    // (half-width follows the divider; `inset` pulls the edge in toward the water)
    function bankPath(ctx, inset, sx, sy, ragged) {
      var x0 = DV.x2 - 8, n = Math.ceil((W - 2 * x0) / 11), top = [], bot = [], xx, hw, bi;
      for (bi = 0; bi <= n; bi++) {
        xx = x0 + (W - 2 * x0) * bi / n;
        hw = D.dividerHalf(xx) - inset;
        if (hw <= 0.5) continue;
        top.push([xx, MID - hw - (ragged ? (fbm(xx * 0.02, 3.5, 2, 63) - 0.5) * 9 : 0)]);
        bot.push([xx, MID + hw + (ragged ? (fbm(xx * 0.02, 9.5, 2, 64) - 0.5) * 9 : 0)]);
      }
      ctx.beginPath();
      top.concat(bot.reverse()).forEach(function (p, m) {
        if (m) ctx.lineTo((p[0] - FIELD.x0) * sx, (p[1] - FIELD.z0) * sy); else ctx.moveTo((p[0] - FIELD.x0) * sx, (p[1] - FIELD.z0) * sy);
      });
      ctx.closePath();
    }
    bankPath(c, 5, s, s, true);
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(86,112,70,0.3)'; c.lineWidth = 14 * s; c.stroke();
    c.strokeStyle = 'rgba(86,112,70,0.55)'; c.lineWidth = 6 * s; c.stroke();
    c.fillStyle = '#5d7c4b'; c.fill();
    bankPath(q, 5, rs, rs, true); q.fillStyle = '#f2f2f2'; q.fill();
    c.save(); bankPath(c, 5, s, s, true); c.clip();
    var bankN = (W - 2 * DV.x2) / 800;
    for (i = 0; i < 110 * bankN; i++) blot(c, X(DV.x2 + rnd() * (W - 2 * DV.x2)), Y(MID - DV.half + rnd() * DV.half * 2), (14 + rnd() * 44) * s, rnd() < 0.5 ? '120,152,84' : (rnd() < 0.6 ? '58,92,62' : '148,150,88'), 0.08 + rnd() * 0.14);
    c.lineWidth = Math.max(1, 0.8 * s);
    for (i = 0; i < 1500 * bankN; i++) {
      var gbx = X(DV.x2 + rnd() * (W - 2 * DV.x2)), gby = Y(MID - DV.half + rnd() * DV.half * 2);
      c.strokeStyle = rnd() < 0.5 ? 'rgba(160,196,108,0.34)' : 'rgba(40,72,50,0.36)';
      c.beginPath(); c.moveTo(gbx, gby); c.lineTo(gbx + (rnd() - 0.5) * 3 * s, gby - (2 + rnd() * 4) * s); c.stroke();
    }
    c.restore();

    // ---- emissive: everything that is lit
    g.fillStyle = '#000'; g.fillRect(0, 0, tw, th); g.lineCap = 'round';

    // ---- plazas
    function plazaPath(ctx, sd, inset, fx2, fy2) {
      var x0 = 34 + inset, x1 = 868 - inset, z0 = 100 + inset, z1 = 900 - inset, ch = 60;
      ctx.beginPath();
      [[x0 + ch, z0], [x1, z0], [x1, z1], [x0 + ch, z1], [x0, z1 - ch], [x0, z0 + ch]].forEach(function (p, n) {
        var px = fx2(wx(sd, p[0])), py = fy2(p[1]);
        if (n) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
    }
    for (side = 0; side < 2; side++) {
      var rgb = rgbOf(side), dir = side === 0 ? 1 : -1;
      plazaPath(c, side, -5, X, Y); c.fillStyle = '#a3a39f'; c.fill();              // kerb
      plazaPath(c, side, 0, X, Y); c.fillStyle = '#4a505d'; c.fill();
      plazaPath(q, side, 0, function (v) { return (v - FIELD.x0) * rs; }, function (v) { return (v - FIELD.z0) * rs; }); q.fillStyle = '#8a8a8a'; q.fill();
      c.save(); plazaPath(c, side, 0, X, Y); c.clip();
      var tile = 38;
      for (z = 100; z < 900; z += tile) for (x = 30; x < 872; x += tile) {
        var v = Math.floor((rnd() - 0.5) * 16), bigTile = rnd() < 0.08;
        c.fillStyle = 'rgb(' + (74 + v) + ',' + (80 + v) + ',' + (93 + v) + ')';
        var tx0 = X(wx(side, x + (side ? tile : 0))), ty0 = Y(z);
        c.fillRect(tx0 + 1, ty0 + 1, tile * s - 2, tile * s - 2);
        if (bigTile) { c.fillStyle = 'rgba(30,34,44,0.32)'; for (k = 0; k < 4; k++) c.fillRect(tx0 + tile * s * 0.2, ty0 + tile * s * (0.24 + k * 0.15), tile * s * 0.6, tile * s * 0.06); }
        else if (rnd() < 0.1) { c.fillStyle = 'rgba(190,198,214,0.2)'; [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]].forEach(function (p) { c.beginPath(); c.arc(tx0 + tile * s * p[0], ty0 + tile * s * p[1], 1.5, 0, TAU); c.fill(); }); }
      }
      c.fillStyle = 'rgba(38,42,52,0.75)';
      for (z = 100; z <= 900; z += tile) c.fillRect(X(wx(side, side ? 872 : 30)), Y(z) - 0.8, 842 * s, 1.6);
      for (x = 30; x <= 872; x += tile) c.fillRect(X(wx(side, x)) - 0.8, Y(100), 1.6, 800 * s);
      // wear, stains, team wash toward the Nexus
      var px0 = X(wx(side, side ? 872 : 30));
      for (i = 0; i < 240; i++) blot(c, px0 + rnd() * 842 * s, Y(100) + rnd() * 800 * s, (14 + rnd() * 70) * s, rnd() < 0.6 ? '28,30,38' : '150,156,170', 0.07 + rnd() * 0.12);
      var wash = c.createLinearGradient(X(wx(side, 30)), 0, X(wx(side, 760)), 0);
      wash.addColorStop(0, 'rgba(' + rgb + ',0.22)'); wash.addColorStop(1, 'rgba(' + rgb + ',0)');
      c.fillStyle = wash; c.fillRect(px0, Y(100), 842 * s, 800 * s);
      // build slabs: one block of plots in line with each lane
      var gx0 = G.x0 - 12, gx1 = G.x0 + G.cols * G.cell + 12;
      for (j = 0; j < 2; j++) {
        var gz0 = D.rowTop(j * G.rows / 2) - 12, gz1 = D.rowTop((j + 1) * G.rows / 2 - 1) + G.cell + 12;
        c.fillStyle = '#3b404c'; c.fillRect(X(wx(side, side ? gx1 : gx0)), Y(gz0), (gx1 - gx0) * s, (gz1 - gz0) * s);
        c.strokeStyle = 'rgba(160,170,190,0.5)'; c.lineWidth = 2 * s; c.strokeRect(X(wx(side, side ? gx1 : gx0)), Y(gz0), (gx1 - gx0) * s, (gz1 - gz0) * s);
        q.fillStyle = '#6a6a6a'; q.fillRect((wx(side, side ? gx1 : gx0) - FIELD.x0) * rs, (gz0 - FIELD.z0) * rs, (gx1 - gx0) * rs, (gz1 - gz0) * rs);
        g.strokeStyle = 'rgba(' + rgb + ',0.5)'; g.lineWidth = 1.6 * s; g.strokeRect(X(wx(side, side ? gx1 : gx0)), Y(gz0), (gx1 - gx0) * s, (gz1 - gz0) * s);
      }
      // nexus pad
      var nx = wx(side, D.NEXUS.x);
      c.fillStyle = '#30343f'; hexPath(c, X(nx), Y(D.NEXUS.y), 124 * s, 0); c.fill();
      c.strokeStyle = 'rgba(170,178,196,0.55)'; c.lineWidth = 3 * s; c.stroke();
      c.fillStyle = '#272a34'; hexPath(c, X(nx), Y(D.NEXUS.y), 104 * s, 0); c.fill();
      q.fillStyle = '#5c5c5c'; hexPath(q, (nx - FIELD.x0) * rs, (D.NEXUS.y - FIELD.z0) * rs, 124 * rs, 0); q.fill();
      g.strokeStyle = 'rgba(' + rgb + ',0.95)'; g.lineWidth = 3.6 * s; hexPath(g, X(nx), Y(D.NEXUS.y), 112 * s, 0); g.stroke();
      g.strokeStyle = 'rgba(' + rgb + ',0.4)'; g.lineWidth = 1.6 * s; hexPath(g, X(nx), Y(D.NEXUS.y), 132 * s, 0); g.stroke();
      // conduits from the nexus to the build rows
      g.strokeStyle = 'rgba(' + rgb + ',0.42)'; g.lineWidth = 2.2 * s; c.strokeStyle = 'rgba(30,34,44,0.8)'; c.lineWidth = 6 * s;
      for (j = 0; j < G.rows; j += 2) {
        var cy2 = D.rowTop(j) + G.cell / 2;
        [c, g].forEach(function (ctx) {
          ctx.beginPath(); ctx.moveTo(X(wx(side, D.NEXUS.x + 104)), Y(D.NEXUS.y + (cy2 - D.NEXUS.y) * 0.25));
          ctx.lineTo(X(wx(side, gx0 - 36)), Y(cy2)); ctx.lineTo(X(wx(side, gx0)), Y(cy2)); ctx.stroke();
        });
      }
      // turret pads
      for (j = 0; j < 2; j++) {
        var tpx = wx(side, D.TURRET.pads[j].x), tpy = D.TURRET.pads[j].y;
        c.fillStyle = '#2b2f3a'; c.beginPath(); c.arc(X(tpx), Y(tpy), 46 * s, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(170,178,196,0.5)'; c.lineWidth = 2.4 * s; c.stroke();
        q.fillStyle = '#5c5c5c'; q.beginPath(); q.arc((tpx - FIELD.x0) * rs, (tpy - FIELD.z0) * rs, 46 * rs, 0, TAU); q.fill();
        g.strokeStyle = 'rgba(' + rgb + ',0.75)'; g.lineWidth = 2.4 * s; g.setLineDash([10 * s, 7 * s]);
        g.beginPath(); g.arc(X(tpx), Y(tpy), 40 * s, 0, TAU); g.stroke(); g.setLineDash([]);
        g.lineWidth = 1.2 * s; g.strokeStyle = 'rgba(' + rgb + ',0.35)';
        g.beginPath(); g.arc(X(tpx), Y(tpy), 53 * s, 0, TAU); g.stroke();
      }
      // footing of the spine wall that parts the two gates
      var sfx = Math.min(X(wx(side, DV.x0 + 14)), X(wx(side, 868))), sfw = (868 - DV.x0 - 14) * s;
      c.fillStyle = '#a3a39f'; c.fillRect(sfx - 2 * s, Y(MID - 15), sfw + 4 * s, 30 * s);
      c.fillStyle = '#23252c'; c.fillRect(sfx, Y(MID - 12), sfw, 24 * s);
      g.fillStyle = 'rgba(' + rgb + ',0.5)'; g.fillRect(sfx, Y(MID - 16) - 0.9 * s, sfw, 1.8 * s); g.fillRect(sfx, Y(MID + 16) - 0.9 * s, sfw, 1.8 * s);
      // painted advance chevrons at each lane's gate
      c.lineJoin = 'miter'; g.lineJoin = 'miter';
      [D.LANES[0].y - 110, D.LANES[0].y + 110, D.LANES[1].y - 110, D.LANES[1].y + 110].forEach(function (cz) {
        for (k = 0; k < 2; k++) {
          var cx0 = wx(side, 742 + k * 44);
          [[c, 'rgba(' + rgb + ',0.62)', 7], [g, 'rgba(' + rgb + ',0.3)', 4]].forEach(function (L) {
            L[0].strokeStyle = L[1]; L[0].lineWidth = L[2] * s;
            L[0].beginPath(); L[0].moveTo(X(cx0 - dir * 13), Y(cz - 24)); L[0].lineTo(X(cx0 + dir * 11), Y(cz)); L[0].lineTo(X(cx0 - dir * 13), Y(cz + 24)); L[0].stroke();
          });
        }
      });
      // hazard band across the gate
      c.save();
      c.beginPath(); c.rect(X(wx(side, side ? 868 : 852)), Y(100), 16 * s, 800 * s); c.clip();
      c.fillStyle = '#23252c'; c.fillRect(X(wx(side, side ? 868 : 852)), Y(100), 16 * s, 800 * s);
      c.strokeStyle = 'rgba(226,180,74,0.82)'; c.lineWidth = 8 * s;
      for (z = 80; z < 920; z += 24) { c.beginPath(); c.moveTo(X(wx(side, 848)), Y(z + 18)); c.lineTo(X(wx(side, 872)), Y(z - 6)); c.stroke(); }
      c.restore();
      c.restore();
      // team band painted round the plaza edge, and its light
      plazaPath(c, side, 9, X, Y); c.strokeStyle = 'rgba(' + rgb + ',0.5)'; c.lineWidth = 4 * s; c.stroke();
      plazaPath(g, side, 9, X, Y); g.strokeStyle = 'rgba(' + rgb + ',0.6)'; g.lineWidth = 1.8 * s; g.stroke();
      // base boundary
      g.strokeStyle = 'rgba(' + rgb + ',0.6)'; g.lineWidth = 2.6 * s; g.setLineDash([40 * s, 14 * s]);
      g.beginPath(); g.moveTo(X(wx(side, 884)), Y(84)); g.lineTo(X(wx(side, 884)), Y(916)); g.stroke(); g.setLineDash([]);
      // the forward turret's bastion: the spine wall runs on past the gate to a hexagonal pad
      var ftx = wx(side, FT.x), ffx = Math.min(X(wx(side, 868)), X(ftx)), ffw = (FT.x - 868) * s, fq = function (v) { return (v - FIELD.x0) * rs; };
      c.fillStyle = '#a3a39f'; c.fillRect(ffx - 2 * s, Y(MID - 15), ffw + 4 * s, 30 * s);
      c.fillStyle = '#23252c'; c.fillRect(ffx, Y(MID - 12), ffw, 24 * s);
      g.fillStyle = 'rgba(' + rgb + ',0.5)'; g.fillRect(ffx, Y(MID - 16) - 0.9 * s, ffw, 1.8 * s); g.fillRect(ffx, Y(MID + 16) - 0.9 * s, ffw, 1.8 * s);
      c.fillStyle = '#a3a39f'; hexPath(c, X(ftx), Y(FT.y), 64 * s, Math.PI / 6); c.fill();
      c.fillStyle = '#3b404c'; hexPath(c, X(ftx), Y(FT.y), 59 * s, Math.PI / 6); c.fill();
      c.fillStyle = '#272a34'; hexPath(c, X(ftx), Y(FT.y), 48 * s, Math.PI / 6); c.fill();
      c.strokeStyle = 'rgba(170,178,196,0.5)'; c.lineWidth = 2.4 * s; c.stroke();
      q.fillStyle = '#5c5c5c'; hexPath(q, fq(ftx), (FT.y - FIELD.z0) * rs, 64 * rs, Math.PI / 6); q.fill();
      g.fillStyle = '#000'; hexPath(g, X(ftx), Y(FT.y), 62 * s, Math.PI / 6); g.fill();
      g.strokeStyle = 'rgba(' + rgb + ',0.85)'; g.lineWidth = 2.8 * s; hexPath(g, X(ftx), Y(FT.y), 53.5 * s, Math.PI / 6); g.stroke();
      g.strokeStyle = 'rgba(' + rgb + ',0.38)'; g.lineWidth = 1.4 * s; hexPath(g, X(ftx), Y(FT.y), 70 * s, Math.PI / 6); g.stroke();
    }

    // lane edge lights: azure through white into ember
    function edgeLight(lx, zz) {
      var t = lx / W, col;
      if (t < 0.42) col = ME; else if (t > 0.58) col = FOE; else col = '236,238,255';
      blot(g, X(lx), Y(zz), 9 * s, col, 0.3);
      g.fillStyle = 'rgba(' + col + ',0.95)'; g.beginPath(); g.arc(X(lx), Y(zz), 2 * s, 0, TAU); g.fill();
      c.fillStyle = 'rgba(40,42,50,0.85)'; c.beginPath(); c.arc(X(lx), Y(zz), 3.2 * s, 0, TAU); c.fill();
    }
    for (x = -100; x <= W + 100; x += 26) { edgeLight(x, 70); edgeLight(x, 930); }
    var bankLights = Math.floor((W / 2 - DV.x2 - 23) / 26) * 26;
    for (x = W / 2 - bankLights; x <= W / 2 + bankLights + 1; x += 26) {      // and down both banks of the channel
      var lh = D.dividerHalf(x) - 15;
      if (lh >= 16) { edgeLight(x, MID - lh); edgeLight(x, MID + lh); }
    }
    g.strokeStyle = 'rgba(236,238,255,0.4)'; g.lineWidth = 2.4 * s; g.setLineDash([24 * s, 18 * s]);
    g.beginPath(); g.moveTo(X(W / 2), Y(96)); g.lineTo(X(W / 2), Y(MID - DV.half)); g.moveTo(X(W / 2), Y(MID + DV.half)); g.lineTo(X(W / 2), Y(904)); g.stroke(); g.setLineDash([]);
    g.strokeStyle = 'rgba(236,238,255,0.34)'; g.lineWidth = 2.2 * s;
    D.LANES.forEach(function (ln) { hexPath(g, X(W / 2), Y(ln.y), 58 * s, 0); g.stroke(); hexPath(g, X(W / 2), Y(ln.y), 40 * s, 0); g.stroke(); });

    // ---- feather the outer edge so the painted ground melts into the terrain
    c.globalCompositeOperation = 'destination-out';
    var fe = 58 * s, lg;
    lg = c.createLinearGradient(0, 0, 0, fe); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = lg; c.fillRect(0, 0, tw, fe);
    lg = c.createLinearGradient(0, th, 0, th - fe); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = lg; c.fillRect(0, th - fe, tw, fe);
    lg = c.createLinearGradient(0, 0, fe, 0); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = lg; c.fillRect(0, 0, fe, th);
    lg = c.createLinearGradient(tw, 0, tw - fe, 0); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = lg; c.fillRect(tw - fe, 0, fe, th);
    for (i = 0; i < 900; i++) {
      var along = rnd(), dd = rnd() * fe * 1.25, br = (10 + rnd() * 34) * s, ed = Math.floor(rnd() * 4);
      if (ed === 0) blot(c, along * tw, dd, br, '0,0,0', 0.55); else if (ed === 1) blot(c, along * tw, th - dd, br, '0,0,0', 0.55);
      else if (ed === 2) blot(c, dd, along * th, br, '0,0,0', 0.55); else blot(c, tw - dd, along * th, br, '0,0,0', 0.55);
    }
    // ...and cut the channel out of it, so the water and its banks show through
    [[5, 0.4], [2.5, 0.6], [0, 1]].forEach(function (p) {
      bankPath(c, BANK - p[0], s, s, false); c.fillStyle = 'rgba(0,0,0,' + p[1] + ')'; c.fill();
    });
    c.globalCompositeOperation = 'source-over';

    var map = new T.CanvasTexture(a), emi = new T.CanvasTexture(e), rough = new T.CanvasTexture(ro);
    map.colorSpace = emi.colorSpace = T.SRGBColorSpace;
    map.anisotropy = emi.anisotropy = 8; rough.anisotropy = 4;
    return { map: map, emissive: emi, rough: rough };
  }

  // tiling grain that keeps the ground crisp when you zoom in, and soft cloud shadows
  function noiseTexture(size, periods, white) {
    var c = cv(size, size), x = c.getContext('2d'), img = x.createImageData(size, size), d = img.data, rnd = mulberry(size + periods[0]);
    for (var j = 0; j < size; j++) for (var i = 0; i < size; i++) {
      var v = 0, a = 0.5, n = 0;
      for (var p = 0; p < periods.length; p++) { v += vnoise(i / size * periods[p], j / size * periods[p], 40 + p, periods[p]) * a; n += a; a *= 0.55; }
      v = v / n * (1 - white) + rnd() * white;
      var o = (j * size + i) * 4, b = Math.max(0, Math.min(255, Math.round(v * 255)));
      d[o] = d[o + 1] = d[o + 2] = b; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function radialTexture() {
    var c = cv(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.45, 'rgba(255,255,255,0.55)'); g.addColorStop(0.8, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  }

  /* The look of the world through a match. Colours are linear RGB.
     el: sun elevation in degrees, si/hi/fi: sun, sky and fill intensity, ni: how much night. */
  var TOD = [
    { t: 0,    el: 56, sun: [1.00, 0.95, 0.86], si: 3.30, hs: [0.56, 0.72, 1.00], hg: [0.42, 0.38, 0.30], hi: 1.10, fi: 0.50, fog: [0.60, 0.74, 0.88], top: [0.10, 0.30, 0.66], hor: [0.62, 0.80, 0.94], ni: 0.00, ex: 0.98, deep: [0.015, 0.13, 0.22], shal: [0.07, 0.40, 0.42] },
    { t: 4.5,  el: 36, sun: [1.00, 0.83, 0.58], si: 3.35, hs: [0.62, 0.68, 0.95], hg: [0.46, 0.36, 0.28], hi: 1.00, fi: 0.55, fog: [0.82, 0.72, 0.64], top: [0.12, 0.25, 0.58], hor: [0.96, 0.74, 0.50], ni: 0.06, ex: 1.00, deep: [0.03, 0.12, 0.20], shal: [0.17, 0.36, 0.38] },
    { t: 8.5,  el: 17, sun: [1.00, 0.54, 0.25], si: 4.80, hs: [0.72, 0.50, 0.72], hg: [0.50, 0.29, 0.24], hi: 0.95, fi: 0.50, fog: [0.72, 0.42, 0.40], top: [0.10, 0.11, 0.40], hor: [1.00, 0.46, 0.22], ni: 0.45, ex: 1.04, deep: [0.05, 0.07, 0.16], shal: [0.30, 0.21, 0.26] },
    { t: 10.5, el: 9,  sun: [0.80, 0.40, 0.48], si: 0.80, hs: [0.32, 0.31, 0.72], hg: [0.20, 0.14, 0.24], hi: 0.85, fi: 0.40, fog: [0.22, 0.16, 0.34], top: [0.03, 0.04, 0.18], hor: [0.50, 0.22, 0.34], ni: 0.85, ex: 1.10, deep: [0.02, 0.03, 0.10], shal: [0.10, 0.10, 0.22] },
    { t: 12,   el: 46, sun: [0.50, 0.64, 1.00], si: 1.55, hs: [0.20, 0.28, 0.62], hg: [0.10, 0.10, 0.20], hi: 0.90, fi: 0.30, fog: [0.05, 0.07, 0.16], top: [0.010, 0.016, 0.06], hor: [0.06, 0.09, 0.22], ni: 1.00, ex: 1.15, deep: [0.01, 0.02, 0.07], shal: [0.04, 0.09, 0.18] }
  ];
  // overtime: the moon turns red
  var BLOOD = { sun: [1.00, 0.50, 0.44], hs: [0.50, 0.24, 0.36], hg: [0.20, 0.08, 0.10], fog: [0.17, 0.045, 0.06], top: [0.05, 0.008, 0.02], hor: [0.46, 0.10, 0.08], deep: [0.05, 0.012, 0.03], shal: [0.20, 0.06, 0.08] };
  var VKEYS = ['sun', 'hs', 'hg', 'fog', 'top', 'hor', 'deep', 'shal'], SKEYS = ['el', 'si', 'hi', 'fi', 'ni', 'ex'];
  var look = { el: 0, si: 0, hi: 0, fi: 0, ni: 0, ex: 1, sun: [0, 0, 0], hs: [0, 0, 0], hg: [0, 0, 0], fog: [0, 0, 0], top: [0, 0, 0], hor: [0, 0, 0], deep: [0, 0, 0], shal: [0, 0, 0], blood: 0 };
  function lookAt(min, blood) {
    var a = TOD[TOD.length - 1], b = a, k = 0, i;
    for (i = 0; i < TOD.length - 1; i++) if (min < TOD[i + 1].t) { a = TOD[i]; b = TOD[i + 1]; k = Math.max(0, (min - a.t) / (b.t - a.t)); break; }
    k = k * k * (3 - 2 * k);
    for (i = 0; i < SKEYS.length; i++) look[SKEYS[i]] = lerp(a[SKEYS[i]], b[SKEYS[i]], k);
    for (i = 0; i < VKEYS.length; i++) {
      mix3(a[VKEYS[i]], b[VKEYS[i]], k, look[VKEYS[i]]);
      if (blood > 0 && BLOOD[VKEYS[i]]) mix3(look[VKEYS[i]], BLOOD[VKEYS[i]], blood, look[VKEYS[i]]);
    }
    look.blood = blood;
    return look;
  }

  // ================================================================= create
  function create3d(canvas) {
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 required');
    renderer.toneMapping = T.NeutralToneMapping;                        // keeps the toy-bright colours that a filmic curve would wash out
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;

    var scene = new T.Scene();
    var fogCol = new T.Color(0.6, 0.74, 0.88);
    scene.fog = new T.Fog(fogCol, 3000, 9000);
    var camera = new T.PerspectiveCamera(FOV, 1, 20, 32000);

    var pmrem = new T.PMREMGenerator(renderer);
    var envTex = pmrem.fromScene(new T.RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;

    var bodyMat = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.46, flatShading: true });
    var natureMat = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.94, flatShading: true });
    var glowMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

    // overlay for health bars and floating numbers
    var overlay = document.createElement('canvas');
    overlay.id = 'overlay';
    canvas.parentNode.insertBefore(overlay, canvas.nextSibling);
    var o2 = overlay.getContext('2d');

    var cw = 1, ch = 1;
    var session = null, viewer = 0, flip = false, mode = 'menu';
    var time = 0, lastNow = 0, frameNo = 0;
    var inset = { top: 0, bottom: 0 };

    function vx(x) { return flip ? W - x : x; }
    function sideOf(o) { return o === viewer ? 0 : 1; }
    function dirOf(o) { return o === viewer ? 1 : -1; }

    // ------------------------------------------------------------- lights
    var CENTER = new T.Vector3(W / 2, 0, H / 2);
    var SUN_AX = -0.5, SUN_AZ = -0.866;              // the sun sits north-west, behind the lagoon
    var sunDir = new T.Vector3(0, 1, 0);
    var hemi = new T.HemisphereLight(0x9ab8ff, 0x3a3026, 1);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0dc, 3);
    sun.castShadow = true;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 2.4; sun.shadow.radius = 2.6;
    sun.shadow.camera.up.set(0, 0, -1);
    sun.target.position.copy(CENTER);
    scene.add(sun); scene.add(sun.target);
    var fill = new T.DirectionalLight(0xa8c0ff, 0.5);  // soft bounce from the camera side so shaded faces keep their colour
    fill.position.set(W / 2 + 500, 900, H / 2 + 1500); fill.target.position.copy(CENTER);
    scene.add(fill); scene.add(fill.target);

    var shCam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 10), shadowEl = -99, shV = new T.Vector3();
    shCam.up.set(0, 0, -1);
    function fitShadow() {
      shCam.position.copy(sun.position); shCam.lookAt(CENTER); shCam.updateMatrixWorld(true);
      var inv = shCam.matrixWorldInverse, b = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9];
      for (var i = 0; i < 8; i++) {
        shV.set(i & 1 ? W + 210 : -210, i & 2 ? 250 : 0, i & 4 ? H + 130 : -130).applyMatrix4(inv);
        b[0] = Math.min(b[0], shV.x); b[1] = Math.max(b[1], shV.x); b[2] = Math.min(b[2], shV.y); b[3] = Math.max(b[3], shV.y); b[4] = Math.min(b[4], shV.z); b[5] = Math.max(b[5], shV.z);
      }
      var sc = sun.shadow.camera;
      sc.left = b[0] - 10; sc.right = b[1] + 10; sc.bottom = b[2] - 10; sc.top = b[3] + 10; sc.near = Math.max(10, -b[5] - 60); sc.far = -b[4] + 60;
      sc.updateProjectionMatrix();
    }

    // ---------------------------------------------------------------- sky
    var skyU = {
      uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uFog: { value: new T.Color() },
      uSunDir: { value: sunDir }, uSunCol: { value: new T.Color() }, uNight: { value: 0 }, uTime: { value: 0 }, uBlood: { value: 0 }
    };
    var sky = new T.Mesh(new T.SphereGeometry(20000, 32, 16), new T.ShaderMaterial({
      uniforms: skyU, side: T.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uTop, uHor, uFog, uSunDir, uSunCol; uniform float uNight, uTime, uBlood; varying vec3 vDir;',
        'float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
        'float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
        '  float a = h3(vec3(i, 1.0)), b = h3(vec3(i + vec2(1.0, 0.0), 1.0)), c = h3(vec3(i + vec2(0.0, 1.0), 1.0)), d = h3(vec3(i + vec2(1.0, 1.0), 1.0));',
        '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
        'void main(){',
        '  vec3 d = normalize(vDir); float h = d.y;',
        '  vec3 col = mix(uHor, uTop, pow(clamp(h, 0.0, 1.0), 0.52));',
        '  col = mix(uFog, col, smoothstep(-0.01, 0.07, h));',
        '  float sd = max(dot(d, uSunDir), 0.0);',
        '  float day = 1.0 - uNight * 0.75;',
        '  col += uSunCol * (pow(sd, 5.0) * 0.26 + pow(sd, 40.0) * 0.5) * day;',
        '  col += uSunCol * smoothstep(0.9990, 0.9996, sd) * mix(9.0, 2.4, uNight);',
        '  col += uSunCol * pow(1.0 - abs(h), 12.0) * pow(sd, 2.0) * 0.4 * day;',
        // high streaked cloud that catches the low sun
        '  vec2 cp = d.xz / (abs(h) + 0.22);',
        '  float cl = n2(cp * vec2(1.6, 4.2) + vec2(uTime * 0.006, 0.0)) * 0.62 + n2(cp * vec2(4.0, 9.0) - vec2(uTime * 0.004, 3.0)) * 0.38;',
        '  cl = smoothstep(0.56, 0.86, cl) * smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.34, 0.8, h));',
        '  vec3 cloudCol = mix(uHor * 1.15 + uSunCol * (0.18 + 0.7 * pow(sd, 3.0)), vec3(0.05, 0.06, 0.12), uNight * 0.8);',
        '  col = mix(col, cloudCol, cl * 0.6);',
        // stars
        '  if (uNight > 0.02 && h > 0.0) {',
        '    vec3 q = floor(d * 260.0); float s = h3(q);',
        '    float tw = 0.6 + 0.4 * sin(uTime * 2.2 + s * 60.0);',
        '    col += mix(vec3(0.85, 0.92, 1.0), vec3(1.0, 0.7, 0.6), uBlood) * step(0.9972, s) * tw * uNight * smoothstep(0.0, 0.2, h) * (1.0 - cl) * 1.5;',
        '  }',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    sky.frustumCulled = false; sky.renderOrder = -1000; scene.add(sky);

    // a ringed giant hanging low over the far shore
    var planetU = { uSunDir: { value: sunDir }, uA: { value: new T.Color(0.95, 0.72, 0.56) }, uB: { value: new T.Color(0.62, 0.50, 0.74) }, uGain: { value: 0.5 } };
    var planet = new T.Group();
    var planetBall = new T.Mesh(new T.SphereGeometry(1, 48, 24), new T.ShaderMaterial({
      uniforms: planetU, fog: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vWp; void main(){ vN = normalize(mat3(modelMatrix) * normal); vP = position; vWp = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uSunDir, uA, uB; uniform float uGain; varying vec3 vN; varying vec3 vP; varying vec3 vWp;',
        'void main(){',
        '  vec3 nn = normalize(vN);',
        '  float lit = smoothstep(-0.2, 0.55, dot(nn, uSunDir));',
        '  float rim = pow(1.0 - max(dot(nn, normalize(cameraPosition - vWp)), 0.0), 2.6);',
        '  float band = 0.5 + 0.5 * sin(vP.y * 15.0 + sin(vP.y * 41.0) * 0.9 + sin(vP.x * 3.0) * 0.5);',
        '  vec3 c = mix(uA, uB, band) * (0.16 + lit) * uGain + mix(uA, vec3(0.7, 0.8, 1.0), 0.5) * rim * 0.34 * uGain;',
        '  gl_FragColor = vec4(c, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    var planetRing = new T.Mesh(new T.RingGeometry(1.36, 2.3, 96, 1), new T.ShaderMaterial({
      uniforms: planetU, fog: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending, side: T.DoubleSide,
      vertexShader: 'varying vec2 vQ; void main(){ vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uA, uB; uniform float uGain; varying vec2 vQ;',
        'void main(){',
        '  float r = length(vQ); float t = (r - 1.36) / 0.94;',
        '  float b = (0.55 + 0.45 * sin(r * 46.0)) * (0.5 + 0.5 * sin(r * 131.0 + 1.0)) * smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.86, t);',
        '  b *= 1.0 - 0.8 * smoothstep(0.40, 0.44, t) * smoothstep(0.5, 0.46, t);',
        '  gl_FragColor = vec4(mix(uA, uB, t) * b * 0.5 * uGain, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    planetRing.rotation.set(1.34, 0.22, 0);
    planet.add(planetBall); planet.add(planetRing);
    planet.rotation.z = 0.36;
    planet.scale.setScalar(1050);
    planetBall.renderOrder = planetRing.renderOrder = -900; planetBall.frustumCulled = planetRing.frustumCulled = false;
    scene.add(planet);
    var PLANET_DIR = new T.Vector3(0.262, 0.118, -0.957).normalize();

    // ------------------------------------------------------------- ground
    var caps = renderer.capabilities;
    var groundU = {
      uDetail: { value: noiseTexture(256, [8, 32, 96], 0.3) }, uCloud: { value: noiseTexture(256, [3, 6, 13], 0) },
      uCloudAmt: { value: 0.2 }, uGTime: { value: 0 }
    };
    // world-space grain and drifting cloud shadow, shared by the painted field and the terrain
    function groundify(mat) {
      mat.onBeforeCompile = function (sh) {
        sh.uniforms.uDetail = groundU.uDetail; sh.uniforms.uCloud = groundU.uCloud; sh.uniforms.uCloudAmt = groundU.uCloudAmt; sh.uniforms.uGTime = groundU.uGTime;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGPos;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGPos; uniform sampler2D uDetail; uniform sampler2D uCloud; uniform float uCloudAmt; uniform float uGTime;')
          .replace('#include <map_fragment>', '#include <map_fragment>\n' +
            'float gDet = texture2D(uDetail, vGPos.xz * 0.0147).r; diffuseColor.rgb *= 0.82 + 0.36 * gDet;\n' +
            'float gCl = texture2D(uCloud, vGPos.xz * 0.00031 + uGTime * vec2(0.0042, 0.0019)).r; diffuseColor.rgb *= 1.0 - uCloudAmt * smoothstep(0.46, 0.7, gCl);');
      };
      return mat;
    }

    var world = buildTerrain();
    var terrain = new T.Mesh(world.land, groundify(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.96, flatShading: true })));
    terrain.receiveShadow = true; terrain.frustumCulled = false;
    scene.add(terrain);

    var waterU = {
      uTime: { value: 0 }, uDeep: { value: new T.Color() }, uShallow: { value: new T.Color() }, uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uFoam: { value: new T.Color() },
      uSunDir: { value: sunDir }, uSunCol: { value: new T.Color() }, uNoise: groundU.uCloud, fogColor: { value: fogCol }, fogNear: { value: 1 }, fogFar: { value: 2 }
    };
    var water = new T.Mesh(world.water, new T.ShaderMaterial({
      uniforms: waterU, fog: false,
      vertexShader: 'attribute float depth; varying float vDepth; varying vec3 vW; varying float vDist; void main(){ vDepth = depth; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mv = viewMatrix * wp; vDist = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: [
        'uniform float uTime, fogNear, fogFar; uniform vec3 uDeep, uShallow, uTop, uHor, uFoam, uSunDir, uSunCol, fogColor; uniform sampler2D uNoise;',
        'varying float vDepth; varying vec3 vW; varying float vDist;',
        // three drifting layers of the shared noise make an irregular swell
        'float swell(vec2 p){ float t = uTime;',
        '  return texture2D(uNoise, p * 0.0023 + vec2(t * 0.010, t * 0.006)).r * 0.5',
        '       + texture2D(uNoise, p * 0.0061 - vec2(t * 0.013, -t * 0.008)).r * 0.32',
        '       + texture2D(uNoise, p * 0.0173 + vec2(-t * 0.021, t * 0.016)).r * 0.18; }',
        'void main(){',
        '  vec2 p = vW.xz;',
        '  float h0 = swell(p), hx = swell(p + vec2(5.0, 0.0)), hz = swell(p + vec2(0.0, 5.0));',
        '  float k = 5.5 / (1.0 + vDist * 0.00022);',
        '  vec3 n = normalize(vec3((h0 - hx) * k, 1.0, (h0 - hz) * k));',
        '  vec3 v = normalize(cameraPosition - vW);',
        '  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 4.0);',
        '  float shallow = smoothstep(64.0, 2.0, vDepth);',
        '  vec3 body = mix(uDeep, uShallow, shallow * shallow);',
        '  vec3 r = reflect(-v, n); r.y = abs(r.y);',
        '  vec3 refl = mix(uHor, uTop, pow(clamp(r.y, 0.0, 1.0), 0.55));',
        '  float sd = max(dot(r, uSunDir), 0.0);',
        '  refl += uSunCol * (pow(sd, 260.0) * 7.0 + pow(sd, 22.0) * 0.5 + pow(sd, 4.0) * 0.28);',
        '  vec3 col = mix(body, refl * vec3(0.86, 0.93, 1.0), fres * 0.8);',
        '  float glint = texture2D(uNoise, p * 0.043 + vec2(uTime * 0.05, 0.0)).r * texture2D(uNoise, p * 0.029 - vec2(0.0, uTime * 0.04)).r;',
        '  col += uSunCol * smoothstep(0.42, 0.5, glint) * (0.25 + 2.4 * pow(sd, 3.0)) / (1.0 + vDist * 0.0005);',
        '  col += refl * smoothstep(0.6, 0.72, h0) * 0.07;',                  // soft light patches on the crests
        '  float wob = (h0 - 0.5) * 16.0;',
        '  float surf = smoothstep(0.55, 1.0, sin(vDepth * 0.36 - uTime * 1.4 + wob)) * smoothstep(40.0, 6.0, vDepth);',
        '  float lip = smoothstep(8.0, 0.5, vDepth);',
        '  col = mix(col, uFoam, clamp(lip * 0.8 + surf * 0.42, 0.0, 1.0) * step(-2.0, vDepth));',
        '  col = mix(col, fogColor, smoothstep(fogNear, fogFar, vDist));',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    water.frustumCulled = false; scene.add(water);

    var fieldTex = fieldTextures(caps.maxTextureSize);
    var fieldMat = groundify(new T.MeshStandardMaterial({
      map: fieldTex.map, emissiveMap: fieldTex.emissive, emissive: 0xffffff, emissiveIntensity: 0.6,
      roughnessMap: fieldTex.rough, metalness: 0.04, roughness: 1, transparent: true
    }));
    var field = new T.Mesh(new T.PlaneGeometry(FIELD.x1 - FIELD.x0, FIELD.z1 - FIELD.z0).rotateX(-Math.PI / 2), fieldMat);
    field.position.set((FIELD.x0 + FIELD.x1) / 2, 0, (FIELD.z0 + FIELD.z1) / 2);
    field.receiveShadow = true; field.renderOrder = -20;
    scene.add(field);

    // ------------------------------------------------------------ dressing
    var dummy = new T.Object3D();
    function scatter(name, team, list, mat, shadow) {
      if (!list.length) return;
      var gm = M.build(name, team), meshes = [];
      if (gm.body) {
        var mb = new T.InstancedMesh(gm.body, mat || bodyMat, list.length);
        mb.castShadow = shadow !== false; mb.receiveShadow = true; meshes.push(mb);
      }
      if (gm.glow) meshes.push(new T.InstancedMesh(gm.glow, glowMat, list.length));
      list.forEach(function (p, n) {
        dummy.position.set(p[0], p[1], p[2]); dummy.rotation.set(0, p[3] || 0, 0);
        var sc = p[4] || 1; dummy.scale.set(sc * (p[6] || 1), sc * (p[5] || 1), sc); dummy.updateMatrix();
        meshes.forEach(function (m) { m.setMatrixAt(n, dummy.matrix); });
      });
      meshes.forEach(function (m) { m.frustumCulled = false; scene.add(m); });
    }
    (function dress() {
      var rnd = mulberry(91), i, side;
      // --- the two forts
      for (side = 0; side < 2; side++) {
        var mx = function (x) { return side === 0 ? x : W - x; };      // eslint-disable-line no-loop-func
        var walls = [], lowWalls = [], towers = [], x, z;
        for (x = FORT.x0 + 50; x < FORT.x1; x += 101.4) { walls.push([mx(x), 0, FORT.z0, 0, 1, 1, 1.014]); lowWalls.push([mx(x), 0, FORT.z1, 0, 1, 0.56, 1.014]); }
        for (z = FORT.z0 + 51; z < FORT.z1; z += 102) walls.push([mx(FORT.x0), 0, z, side === 0 ? Math.PI / 2 : -Math.PI / 2, 1, 1, 1.02]);
        walls.push([mx(FORT.x1), 0, FORT.z0 + 55, side === 0 ? -Math.PI / 2 : Math.PI / 2, 1, 1, 1.1]);
        lowWalls.push([mx(FORT.x1), 0, FORT.z1 - 49, side === 0 ? -Math.PI / 2 : Math.PI / 2, 1, 0.56, 0.98]);
        towers.push([mx(FORT.x0), 0, FORT.z0, 0, 1.15], [mx(FORT.x1), 0, FORT.z0, 0, 1.15], [mx(FORT.x0), 0, FORT.z1, 0, 1.15, 0.52], [mx(FORT.x1), 0, FORT.z1, 0, 1.15, 0.52]);
        walls.push([mx(DV.x0 + 74), 0, MID, 0, 1, 0.8, 1.04]);          // the spine wall between the two lanes' gates
        lowWalls.push([mx((FORT.x1 + 10 + FT.x - 34) / 2), 0, MID, 0, 1, 0.56, (FT.x - 34 - FORT.x1 - 10) / 100]);   // ...and its spur out to the forward turret
        scatter('wall', side, walls.concat(lowWalls));
        scatter('tower', side, towers);
        var yaw = side === 0 ? 0 : Math.PI;
        scatter('gate', side, [[mx(FORT.x1), 0, 46, yaw, 1], [mx(FORT.x1), 0, H - 46, yaw, 1, 0.62], [mx(FORT.x1 + 6), 0, MID, yaw, 0.9, 0.8]]);
        scatter('depot', side, [[mx(330), 0, -6, yaw, 1], [mx(650), 0, 6, yaw + Math.PI, 0.92], [mx(-64), 0, 660, yaw + Math.PI / 2, 1], [mx(-58), 0, 300, yaw - Math.PI / 2, 0.9], [mx(420), 0, H + 4, yaw, 0.82], [mx(700), 0, H + 10, yaw + Math.PI, 0.8]]);
        scatter('mast', side, [[mx(-72), 0, 470, yaw, 1.1], [mx(800), 0, -22, yaw, 0.9]]);
        var pads = [], G = D.GRID;
        for (var r = 0; r < G.rows; r++) for (var c = 0; c < G.cols; c++) { var pc = D.cellCenter(0, c, r); pads.push([mx(pc.x), 0, pc.y, 0, 1]); }
        scatter('plot', side, pads, natureMat, false);
        var py = [];
        for (x = 986; x < W / 2 - 60; x += 132) {
          var ph = D.dividerHalf(x) - 15;                                 // on the channel's banks too
          py.push([mx(x), 0, 58, 0, 1]); py.push([mx(x), 0, H - 58, 0, 1, 0.8]);
          if (ph >= 60) { py.push([mx(x), 0, MID - ph, 0, 0.85]); py.push([mx(x), 0, MID + ph, 0, 0.85, 0.8]); }
        }
        scatter('pylon', side, py);
      }
      scatter('beacon', 0, [[W / 2, 0, 52, 0, 1.1], [W / 2, 0, H - 52, 0, 1.1, 0.7]]);

      // --- the wild: forest on the headlands, scrub and rock along the lane
      var pines = [], bulbs = [], rocks = [], boulders = [], crystals = [], tufts = [];
      function inFort(x, z, pad) { return (x < FORT.x1 + pad || x > W - FORT.x1 - pad) && x > FORT.x0 - pad && x < W - FORT.x0 + pad && z > FORT.z0 - pad && z < FORT.z1 + pad; }
      for (i = 0; i < 5200; i++) {
        var px = -2500 + rnd() * (W + 5000), pz = -2900 + rnd() * 5600, h = groundH(px, pz);
        if (h < WATER_Y + 12 || h > 470) continue;
        if (px > FIELD.x0 - 24 && px < FIELD.x1 + 24 && pz > FIELD.z0 - 24 && pz < FIELD.z1 + 24) continue;
        var slope = Math.abs(groundH(px + 14, pz) - h) + Math.abs(groundH(px, pz + 14) - h);
        var wood = fbm(px * 0.0027, pz * 0.0027, 3, 131), sc = 0.85 + rnd() * 0.9;
        if (slope > 13) { if (rnd() < 0.2) rocks.push([px, h - 3, pz, rnd() * TAU, 0.8 + rnd() * 1.6]); continue; }
        if (h < WATER_Y + 26) { if (rnd() < 0.07) boulders.push([px, h - 1, pz, rnd() * TAU, 0.8 + rnd() * 1.2]); else if (rnd() < 0.03) crystals.push([px, h - 1, pz, rnd() * TAU, 0.7 + rnd() * 0.8]); continue; }
        if (wood > 0.47) { if (rnd() < 0.7) pines.push([px, h - 1.5, pz, rnd() * TAU, sc]); else bulbs.push([px, h - 1.5, pz, rnd() * TAU, sc]); }
        else if (rnd() < 0.1) tufts.push([px, h - 1, pz, rnd() * TAU, 1 + rnd() * 1.6]);
        else if (rnd() < 0.035) rocks.push([px, h - 3, pz, rnd() * TAU, 0.5 + rnd() * 1.0]);
        else if (rnd() < 0.014) crystals.push([px, h - 1, pz, rnd() * TAU, 0.8 + rnd() * 1.3]);
      }
      // verges beside the open lane (kept low on the near side so nothing hides the fight)
      for (i = 0; i < 230 * (W - 2 * FORT.x1) / 832; i++) {
        var far = rnd() < 0.55, vxp = FORT.x1 + 40 + rnd() * (W - 2 * FORT.x1 - 80), vz = far ? -78 + rnd() * 112 : H - 34 + rnd() * 112, pick = rnd();
        if (Math.abs(vxp - W / 2) < 34) continue;
        if (pick < 0.5) tufts.push([vxp, 0, vz, rnd() * TAU, 0.9 + rnd() * 1.2]);
        else if (pick < 0.72) boulders.push([vxp, 0, vz, rnd() * TAU, 0.6 + rnd() * 0.9]);
        else if (pick < 0.8 && far && vz < 14) bulbs.push([vxp, -1, vz, rnd() * TAU, 0.6 + rnd() * 0.35]);
        else if (pick < 0.9 && far && vz < 14) pines.push([vxp, -1, vz, rnd() * TAU, 0.55 + rnd() * 0.4]);
        else if (pick < 0.94) crystals.push([vxp, 0, vz, rnd() * TAU, 0.45 + rnd() * 0.4]);
        else tufts.push([vxp, 0, vz, rnd() * TAU, 1.6 + rnd()]);
      }
      // tufts along the banks of the channel
      for (i = 0; i < 46 * (W - 2 * DV.x2) / 800; i++) {
        var bkx = DV.x2 + 50 + rnd() * (W - 2 * DV.x2 - 100), bkh = D.dividerHalf(bkx) - 8 - rnd() * 14;
        if (bkh < 24) continue;
        tufts.push([bkx, 0, MID + (rnd() < 0.5 ? -bkh : bkh), rnd() * TAU, 0.7 + rnd() * 0.7]);
      }
      // scrub against the outside of the walls
      for (i = 0; i < 150; i++) {
        var ox = FIELD.x0 + rnd() * (FIELD.x1 - FIELD.x0), oz = rnd() < 0.5 ? FIELD.z0 + rnd() * 20 : FIELD.z1 - rnd() * 20;
        if (!inFort(ox, oz, 60)) continue;
        tufts.push([ox, 0, oz, rnd() * TAU, 0.9 + rnd() * 1.4]);
      }
      scatter('pine', 0, pines, natureMat);
      scatter('bulb', 0, bulbs, natureMat);
      scatter('rock', 0, rocks, natureMat);
      scatter('boulder', 0, boulders, natureMat);
      scatter('crystal', 0, crystals, natureMat);
      scatter('tuft', 0, tufts, natureMat, false);
    })();

    // ----------------------------------------------------- instanced units
    function pair(geos, cap, shadows) {
      var p = { body: null, glow: null, n: 0 };
      if (geos.body) {
        p.body = new T.InstancedMesh(geos.body, bodyMat, cap);
        p.body.castShadow = shadows !== false; p.body.receiveShadow = true;
        p.body.frustumCulled = false; p.body.count = 0;
        p.body.instanceMatrix.setUsage(T.DynamicDrawUsage);
        scene.add(p.body);
      }
      if (geos.glow) {
        p.glow = new T.InstancedMesh(geos.glow, glowMat, cap);
        p.glow.frustumCulled = false; p.glow.count = 0;
        p.glow.instanceMatrix.setUsage(T.DynamicDrawUsage);
        scene.add(p.glow);
      }
      return p;
    }
    function put(p, m) {
      if (p.body) p.body.setMatrixAt(p.n, m);
      if (p.glow) p.glow.setMatrixAt(p.n, m);
      p.n++;
    }
    function flush(p) {
      if (p.body) { p.body.count = p.n; p.body.instanceMatrix.needsUpdate = true; }
      if (p.glow) { p.glow.count = p.n; p.glow.instanceMatrix.needsUpdate = true; }
      p.n = 0;
    }

    var unitGeo = {}, unitPairs = {}, allPairs = [];
    D.UNIT_KEYS.forEach(function (k) {
      unitGeo[k] = [M.build(k, 0), M.build(k, 1)];
      unitPairs[k] = [pair(unitGeo[k][0], CAP), pair(unitGeo[k][1], CAP)];
      allPairs.push(unitPairs[k][0], unitPairs[k][1]);
    });
    var structGeo = {};
    ['foundry', 'reactor', 'turretBase', 'turretHead1', 'turretHead2', 'frontBase', 'nexusBase', 'nexusCore', 'nexusRing'].forEach(function (k) {
      structGeo[k] = [M.build(k, 0), M.build(k, 1)];
    });
    var foundryPairs = [pair(structGeo.foundry[0], 44), pair(structGeo.foundry[1], 44)];
    var reactorPairs = [pair(structGeo.reactor[0], 6), pair(structGeo.reactor[1], 6)];
    var corePair = pair(M.build('reactorCore', 0), 12, false);
    var pipPair = pair(M.build('reactorPip', 0), 40, false);
    allPairs.push(foundryPairs[0], foundryPairs[1], reactorPairs[0], reactorPairs[1], corePair, pipPair);

    // a soft team-coloured pool under every unit, so the two armies read at a glance
    var MAXG = 620;
    var poolMat = new T.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false });
    var pools = new T.InstancedMesh(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMat, MAXG);
    pools.frustumCulled = false; pools.count = 0; pools.renderOrder = -12;
    pools.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(pools);
    var nPools = 0;
    var POOL = [new T.Color(0.10, 0.52, 1.0), new T.Color(1.0, 0.28, 0.08)];

    // wave-timer bars in front of each building
    var barMat = new T.MeshBasicMaterial({ toneMapped: false });
    var bars = new T.InstancedMesh(new T.BoxGeometry(1, 1.6, 2.6).translate(0.5, 0, 0), barMat, 90);
    bars.frustumCulled = false; bars.count = 0; scene.add(bars);

    function single(geos) {
      var grp = new T.Group();
      if (geos.body) { var m = new T.Mesh(geos.body, bodyMat); m.castShadow = true; m.receiveShadow = true; grp.add(m); }
      if (geos.glow) grp.add(new T.Mesh(geos.glow, glowMat));
      return grp;
    }

    // nexus and turrets, one set per side (0 = left / you, 1 = right / opponent)
    var nexus = [], turrets = [], fronts = [];
    [0, 1].forEach(function (side) {
      var X0 = side === 0 ? D.NEXUS.x : W - D.NEXUS.x;
      var g = new T.Group(); g.position.set(X0, 0, D.NEXUS.y);
      var base = single(structGeo.nexusBase[side]); g.add(base);
      var core = new T.Mesh(structGeo.nexusCore[side].glow, glowMat); core.position.y = 78; g.add(core);
      var r1 = single(structGeo.nexusRing[side]), r2 = single(structGeo.nexusRing[side]);
      r1.position.y = 78; r2.position.y = 78; r2.scale.setScalar(0.72); g.add(r1); g.add(r2);
      var tg = M.TEAM[side].glow;
      var beamMat = new T.MeshBasicMaterial({ color: new T.Color(tg[0] * 0.4, tg[1] * 0.4, tg[2] * 0.4), transparent: true, opacity: 0.3, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
      var beam = new T.Mesh(new T.CylinderGeometry(1.2, 7, 520, 10, 1, true), beamMat); beam.position.y = 78 + 260; g.add(beam);
      var light = new T.PointLight(new T.Color(tg[0], tg[1], tg[2]), 9000, 700, 1.7); light.position.y = 96; g.add(light);
      var wreck = single(M.build('wreck', side)); wreck.visible = false; g.add(wreck);
      scene.add(g);
      nexus.push({ g: g, base: base, core: core, r1: r1, r2: r2, beam: beam, light: light, wreck: wreck, flash: 0, lastHp: D.NEXUS.hp, dead: false, x: X0 });
      for (var p = 0; p < 2; p++) {
        var tx = side === 0 ? D.TURRET.pads[p].x : W - D.TURRET.pads[p].x;
        var t = new T.Group(); t.position.set(tx, 0, D.TURRET.pads[p].y);
        var tb = single(structGeo.turretBase[side]); t.add(tb);
        var h1 = single(structGeo.turretHead1[side]), h2 = single(structGeo.turretHead2[side]);
        h1.position.y = 13; h2.position.y = 13; t.add(h1); t.add(h2);
        t.visible = false; scene.add(t);
        turrets.push({ g: t, h1: h1, h2: h2, yaw: side === 0 ? 0 : Math.PI, aim: side === 0 ? 0 : Math.PI, aimT: -9, side: side, pad: p, x: tx, z: D.TURRET.pads[p].y });
      }
      // the forward turret: a heavy gun on its own bastion, and the rubble it leaves
      var fx = side === 0 ? FT.x : W - FT.x;
      var fg = new T.Group(); fg.position.set(fx, 0, FT.y);
      var fb = single(structGeo.frontBase[side]); fg.add(fb);
      var fh = single(structGeo.turretHead2[side]); fh.position.y = 27; fh.scale.setScalar(1.15); fg.add(fh);
      var fw = single(M.build('frontWreck', side)); fw.visible = false; fg.add(fw);
      scene.add(fg);
      fronts.push({ g: fg, base: fb, head: fh, wreck: fw, yaw: side === 0 ? 0 : Math.PI, aim: side === 0 ? 0 : Math.PI, aimT: -9, side: side, x: fx, z: FT.y });
    });

    // ------------------------------------------------------------ effects
    // One point cloud does both fire (additive) and smoke (alpha): colours are premultiplied,
    // so a particle with zero alpha adds light and one with alpha covers what is behind it.
    var MAXP = 3600;
    var pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 4), pSize = new Float32Array(MAXP);
    var pVel = new Float32Array(MAXP * 3), pBase = new Float32Array(MAXP * 3), pLife = new Float32Array(MAXP), pMax = new Float32Array(MAXP),
      pGrav = new Float32Array(MAXP), pDrag = new Float32Array(MAXP), pSz0 = new Float32Array(MAXP), pGrow = new Float32Array(MAXP), pKind = new Uint8Array(MAXP);
    var pN = 0;
    var pGeo = new T.BufferGeometry();
    pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3).setUsage(T.DynamicDrawUsage));
    pGeo.setAttribute('pcolor', new T.BufferAttribute(pCol, 4).setUsage(T.DynamicDrawUsage));
    pGeo.setAttribute('size', new T.BufferAttribute(pSize, 1).setUsage(T.DynamicDrawUsage));
    var pMat = new T.ShaderMaterial({
      uniforms: { scale: { value: 800 } },
      vertexShader: 'attribute float size; attribute vec4 pcolor; varying vec4 vColor; uniform float scale;' +
        'void main(){ vColor = pcolor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vColor; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = 1.0 - d * 2.0; a *= a; gl_FragColor = vec4(vColor.rgb * a, vColor.a * a); }',
      blending: T.NormalBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, depthTest: true
    });
    var points = new T.Points(pGeo, pMat); points.frustumCulled = false; points.renderOrder = 5; scene.add(points);
    var smokeLit = [1, 1, 1];

    function emit(x, y, z, vx_, vy, vz, life, size, r, g, b, grav, drag, grow, kind) {
      if (pN >= MAXP) return;
      var i = pN++, j = i * 3;
      pPos[j] = x; pPos[j + 1] = y; pPos[j + 2] = z;
      pVel[j] = vx_; pVel[j + 1] = vy; pVel[j + 2] = vz;
      pBase[j] = r; pBase[j + 1] = g; pBase[j + 2] = b;
      pLife[i] = 0; pMax[i] = life; pSz0[i] = size; pGrav[i] = grav || 0; pDrag[i] = drag || 0; pGrow[i] = grow || 0; pKind[i] = kind || 0;
    }
    function burst(x, y, z, n, speed, life, size, c, grav, up) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, e = Math.random() * 1.2 - 0.2, sp = speed * (0.3 + Math.random() * 0.7);
        var ce = Math.cos(e);
        emit(x, y, z, Math.cos(a) * ce * sp, Math.sin(e) * sp + (up || 0), Math.sin(a) * ce * sp,
          life * (0.5 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.6), c[0], c[1], c[2], grav === undefined ? 160 : grav, 1.6);
      }
    }
    function smoke(x, y, z, n, spread, life, size, tone, rise) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, sp = spread * Math.random(), t = tone * (0.75 + Math.random() * 0.5);
        emit(x + Math.cos(a) * sp * 0.25, y + Math.random() * size * 0.3, z + Math.sin(a) * sp * 0.25, Math.cos(a) * sp, (rise || 26) * (0.5 + Math.random()), Math.sin(a) * sp,
          life * (0.6 + Math.random() * 0.7), size * (0.7 + Math.random() * 0.6), t, t * 0.94, t * 0.9, -6, 1.3, 1.5, 1);
      }
    }
    function updateParticles(dt) {
      var i = 0;
      while (i < pN) {
        pLife[i] += dt;
        if (pLife[i] >= pMax[i]) {
          var last = --pN, a = i * 3, b = last * 3;
          if (i !== last) {
            pPos[a] = pPos[b]; pPos[a + 1] = pPos[b + 1]; pPos[a + 2] = pPos[b + 2];
            pVel[a] = pVel[b]; pVel[a + 1] = pVel[b + 1]; pVel[a + 2] = pVel[b + 2];
            pBase[a] = pBase[b]; pBase[a + 1] = pBase[b + 1]; pBase[a + 2] = pBase[b + 2];
            pLife[i] = pLife[last]; pMax[i] = pMax[last]; pSz0[i] = pSz0[last]; pGrav[i] = pGrav[last]; pDrag[i] = pDrag[last]; pGrow[i] = pGrow[last]; pKind[i] = pKind[last];
          }
          continue;
        }
        var j = i * 3, c4 = i * 4, f = 1 - pLife[i] / pMax[i], damp = 1 - pDrag[i] * dt;
        if (damp < 0) damp = 0;
        pVel[j] *= damp; pVel[j + 1] = pVel[j + 1] * damp - pGrav[i] * dt; pVel[j + 2] *= damp;
        pPos[j] += pVel[j] * dt; pPos[j + 1] += pVel[j + 1] * dt; pPos[j + 2] += pVel[j + 2] * dt;
        if (pPos[j + 1] < 0.6 && pGrav[i] > 0) { pPos[j + 1] = 0.6; pVel[j + 1] *= -0.35; }
        if (pKind[i] === 1) {
          var al = Math.min(1, (1 - f) * 7) * f * 0.62;
          pCol[c4] = pBase[j] * smokeLit[0] * al; pCol[c4 + 1] = pBase[j + 1] * smokeLit[1] * al; pCol[c4 + 2] = pBase[j + 2] * smokeLit[2] * al; pCol[c4 + 3] = al;
        } else {
          pCol[c4] = pBase[j] * f; pCol[c4 + 1] = pBase[j + 1] * f * f; pCol[c4 + 2] = pBase[j + 2] * f * f; pCol[c4 + 3] = 0;
        }
        pSize[i] = pSz0[i] * (1 + pGrow[i] * (1 - f));
        i++;
      }
      pGeo.setDrawRange(0, pN);
      pGeo.attributes.position.needsUpdate = true; pGeo.attributes.pcolor.needsUpdate = true; pGeo.attributes.size.needsUpdate = true;
    }

    // bolts and beams: stretched bright boxes
    var MAXB = 360;
    var boltMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ toneMapped: false }), MAXB);
    boltMesh.frustumCulled = false; boltMesh.count = 0; scene.add(boltMesh);
    var bolts = [];
    // shockwave rings on the ground
    var MAXR = 70;
    var ringMat = new T.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    var ringMesh = new T.InstancedMesh(new T.RingGeometry(0.84, 1, 48).rotateX(-Math.PI / 2), ringMat, MAXR);
    ringMesh.frustumCulled = false; ringMesh.count = 0; scene.add(ringMesh);
    var rings = [];
    // fireballs
    var MAXF = 14;
    var ballMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 2), new T.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false }), MAXF);
    ballMesh.frustumCulled = false; ballMesh.count = 0; scene.add(ballMesh);
    var balls = [];
    var flashes = [new T.PointLight(0xffffff, 0, 900, 1.6), new T.PointLight(0xffffff, 0, 900, 1.6)];
    flashes.forEach(function (l) { l.userData = { t: 1, life: 1, peak: 0 }; scene.add(l); });
    var shake = 0, screenFlash = 0;
    var floats = [];

    // scorch marks: burn in glowing, cool to soot, then fade
    var MAXD = 110;
    var decalMesh = new T.InstancedMesh(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new T.ShaderMaterial({
      vertexShader: 'varying vec2 vQ; varying vec3 vI; void main(){ vQ = uv * 2.0 - 1.0; vI = instanceColor; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'varying vec2 vQ; varying vec3 vI;',
        'void main(){',
        '  float r = length(vQ), ang = atan(vQ.y, vQ.x);',
        '  float edge = 0.66 + 0.16 * sin(ang * 5.0 + vI.b * 40.0) + 0.09 * sin(ang * 11.0 - vI.b * 23.0);',
        '  float a = smoothstep(edge + 0.26, edge - 0.4, r) * vI.r * 0.66;',
        '  vec3 hot = vec3(3.2, 1.05, 0.22) * vI.g * smoothstep(0.62, 0.0, r);',
        '  gl_FragColor = vec4(vec3(0.016, 0.014, 0.016) * a + hot, a);',
        '}'
      ].join('\n'),
      transparent: true, premultipliedAlpha: true, depthWrite: false, fog: false
    }), MAXD);
    decalMesh.frustumCulled = false; decalMesh.count = 0; decalMesh.renderOrder = -15;
    decalMesh.setColorAt(0, new T.Color(0, 0, 0)); scene.add(decalMesh);
    var decals = [];
    function addDecal(x, z, r, life) {
      if (x < FIELD.x0 + 60 || x > FIELD.x1 - 60 || z < FIELD.z0 + 60 || z > FIELD.z1 - 60) return;
      var lip = D.dividerHalf(x) - BANK;                    // scorch marks stop at the channel's bank
      if (lip > 0) { var room = (Math.abs(z - MID) - lip) * 1.2; if (room < 10) return; if (r > room) r = room; }
      if (decals.length >= MAXD) decals.shift();
      decals.push({ x: x, z: z, r: r, t: 0, life: life || 26, seed: Math.random(), rot: Math.random() * TAU });
    }

    // wreckage that tumbles and settles
    var MAXC = 96;
    var chunkGeo = new T.BoxGeometry(1, 1, 1).toNonIndexed(); chunkGeo.deleteAttribute('uv');
    chunkGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(chunkGeo.attributes.position.count * 3).fill(1), 3));
    var chunkMesh = new T.InstancedMesh(chunkGeo, bodyMat, MAXC);
    chunkMesh.frustumCulled = false; chunkMesh.count = 0; chunkMesh.castShadow = true; chunkMesh.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(chunkMesh);
    var chunks = [];
    var HULL = new T.Color(M.PAL.hull), DARK = new T.Color(M.PAL.dark), PLATE = [new T.Color(M.TEAM[0].plate), new T.Color(M.TEAM[1].plate)];
    function debris(x, y, z, n, speed, side, size) {
      for (var i = 0; i < n && chunks.length < MAXC; i++) {
        var a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.65), pick = Math.random();
        chunks.push({
          x: x, y: y + 2, z: z, vx: Math.cos(a) * sp, vy: speed * (0.5 + Math.random() * 0.9), vz: Math.sin(a) * sp,
          rx: Math.random() * TAU, ry: Math.random() * TAU, wx: (Math.random() - 0.5) * 16, wy: (Math.random() - 0.5) * 16,
          sx: size * (0.5 + Math.random()), sy: size * (0.4 + Math.random() * 0.7), sz: size * (0.5 + Math.random()),
          t: 0, life: 2.6 + Math.random() * 2.2, c: pick < 0.45 ? PLATE[side] : (pick < 0.8 ? HULL : DARK)
        });
      }
    }

    function addBolt(sx, sy, sz, ex, ey, ez, life, w, len, c, opt) {
      if (bolts.length >= MAXB) return;
      bolts.push({ sx: sx, sy: sy, sz: sz, ex: ex, ey: ey, ez: ez, t: 0, life: life, w: w, len: len, c: c, beam: opt && opt.beam, arc: (opt && opt.arc) || 0, trail: opt && opt.trail });
    }
    function addRing(x, z, r0, r1, life, c, y) { if (rings.length < MAXR) rings.push({ x: x, z: z, y: y || 1.6, r0: r0, r1: r1, t: 0, life: life, c: c }); }
    function addBall(x, y, z, r0, r1, life, c) { if (balls.length < MAXF) balls.push({ x: x, y: y, z: z, r0: r0, r1: r1, t: 0, life: life, c: c }); }
    function flashAt(x, y, z, c, peak, life) {
      var l = flashes[0].userData.t >= flashes[0].userData.life ? flashes[0] : flashes[1];
      l.position.set(x, y, z); l.color.setRGB(c[0], c[1], c[2]);
      l.userData.t = 0; l.userData.life = life; l.userData.peak = peak;
    }

    var C_HOT = [3.4, 1.5, 0.35], C_FIRE = [3.2, 0.9, 0.2], C_WHITE = [2.6, 2.6, 2.8], C_TRACER = [3.0, 2.5, 1.3], C_HEAL = [0.4, 2.6, 1.1], C_GOLD = [3.2, 2.2, 0.6];
    function teamC(o) { return M.TEAM[sideOf(o)].glow; }

    function explode(x, y, z, size, c) {
      burst(x, y, z, Math.round(9 * size), 110 * size, 0.7, 4.5 * size, C_HOT, 220);
      burst(x, y, z, Math.round(5 * size), 50 * size, 0.45, 8 * size, [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6], 0);
      smoke(x, y + 3, z, Math.round(2 + 2.4 * size), 22 * size, 1.5 + size * 0.35, 15 * size, 0.2);
      addRing(x, z, 3 * size, 22 * size, 0.35, [c[0] * 0.45, c[1] * 0.45, c[2] * 0.45]);
      if (size >= 2.4) { addBall(x, y + 6, z, 4 * size, 13 * size, 0.3, [1.6, 0.7, 0.2]); flashAt(x, 40, z, C_HOT, 12000 * size, 0.35); }
    }

    // --------------------------------------------------------- UI markers
    var plotMat = new T.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
    var plotMesh = new T.InstancedMesh(new T.PlaneGeometry(62, 62).rotateX(-Math.PI / 2), plotMat, 48);
    plotMesh.frustumCulled = false; plotMesh.count = 0; scene.add(plotMesh);
    function circleLine(seg) {
      var pts = [];
      for (var i = 0; i < seg; i++) pts.push(new T.Vector3(Math.cos(i / seg * TAU), 0, Math.sin(i / seg * TAU)));
      return new T.BufferGeometry().setFromPoints(pts);
    }
    var circGeo = circleLine(96);
    function mkCircle(c) { var l = new T.LineLoop(circGeo, new T.LineBasicMaterial({ color: new T.Color(c[0], c[1], c[2]), toneMapped: false })); l.visible = false; l.frustumCulled = false; scene.add(l); return l; }
    var selRing = new T.Mesh(new T.RingGeometry(0.88, 1, 40, 1, 0, TAU * 0.8).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(2.6, 2.7, 3.0), toneMapped: false, side: T.DoubleSide }));
    selRing.visible = false; scene.add(selRing);
    var rangeCircle = mkCircle([1.6, 1.7, 2.0]);
    var aimCircle = mkCircle([3.2, 2.3, 0.8]);
    var aimDisc = new T.Mesh(new T.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(1.8, 1.0, 0.25), transparent: true, opacity: 0.2, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
    aimDisc.visible = false; scene.add(aimDisc);
    var strikeMarks = [];
    for (var sm = 0; sm < 4; sm++) {
      var sg = new T.Group();
      var sl = new T.LineLoop(circGeo, new T.LineBasicMaterial({ color: new T.Color(3.4, 2.2, 0.7), toneMapped: false })); sl.scale.setScalar(D.NUKE.radius); sg.add(sl);
      var sd = new T.Mesh(new T.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(2.6, 1.1, 0.25), transparent: true, opacity: 0.25, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
      sg.add(sd);
      var sb = new T.Mesh(new T.CylinderGeometry(3, 3, 1, 8, 1, true), new T.MeshBasicMaterial({ color: new T.Color(3.4, 2.8, 1.6), transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      sg.add(sb);
      sg.visible = false; sg.position.y = 3; scene.add(sg);
      strikeMarks.push({ g: sg, disc: sd, beam: sb, ring: sl });
    }

    // ------------------------------------------------------------- camera
    // cam is where the player wants the camera; cur trails it so zooming and panning glide.
    var cam = { tx: W / 2, tz: H / 2, dist: 2600, pitch: 56 * Math.PI / 180, yaw: 0, fitDist: 2600, fitTz: H / 2 };
    var cur = { tx: W / 2, tz: H / 2, dist: 2600 };
    var INTRO = 2.1, introT = INTRO, outro = null;
    var tanHalf = Math.tan(FOV * Math.PI / 360);
    var v3 = new T.Vector3(), v3b = new T.Vector3();
    var ray = new T.Raycaster(), groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0), ndc = new T.Vector2();

    function placeCamera(tx, tz, dist, pitch, yaw, sx, sy, ly) {
      var cp = Math.cos(pitch), sp = Math.sin(pitch);
      camera.position.set(tx + Math.sin(yaw) * cp * dist + (sx || 0), sp * dist + (sy || 0), tz + Math.cos(yaw) * cp * dist);
      camera.lookAt(tx + (sx || 0), (sy || 0) + (ly || 0), tz);
      camera.updateMatrixWorld();
    }
    function fitCamera() {
      var pts = [[-150, 0, 20], [W + 150, 0, 20], [-158, 0, H - 14], [W + 158, 0, H - 14], [D.NEXUS.x, 196, D.NEXUS.y], [W - D.NEXUS.x, 196, D.NEXUS.y], [W / 2, 96, 80]];
      var yTop = 1 - 2 * inset.top / ch, yBot = -1 + 2 * inset.bottom / ch;
      var bandH = Math.max(0.5, yTop - yBot), bandC = (yTop + yBot) / 2;
      function bounds(dist, tz) {
        placeCamera(W / 2, tz, dist, cam.pitch, 0);
        var b = { x: 0, y0: 9, y1: -9 };
        for (var i = 0; i < pts.length; i++) {
          v3.set(pts[i][0], pts[i][1], pts[i][2]).project(camera);
          b.x = Math.max(b.x, Math.abs(v3.x)); b.y0 = Math.min(b.y0, v3.y); b.y1 = Math.max(b.y1, v3.y);
        }
        return b;
      }
      var tz = H / 2, dist = 2600;
      for (var it = 0; it < 5; it++) {
        var lo = 300, hi = 14000;
        for (var k = 0; k < 22; k++) {
          dist = (lo + hi) / 2;
          var b = bounds(dist, tz);
          if (b.x > 0.985 || b.y1 - b.y0 > bandH * 0.97) lo = dist; else hi = dist;
        }
        dist = hi;
        var bb = bounds(dist, tz);
        tz -= ((bb.y0 + bb.y1) / 2 - bandC) * dist * tanHalf / Math.sin(cam.pitch);
      }
      var wasFit = cam.dist >= cam.fitDist - 1;
      cam.fitDist = dist; cam.fitTz = tz;
      if (wasFit || cam.dist > dist) { cam.dist = dist; cam.tx = W / 2; cam.tz = tz; cur.dist = dist; cur.tx = cam.tx; cur.tz = tz; }
      clampCam();
    }
    function clampCam() {
      var minD = cam.fitDist * 0.2;
      if (cam.dist > cam.fitDist) cam.dist = cam.fitDist;
      if (cam.dist < minD) cam.dist = minD;
      var t = (cam.fitDist - cam.dist) / (cam.fitDist - minD);
      var rx = t * W / 2, rz = t * H * 0.62;
      cam.tx = Math.max(W / 2 - rx, Math.min(W / 2 + rx, cam.tx));
      cam.tz = Math.max(cam.fitTz - rz, Math.min(cam.fitTz + rz, cam.tz));
    }
    function groundAt(px, py, out) {
      ndc.set(px / cw * 2 - 1, -(py / ch * 2 - 1));
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(groundPlane, out)) out.set(cam.tx, 0, cam.tz);
      return out;
    }
    function toWorld(px, py) { groundAt(px, py, v3); return { x: flip ? W - v3.x : v3.x, y: v3.z }; }
    function toScreen(wx, wy, h) {
      v3.set(vx(wx), h || 0, wy).project(camera);
      return { x: (v3.x * 0.5 + 0.5) * cw, y: (-v3.y * 0.5 + 0.5) * ch };
    }
    function goalCam() { placeCamera(cam.tx, cam.tz, cam.dist, cam.pitch, 0); }
    function shownCam() { placeCamera(cur.tx, cur.tz, cur.dist, cam.pitch, 0); }
    function zoomAt(px, py, factor) {
      if (outro) return;
      introT = INTRO;
      goalCam();
      groundAt(px, py, v3b);
      var bx = v3b.x, bz = v3b.z;
      cam.dist /= factor; clampCam(); goalCam();
      groundAt(px, py, v3b);
      cam.tx += bx - v3b.x; cam.tz += bz - v3b.z;
      clampCam();
      shownCam();
    }
    function pan(dx, dy, glide) {
      if (outro) return;
      goalCam();
      groundAt(cw / 2, ch / 2, v3b); var ax = v3b.x, az = v3b.z;
      groundAt(cw / 2 - dx, ch / 2 - dy, v3b);
      cam.tx += v3b.x - ax; cam.tz += v3b.z - az;
      clampCam();
      if (!glide) { cur.tx = cam.tx; cur.tz = cam.tz; cur.dist = cam.dist; }
      shownCam();
    }
    function cellAt(owner, wx, wy) { return D.cellAt(owner, wx, wy); }
    function padAt(owner, wx, wy) {
      for (var p = 0; p < 2; p++) {
        var dx = wx - D.mirrorX(owner, D.TURRET.pads[p].x), dy = wy - D.TURRET.pads[p].y;
        if (dx * dx + dy * dy <= 50 * 50) return p;
      }
      return -1;
    }

    // ------------------------------------------------------------ quality
    var TIERS = [
      { pr: 2, bloom: true, shadow: 4096, samples: 4, blur: 1 },
      { pr: 1.25, bloom: true, shadow: 2048, samples: 2, blur: 1 },
      { pr: 1, bloom: true, shadow: 0, samples: 0, blur: 0 },
      { pr: 0.75, bloom: false, shadow: 0, samples: 0, blur: 0 }
    ];
    var tier = FORCE_Q === 'low' ? 3 : (FORCE_Q === 'mid' ? 1 : ((root.innerWidth * root.innerHeight * Math.pow(Math.min(2, root.devicePixelRatio || 1), 2) > 6.5e6) ? 1 : 0));
    var composer = null, bloomPass = null, gradePass = null, slow = 0, emaDt = 16;
    var glc = renderer.getContext();
    var canFloat = !!(glc.getExtension('EXT_color_buffer_float') || glc.getExtension('EXT_color_buffer_half_float'));
    // the final grade: miniature-style focus falloff, a little colour shaping, a vignette and blast flashes
    var GRADE = {
      uniforms: {
        tDiffuse: { value: null }, uPx: { value: new T.Vector2(1, 1) }, uBlur: { value: 0 }, uFocus: { value: new T.Vector2(0.5, 0.3) },
        uVig: { value: 0.3 }, uSat: { value: 1.08 }, uTint: { value: new T.Vector3(1, 1, 1) }, uFlash: { value: new T.Vector3(0, 0, 0) }
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tDiffuse; uniform vec2 uPx, uFocus; uniform float uBlur, uVig, uSat; uniform vec3 uTint, uFlash; varying vec2 vUv;',
        'void main(){',
        '  float r = uBlur * smoothstep(uFocus.y, uFocus.y + 0.34, abs(vUv.y - uFocus.x));',
        '  vec3 col = texture2D(tDiffuse, vUv).rgb;',
        '  if (r > 0.4) {',
        '    col *= 0.16;',
        '    for (int i = 0; i < 12; i++) {',
        '      float a = float(i) * 2.39996, rr = sqrt((float(i) + 0.5) / 12.0) * r;',
        '      col += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * rr * uPx).rgb * 0.07;',
        '    }',
        '  }',
        '  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));',
        '  col = mix(vec3(l), col, uSat) * uTint;',
        '  vec2 q = (vUv - 0.5) * vec2(1.0, 0.86);',
        '  col *= 1.0 - uVig * smoothstep(0.34, 0.92, length(q) * 1.45);',
        '  col += uFlash;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    };
    function pixelRatio() { return Math.min(root.devicePixelRatio || 1, TIERS[tier].pr); }
    function buildComposer() {
      if (composer) { if (composer.dispose) composer.dispose(); composer = null; }
      bloomPass = null; gradePass = null;
      var q = TIERS[tier], pr = pixelRatio();
      document.documentElement.classList.toggle('gfx-lite', tier >= 2);    // the HUD drops its glass blur on slow machines
      renderer.setPixelRatio(pr);
      renderer.setSize(cw, ch, false);
      sun.castShadow = q.shadow > 0;
      if (q.shadow && sun.shadow.mapSize.x !== q.shadow) {
        sun.shadow.mapSize.set(q.shadow, q.shadow);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      if (!q.bloom || !canFloat) return;
      var rt = new T.WebGLRenderTarget(Math.round(cw * pr), Math.round(ch * pr), { type: T.HalfFloatType, samples: q.samples });
      composer = new T.EffectComposer(renderer, rt);
      composer.setPixelRatio(pr); composer.setSize(cw, ch);
      composer.addPass(new T.RenderPass(scene, camera));
      bloomPass = new T.UnrealBloomPass(new T.Vector2(cw * pr, ch * pr), 0.4, 0.55, 1.0);
      composer.addPass(bloomPass);
      gradePass = new T.ShaderPass(GRADE);
      gradePass.uniforms.uPx.value.set(1 / (cw * pr), 1 / (ch * pr));
      gradePass.userData = { blur: q.blur * pr };
      composer.addPass(gradePass);
      composer.addPass(new T.OutputPass());
    }
    function resize(force) {
      var rect = canvas.getBoundingClientRect();
      var nw = Math.max(1, Math.round(rect.width)), nh = Math.max(1, Math.round(rect.height));
      if (nw === cw && nh === ch && force !== true) return;
      cw = nw; ch = nh;
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
      buildComposer();
      var dpr = Math.min(2, root.devicePixelRatio || 1);
      overlay.width = Math.round(cw * dpr); overlay.height = Math.round(ch * dpr);
      o2.setTransform(dpr, 0, 0, dpr, 0, 0);
      pMat.uniforms.scale.value = ch * pixelRatio() / (2 * tanHalf);
      fitCamera();
    }
    function setInsets(top, bottom) {
      top = Math.max(0, top || 0); bottom = Math.max(0, bottom || 0);
      if (Math.abs(top - inset.top) < 1 && Math.abs(bottom - inset.bottom) < 1) return;
      inset.top = top; inset.bottom = bottom;
      if (cw > 1) fitCamera();
    }
    function watchPerf(dtMs) {
      if (FORCE_Q || document.hidden) return;
      emaDt += (dtMs - emaDt) * 0.05;
      if (emaDt > 30) { if (++slow > 120 && tier < TIERS.length - 1) { tier++; slow = 0; emaDt = 16; resize(true); } } else slow = 0;
    }

    // ---------------------------------------------------------- portraits
    var portraitCache = {};
    function renderPortraits() {
      var P = 192;
      var ps = new T.Scene();
      ps.environment = envTex; ps.environmentIntensity = 0.75;
      ps.add(new T.HemisphereLight(0xb4c8ff, 0x3a2c34, 1.25));
      var key = new T.DirectionalLight(0xfff0dc, 3.4); key.position.set(-40, 80, 60); ps.add(key);
      var back = new T.DirectionalLight(0x6f9cff, 1.9); back.position.set(60, 30, -70); ps.add(back);
      var pc = new T.PerspectiveCamera(24, 1, 1, 2000);
      var holder = new T.Group(); ps.add(holder);
      renderer.setPixelRatio(1); renderer.setSize(P, P, false);
      renderer.setClearColor(0x000000, 0);
      var list = D.UNIT_KEYS.concat(['reactor', 'turret']);
      list.forEach(function (k) {
        while (holder.children.length) holder.remove(holder.children[0]);
        var objs = [];
        if (k === 'reactor') {
          objs.push(single(structGeo.reactor[0]));
          var core = new T.Mesh(M.build('reactorCore', 0).glow, glowMat); core.position.y = 44; objs.push(core);
        } else if (k === 'turret') {
          objs.push(single(structGeo.turretBase[0]));
          var hd = single(structGeo.turretHead1[0]); hd.position.y = 13; objs.push(hd);
        } else objs.push(single(unitGeo[k][0]));
        objs.forEach(function (o) { holder.add(o); });
        holder.rotation.y = -0.62;
        holder.updateMatrixWorld(true);
        var min = new T.Vector3(1e9, 1e9, 1e9), max = new T.Vector3(-1e9, -1e9, -1e9), p = new T.Vector3();
        holder.traverse(function (o) {
          if (!o.isMesh) return;
          var a = o.geometry.attributes.position;
          for (var i = 0; i < a.count; i += 3) { p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); min.min(p); max.max(p); }
        });
        var cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, cz = (min.z + max.z) / 2;
        var rad = Math.max(max.x - min.x, (max.y - min.y) * 1.15, max.z - min.z) * 0.62;
        var dist = rad / Math.tan(12 * Math.PI / 180);
        pc.position.set(cx + dist * 0.12, cy + dist * 0.46, cz + dist * 0.88);
        pc.lookAt(cx, cy, cz);
        renderer.render(ps, pc);
        var cvs = cv(P, P);
        cvs.getContext('2d').drawImage(renderer.domElement, 0, 0);
        portraitCache[k] = cvs;
      });
      renderer.setClearColor(0x000000, 1);
    }

    // -------------------------------------------------------- time of day
    var todOverride = isNaN(FORCE_TOD) ? null : FORCE_TOD;
    var todNow = 0, nexusLightK = 1, amb = 0;
    function applyLook(L) {
      var elr = L.el * Math.PI / 180, ce = Math.cos(elr);
      sunDir.set(SUN_AX * ce, Math.sin(elr), SUN_AZ * ce).normalize();
      sun.color.setRGB(L.sun[0], L.sun[1], L.sun[2]); sun.intensity = L.si;
      sun.position.copy(CENTER).addScaledVector(sunDir, 2700);
      if (Math.abs(L.el - shadowEl) > 0.2) { shadowEl = L.el; fitShadow(); }
      hemi.color.setRGB(L.hs[0], L.hs[1], L.hs[2]); hemi.groundColor.setRGB(L.hg[0], L.hg[1], L.hg[2]); hemi.intensity = L.hi;
      fill.color.setRGB(lerp(L.hs[0], 1, 0.4), lerp(L.hs[1], 1, 0.4), lerp(L.hs[2], 1, 0.4)); fill.intensity = L.fi;
      fogCol.setRGB(L.fog[0], L.fog[1], L.fog[2]);
      skyU.uTop.value.setRGB(L.top[0], L.top[1], L.top[2]); skyU.uHor.value.setRGB(L.hor[0], L.hor[1], L.hor[2]); skyU.uFog.value.copy(fogCol);
      skyU.uSunCol.value.setRGB(L.sun[0], L.sun[1], L.sun[2]); skyU.uNight.value = L.ni; skyU.uBlood.value = L.blood;
      waterU.uDeep.value.setRGB(L.deep[0], L.deep[1], L.deep[2]); waterU.uShallow.value.setRGB(L.shal[0], L.shal[1], L.shal[2]);
      waterU.uTop.value.setRGB(L.top[0], L.top[1], L.top[2]); waterU.uHor.value.setRGB(L.hor[0], L.hor[1], L.hor[2]);
      var lum = 0.28 + 0.24 * L.si * Math.sin(elr);                    // how bright a matte white thing looks right now
      waterU.uFoam.value.setRGB(lum * lerp(L.hs[0], L.sun[0], 0.5) * 0.9, lum * lerp(L.hs[1], L.sun[1], 0.5) * 0.9, lum * lerp(L.hs[2], L.sun[2], 0.5) * 0.9);
      waterU.uSunCol.value.setRGB(L.sun[0] * L.si * 0.32, L.sun[1] * L.si * 0.32, L.sun[2] * L.si * 0.32);
      smokeLit[0] = lum * lerp(L.hs[0], L.sun[0], 0.5) * 2.2; smokeLit[1] = lum * lerp(L.hs[1], L.sun[1], 0.5) * 2.2; smokeLit[2] = lum * lerp(L.hs[2], L.sun[2], 0.5) * 2.2;
      amb = lum;
      fieldMat.emissiveIntensity = lerp(0.42, 2.5, L.ni);
      glowMat.color.setScalar(lerp(0.6, 1, L.ni));
      barMat.color.setScalar(lerp(0.7, 1, L.ni));
      groundU.uCloudAmt.value = lerp(0.24, 0.05, L.ni);
      renderer.toneMappingExposure = L.ex;
      scene.environmentIntensity = lerp(0.62, 0.2, L.ni);
      nexusLightK = lerp(0.16, 1, L.ni);
      planetU.uGain.value = lerp(0.42, 1.25, L.ni);
      planetU.uA.value.setRGB(lerp(0.95, 1.0, L.blood), lerp(0.74, 0.34, L.blood), lerp(0.58, 0.26, L.blood));
      poolMat.opacity = lerp(0.5, 0.42, L.ni);
      if (bloomPass) bloomPass.strength = lerp(0.3, 0.5, L.ni);
      if (gradePass) {
        gradePass.uniforms.uVig.value = lerp(0.26, 0.42, L.ni);
        gradePass.uniforms.uSat.value = lerp(1.1, 1.04, L.ni);
      }
    }

    // -------------------------------------------------------------- state
    var states = new Map();
    var mtx = new T.Matrix4(), quat = new T.Quaternion(), eul = new T.Euler(), pos = new T.Vector3(), scl = new T.Vector3(), col = new T.Color();
    var X_AXIS = new T.Vector3(1, 0, 0), dirv = new T.Vector3();
    var hpList = [];

    function setSession(s) {
      session = s;
      viewer = s.me >= 0 ? s.me : 0;
      flip = viewer === 1;
      states.clear(); pN = 0; bolts.length = 0; rings.length = 0; balls.length = 0; floats.length = 0; decals.length = 0; chunks.length = 0; shake = 0; screenFlash = 0;
      nexus.forEach(function (n) {
        n.dead = false; n.flash = 0; n.lastHp = D.NEXUS.hp;
        n.base.visible = n.core.visible = n.r1.visible = n.r2.visible = n.beam.visible = true; n.wreck.visible = false;
      });
      cam.dist = cam.fitDist; cam.tx = W / 2; cam.tz = cam.fitTz;
      cur.dist = cam.dist; cur.tx = cam.tx; cur.tz = cam.tz;
      outro = null;
      introT = mode === 'game' ? 0 : INTRO;
    }
    function setMode(m) { mode = m; if (cw > 1) fitCamera(); }

    function angLerp(a, b, k) {
      var d = b - a;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      return a + d * k;
    }
    function heightOf(k) { var inf = M.UNIT_INFO[k]; return inf.fly ? inf.fly : (k === 'burster' ? 10 : inf.h * 0.55); }

    function onEvents(evs) {
      if (!session) return;
      for (var i = 0; i < evs.length; i++) {
        var e = evs[i], x, z, tx, tz, sy, ty, c, s;
        switch (e.e) {
          case 'shot':
            x = vx(e.x); z = e.y; tx = vx(e.tx); tz = e.ty;
            s = e.id ? states.get(e.id) : null;
            if (s) { s.aim = Math.atan2(-(tz - z), tx - x); s.aimT = time; s.recoil = 1; x = s.vx; z = s.y; }
            var fwd = false;
            if (e.k === 'turret') {
              for (var q = 0; q < turrets.length; q++) if (Math.abs(turrets[q].x - x) < 2 && Math.abs(turrets[q].z - z) < 2) { turrets[q].aim = Math.atan2(-(tz - z), tx - x); turrets[q].aimT = time; }
              for (q = 0; q < fronts.length; q++) if (Math.abs(fronts[q].x - x) < 2 && Math.abs(fronts[q].z - z) < 2) { fronts[q].aim = Math.atan2(-(tz - z), tx - x); fronts[q].aimT = time; fwd = true; }
            }
            sy = e.k === 'nexus' ? 78 : (e.k === 'turret' ? 30 : heightOf(e.k));
            ty = e.tair ? 62 : 14;
            var dx = tx - x, dz = tz - z, dl = Math.sqrt(dx * dx + dz * dz) || 1, ux = dx / dl, uz = dz / dl;
            c = teamC(e.o);
            switch (e.k) {
              case 'trooper':
                addBolt(x + ux * 14, sy, z + uz * 14, tx, ty, tz, 0.1, 1.2, 18, C_TRACER);
                emit(x + ux * 16, sy, z + uz * 16, 0, 0, 0, 0.06, 10, 3, 2.4, 1.2, 0, 0);
                break;
              case 'brawler':
                burst(tx - ux * 6, 14, tz - uz * 6, 5, 90, 0.25, 4, c, 200);
                emit(tx - ux * 6, 14, tz - uz * 6, 0, 0, 0, 0.12, 24, c[0], c[1], c[2], 0, 0);
                break;
              case 'scorcher':
                for (var f = 0; f < 9; f++) {
                  var sp = 150 + Math.random() * 90, jx = (Math.random() - 0.5) * 50, jz = (Math.random() - 0.5) * 50;
                  emit(x + ux * 22, 13, z + uz * 22, ux * sp + jx, 10 + Math.random() * 30, uz * sp + jz, 0.42 + Math.random() * 0.2, 9, 3.4, 1.3 + Math.random(), 0.25, -40, 1.4, 2.4);
                }
                if (Math.random() < 0.4) smoke(x + ux * 70, 16, z + uz * 70, 1, 12, 1.0, 12, 0.14, 34);
                break;
              case 'lancer':
                addBolt(x + ux * 30, 26, z + uz * 30, tx, ty, tz, 0.11, 2.3, 32, C_GOLD);
                emit(x + ux * 32, 26, z + uz * 32, 0, 0, 0, 0.08, 17, 3.2, 2.2, 0.6, 0, 0);
                break;
              case 'skewer':
                addBolt(x + ux * 8, 30, z + uz * 8, tx, ty, tz, 0.2, 1.9, 10, C_HOT, { trail: C_FIRE, arc: e.tair ? 0 : 20 });
                break;
              case 'wasp':
                addBolt(x + ux * 12, sy - 2, z + uz * 12, tx, ty, tz, 0.1, 1.5, 24, c);
                break;
              case 'mortar':
                addBolt(x + ux * 10, 32, z + uz * 10, tx, 2, tz, e.d / D.TICK_RATE, 4.4, 6, C_HOT, { arc: 150, trail: C_FIRE });
                burst(x + ux * 10, 32, z + uz * 10, 6, 60, 0.35, 8, C_HOT, 0, 50);
                smoke(x + ux * 10, 30, z + uz * 10, 3, 16, 1.1, 13, 0.3, 30);
                flashAt(x, 40, z, C_HOT, 9000, 0.15);
                break;
              case 'juggernaut':
                addBolt(x + ux * 42, 27, z + uz * 42, tx, ty, tz, 0.1, 3.6, 28, C_HOT);
                burst(x + ux * 44, 27, z + uz * 44, 5, 70, 0.25, 9, C_HOT, 0);
                smoke(x + ux * 44, 27, z + uz * 44, 2, 14, 0.9, 12, 0.32, 22);
                break;
              case 'railgun':
                addBolt(x + ux * 34, 16, z + uz * 34, tx, ty, tz, 0.34, 2.8, 0, [c[0] * 1.2 + 1, c[1] * 1.2 + 1, c[2] * 1.2 + 1], { beam: true });
                addBolt(x + ux * 34, 16, z + uz * 34, tx, ty, tz, 0.5, 6, 0, [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], { beam: true });
                burst(tx, ty, tz, 8, 110, 0.35, 5, c, 120);
                flashAt(tx, 30, tz, c, 14000, 0.2);
                break;
              case 'dreadnought':
                var sd2 = (Math.random() < 0.5 ? 1 : -1) * 6;
                addBolt(x + ux * 14 - uz * sd2, sy - 2, z + uz * 14 + ux * sd2, tx, ty, tz, 0.09, 1.6, 28, c);
                break;
              case 'nexus':
                addBolt(x, 78, z, tx, ty, tz, 0.12, 3.4, 44, [c[0] * 1.3, c[1] * 1.3, c[2] * 1.3]);
                burst(tx, ty, tz, 4, 70, 0.25, 5, c, 100);
                break;
              case 'turret':
                var mz = fwd ? 50 : 40, mh = fwd ? 44 : 27;          // muzzle: how far out, how high
                addBolt(x + ux * mz, mh, z + uz * mz, tx, ty, tz, 0.1, fwd ? 3.2 : 2.8, 32, [c[0] * 1.2, c[1] * 1.2, c[2] * 1.2]);
                emit(x + ux * (mz + 2), mh, z + uz * (mz + 2), 0, 0, 0, 0.07, fwd ? 23 : 19, c[0], c[1], c[2], 0, 0);
                break;
            }
            break;
          case 'splash':
            x = vx(e.x); z = e.y;
            if (e.k === 'mortar') { explode(x, 4, z, 1.5, C_HOT); addRing(x, z, 8, e.r * 1.1, 0.45, [1.5, 0.7, 0.2]); flashAt(x, 30, z, C_HOT, 16000, 0.25); addDecal(x, z, e.r * 0.8, 22); }
            else if (e.k === 'juggernaut') { explode(x, 6, z, 0.9, C_HOT); }
            else if (e.k === 'turret') { addRing(x, z, 4, e.r, 0.3, teamC(e.o)); burst(x, 8, z, 5, 70, 0.3, 5, teamC(e.o), 120); }
            break;
          case 'boom':
            x = vx(e.x); z = e.y;
            explode(x, 8, z, 1.7, teamC(e.o)); addRing(x, z, 8, 66, 0.4, [1.6, 0.75, 0.2]); addBall(x, 10, z, 6, 30, 0.28, [1.4, 0.6, 0.15]);
            addDecal(x, z, 40, 24);
            break;
          case 'die':
            x = vx(e.x); z = e.y;
            var big = U[e.k].r > 14, hy = heightOf(e.k), mid = U[e.k].r > 9;
            explode(x, hy, z, big ? 2.6 : (mid ? 1.1 : 0.75), teamC(e.o));
            if (big) { shake = Math.max(shake, 4); burst(x, hy, z, 16, 200, 1.0, 6, teamC(e.o), 260); }
            if (e.k !== 'burster') {
              debris(x, hy, z, big ? 9 : (mid ? 4 : 2), big ? 130 : 90, sideOf(e.o), big ? 6.5 : (mid ? 4 : 2.8));
              if (!M.UNIT_INFO[e.k].fly) addDecal(x, z, big ? 44 : (mid ? 22 : 13), big ? 30 : 18);
            }
            if (e.o !== viewer && session.me >= 0 && e.n >= 3 && floats.length < 40) floats.push({ x: e.x, y: e.y, h: hy + 20, text: '+' + e.n, t: 0, life: 0.9, size: 13 });
            states.delete(e.id);
            break;
          case 'heal':
            addBolt(vx(e.x), 15, e.y, vx(e.tx), 14, e.ty, 0.22, 1.5, 0, C_HEAL, { beam: true });
            emit(vx(e.tx) + (Math.random() - 0.5) * 12, 6, e.ty + (Math.random() - 0.5) * 12, 0, 40, 0, 0.5, 5, 0.4, 2.6, 1.1, 0, 0.5);
            break;
          case 'nuke':
            x = vx(e.x); z = e.y;
            addBall(x, 30, z, 30, D.NUKE.radius * 0.9, 0.7, [3.5, 2.6, 1.4]);
            addBall(x, 30, z, 10, D.NUKE.radius * 0.5, 1.1, [3.5, 1.4, 0.4]);
            addRing(x, z, 20, D.NUKE.radius * 1.25, 0.7, [3.5, 3.0, 2.2], 3);
            addRing(x, z, 10, D.NUKE.radius, 1.0, C_HOT, 3);
            addRing(x, z, 10, D.NUKE.radius * 0.7, 1.4, C_FIRE, 3);
            addRing(x, z, 60, D.NUKE.radius * 2.1, 1.5, [0.9, 0.8, 0.7], 3);
            burst(x, 20, z, 150, 520, 1.5, 12, C_HOT, 240, 120);
            burst(x, 20, z, 60, 200, 2.2, 26, C_FIRE, -20, 60);
            smoke(x, 20, z, 46, D.NUKE.radius * 0.9, 4.6, 78, 0.24, 60);
            smoke(x, 80, z, 16, 40, 5.4, 96, 0.2, 110);
            addDecal(x, z, D.NUKE.radius * 1.05, 70);
            debris(x, 10, z, 14, 260, e.o === viewer ? 1 : 0, 6);
            flashAt(x, 160, z, [3.5, 2.6, 1.6], 900000, 0.9);
            shake = 18; screenFlash = 1;
            break;
          case 'income':
            if (e.o === viewer && session.me >= 0) {
              var nxs = S.nexusOf(session.state, e.o);
              floats.push({ x: nxs.x, y: nxs.y, h: 170, text: '+' + e.n, t: 0, life: 1.6, size: 26 });
              addRing(vx(nxs.x), nxs.y, 60, 150, 0.8, [0.9, 0.62, 0.16], 4);
            }
            break;
          case 'place':
            c = D.cellCenter(e.o, e.c, e.r);
            addRing(vx(c.x), c.y, 10, 44, 0.35, teamC(e.o));
            break;
          case 'built':
            var bc = e.i % D.GRID.cols, br = (e.i - bc) / D.GRID.cols;
            c = D.cellCenter(e.o, bc, br);
            addRing(vx(c.x), c.y, 10, 52, 0.5, teamC(e.o));
            burst(vx(c.x), 14, c.y, 14, 90, 0.6, 5, teamC(e.o), 80, 60);
            break;
          case 'wave':
            var wc = e.i % D.GRID.cols, wr = (e.i - wc) / D.GRID.cols;
            c = D.cellCenter(e.o, wc, wr);
            addRing(vx(c.x), c.y, 22, 38, 0.3, teamC(e.o), 10);
            break;
          case 'upgrade':
            addRing(vx(e.x), e.y, 10, 60, 0.6, C_GOLD); burst(vx(e.x), 20, e.y, 20, 100, 0.8, 5, C_GOLD, 60, 80);
            break;
          case 'sell':
            c = D.cellCenter(e.o, e.c, e.r);
            burst(vx(c.x), 10, c.y, 16, 110, 0.6, 5, C_WHITE, 200, 40);
            smoke(vx(c.x), 8, c.y, 5, 30, 1.2, 20, 0.5);
            break;
          case 'turretDown':
            x = vx(e.x); z = e.y;
            explode(x, 20, z, 3.2, teamC(e.o)); addRing(x, z, 10, 110, 0.7, C_HOT); shake = Math.max(shake, 7);
            debris(x, 20, z, 10, 150, sideOf(e.o), 7); smoke(x, 20, z, 8, 40, 3, 40, 0.18, 40);
            if (e.f) {                                 // a forward turret does not come back
              explode(x, 40, z, 4.4, C_HOT); addRing(x, z, 14, 170, 0.9, teamC(e.o), 6); debris(x, 34, z, 14, 210, sideOf(e.o), 9);
              addDecal(x, z, 90, 120); flashAt(x, 70, z, C_HOT, 90000, 0.5); shake = Math.max(shake, 12);
            }
            break;
          case 'end':
            if (e.w === 0 || e.w === 1) {
              var n = nexus[sideOf(1 - e.w)];
              n.dead = true; n.deathT = time;
              shake = 24;
              outro = { x: n.x, t: 0 };
            }
            break;
        }
      }
    }

    // --------------------------------------------------------------- frame
    function pool(x, z, r, side, k) {
      if (nPools >= MAXG) return;
      pos.set(x, 0.7, z); quat.identity(); scl.set(r, 1, r); mtx.compose(pos, quat, scl);
      pools.setMatrixAt(nPools, mtx);
      col.copy(POOL[side]).multiplyScalar(k); pools.setColorAt(nPools, col);
      nPools++;
    }

    function drawUnits(st, dt) {
      var units = st.units, k = 1 - Math.exp(-dt * 16), kr = 1 - Math.exp(-dt * 9);
      var poolK = lerp(1.0, 0.8, look.ni);
      hpList.length = 0;
      for (var i = 0; i < units.length; i++) {
        var u = units[i], def = U[u.k], inf = M.UNIT_INFO[u.k];
        var X = vx(u.x), s = states.get(u.id);
        if (!s) {
          s = { vx: X, y: u.y, yaw: dirOf(u.o) > 0 ? 0 : Math.PI, born: time, aim: 0, aimT: -9, recoil: 0, roll: 0, bank: 0, seen: frameNo };
          states.set(u.id, s);
        }
        var ox = s.vx, oz = s.y;
        s.vx += (X - s.vx) * k; s.y += (u.y - s.y) * k; s.seen = frameNo;
        var mvx = s.vx - ox, mvz = s.y - oz, sp = dt > 0 ? Math.sqrt(mvx * mvx + mvz * mvz) / dt : 0;
        var want = s.yaw;
        if (time - s.aimT < 0.8) want = s.aim;
        else if (sp > 10) want = Math.atan2(-mvz, mvx);
        var ny = angLerp(s.yaw, want, kr);
        var turn = ny - s.yaw;
        s.yaw = ny;
        var y = inf.ground || 0, bank = 0, pitch = 0;
        if (inf.fly) {
          y = inf.fly + Math.sin(time * 1.7 + u.id) * 3;
          s.bank += (Math.max(-0.6, Math.min(0.6, -turn / Math.max(dt, 0.001) * 0.25)) - s.bank) * kr;
          bank = s.bank + Math.sin(time * 0.9 + u.id * 1.3) * 0.05;
        } else if (inf.hover) {
          y += Math.sin(time * 3 + u.id) * inf.hover;
        } else if (inf.roll) {
          s.roll -= sp * dt / 9;
          pitch = s.roll;
        } else if (sp > 10 && def.r < 13 && u.k !== 'scorcher' && u.k !== 'mortar') {
          y += Math.abs(Math.sin(time * 9 + u.id)) * 1.5;      // walking bob
          bank = Math.sin(time * 9 + u.id) * 0.05;
        }
        if (s.recoil > 0) s.recoil = Math.max(0, s.recoil - dt * 7);
        var rc = s.recoil * (def.r > 14 ? 3 : 1.6);
        var grow = Math.min(1, 0.25 + (time - s.born) * 3) * (def.r > 14 ? 1.05 : 1.18);   // drawn slightly oversize so small units read at full zoom-out
        eul.set(bank, s.yaw, pitch, 'YZX'); quat.setFromEuler(eul);
        pos.set(s.vx - Math.cos(s.yaw) * rc, y, s.y + Math.sin(s.yaw) * rc);
        scl.set(grow, grow, grow);
        mtx.compose(pos, quat, scl);
        put(unitPairs[u.k][sideOf(u.o)], mtx);
        pool(s.vx, s.y, def.r * (inf.fly ? 1.5 : 2.1) + 6, sideOf(u.o), inf.fly ? poolK * 0.55 : poolK);
        var full = D.unitOf(st.players[u.o], u.k).hp;       // upgrades can raise it
        if (u.hp < full) hpList.push(s.vx, y + inf.h + 7, s.y, u.hp / full, def.r);
        // on fire, or slowed
        if (u.bn > 0 && (frameNo + u.id) % 3 === 0 && pN < MAXP - 400) {
          emit(s.vx + (Math.random() - 0.5) * def.r * 1.4, y + inf.h * 0.5, s.y + (Math.random() - 0.5) * def.r * 1.4, 0, 30, 0, 0.42, 7, C_FIRE[0], C_FIRE[1], C_FIRE[2], -24, 1, 0.5);
        }
        if (u.sl > 0 && (frameNo + u.id) % 5 === 0 && pN < MAXP - 400) {
          emit(s.vx + (Math.random() - 0.5) * def.r * 2, y + inf.h * 0.7, s.y + (Math.random() - 0.5) * def.r * 2, 0, -14, 0, 0.5, 4, 0.5, 1.7, 3.2, 0, 1);
        }
        // engines, dust
        if (inf.fly && (frameNo + u.id) % 3 === 0 && pN < MAXP - 400) {
          var back = u.k === 'dreadnought' ? 27 : 14;
          emit(s.vx - Math.cos(s.yaw) * back, y - 1, s.y + Math.sin(s.yaw) * back, 0, -6, 0, 0.28, u.k === 'dreadnought' ? 8 : 5, 3.0, 1.3, 0.3, 0, 0);
        } else if (sp > 22 && (u.k === 'juggernaut' || u.k === 'mortar' || u.k === 'scorcher') && (frameNo + u.id) % 7 === 0 && pN < MAXP - 600) {
          var bk = u.k === 'juggernaut' ? 24 : 13;
          emit(s.vx - Math.cos(s.yaw) * bk + (Math.random() - 0.5) * 10, 3, s.y + Math.sin(s.yaw) * bk + (Math.random() - 0.5) * 10, 0, 10, 0, 1.1, u.k === 'juggernaut' ? 15 : 9, 0.62, 0.54, 0.44, -3, 0.8, 1.6, 1);
        }
      }
    }

    function drawBases(st, ui, dt) {
      var G = D.GRID, nBars = 0, nPlots = 0;
      var meIdx = session.me;
      var placingPlot = meIdx >= 0 && ui.placing && ui.placing !== 'turret' && ui.placing !== 'strike';
      for (var o = 0; o < 2; o++) {
        var p = st.players[o], side = sideOf(o), tg = M.TEAM[side].glow;
        for (var i = 0; i < D.GRID_CELLS; i++) {
          var c = i % G.cols, r = (i - c) / G.cols, cc = D.cellCenter(o, c, r), X = vx(cc.x), Z = cc.y;
          var b = p.grid[i];
          if (!b) {
            if (placingPlot && o === meIdx && nPlots < 46) {
              mtx.makeTranslation(X, 2.5, Z); plotMesh.setMatrixAt(nPlots, mtx);
              var pulse = 0.07 + 0.04 * Math.sin(time * 4 + c * 0.6 + r * 0.4);
              col.setRGB(tg[0] * pulse, tg[1] * pulse, tg[2] * pulse); plotMesh.setColorAt(nPlots, col); nPlots++;
            }
            continue;
          }
          var prog = b.build > 0 ? 1 - b.build / D.BUILD_TICKS : 1;
          var sy = 0.12 + 0.88 * prog;
          quat.identity(); pos.set(X, 1.4, Z); scl.set(1, sy, 1); mtx.compose(pos, quat, scl);
          if (b.u === 'reactor') {
            put(reactorPairs[side], mtx);
            if (b.build === 0) {
              eul.set(0, time * 0.9 + i, 0); quat.setFromEuler(eul);
              pos.set(X, 47 + Math.sin(time * 1.6 + i) * 2.4, Z); scl.set(1, 1, 1); mtx.compose(pos, quat, scl); put(corePair, mtx);
              for (var l = 0; l < b.lvl; l++) {
                var a = time * 1.3 + l * TAU / b.lvl + i;
                eul.set(0, -a, 0); quat.setFromEuler(eul);
                pos.set(X + Math.cos(a) * 21, 47 + Math.sin(time * 2 + l) * 3, Z + Math.sin(a) * 21); mtx.compose(pos, quat, scl); put(pipPair, mtx);
              }
            }
          } else {
            put(foundryPairs[side], mtx);
            var def = U[b.u], inf = M.UNIT_INFO[b.u];
            if (b.build === 0) {
              var ds = def.r > 14 ? 0.62 : (b.u === 'lancer' || b.u === 'railgun' || b.u === 'mortar' ? 0.8 : 1);
              eul.set(0, time * 0.5 + i * 0.7, 0); quat.setFromEuler(eul);
              pos.set(X, (inf.fly ? 23.4 : (b.u === 'burster' ? 20.4 : 11)) + Math.sin(time * 1.5 + i) * 1.2, Z); scl.set(ds, ds, ds);
              mtx.compose(pos, quat, scl); put(unitPairs[b.u][side], mtx);
              // wave timer
              var frac = (st.tick % def.periodTicks) / def.periodTicks;
              quat.identity(); pos.set(X - 26, 3.4, Z + 33.5); scl.set(Math.max(0.5, 52 * frac), 1, 1); mtx.compose(pos, quat, scl);
              bars.setMatrixAt(nBars, mtx);
              var hot = frac > 0.92 ? 2 : 1;
              col.setRGB(tg[0] * 0.8 * hot, tg[1] * 0.8 * hot, tg[2] * 0.8 * hot); bars.setColorAt(nBars, col); nBars++;
            }
          }
          if (b.build > 0) {
            if ((frameNo + i) % 3 === 0) emit(X + (Math.random() - 0.5) * 50, 2 + Math.random() * 20 * prog, Z + (Math.random() - 0.5) * 50, 0, 50, 0, 0.5, 4, tg[0], tg[1], tg[2], 0, 0.4);
            quat.identity(); pos.set(X - 26, 3.4, Z + 33.5); scl.set(Math.max(0.5, 52 * prog), 1, 1); mtx.compose(pos, quat, scl);
            bars.setMatrixAt(nBars, mtx); col.setRGB(2.2, 2.3, 2.6); bars.setColorAt(nBars, col); nBars++;
          }
        }
        // turrets
        for (var pd = 0; pd < 2; pd++) {
          var ts = S.turretOf(st, o, pd), tv = turrets[side * 2 + pd];
          tv.g.visible = ts.lvl > 0;
          if (ts.lvl > 0) {
            var tp = ts.build > 0 ? 1 - ts.build / D.BUILD_TICKS : 1;
            tv.g.scale.set(1, 0.15 + 0.85 * tp, 1);
            tv.h1.visible = ts.lvl === 1; tv.h2.visible = ts.lvl >= 2;
            var wantYaw = time - tv.aimT < 1.5 ? tv.aim : (side === 0 ? 0 : Math.PI) + Math.sin(time * 0.5 + pd * 2) * 0.5;
            tv.yaw = angLerp(tv.yaw, wantYaw, 1 - Math.exp(-dt * 8));
            tv.h1.rotation.y = tv.h2.rotation.y = tv.yaw;
            hpList.push(tv.x, 62, tv.z, ts.hp / ts.maxHp, -30);
            if (ts.hp < ts.maxHp * 0.45 && frameNo % 6 === 0) smoke(tv.x, 30, tv.z, 1, 8, 1.6, 16, 0.14, 40);
          }
        }
        // forward turret: its gun while it stands, the rubble once it has fallen
        var fs = S.frontOf(st, o), fv = fronts[side], fup = fs.lvl > 0;
        fv.base.visible = fv.head.visible = fup; fv.wreck.visible = !fup;
        if (fup) {
          var fYaw = time - fv.aimT < 1.5 ? fv.aim : (side === 0 ? 0 : Math.PI) + Math.sin(time * 0.4 + side * 2) * 0.9;
          fv.yaw = angLerp(fv.yaw, fYaw, 1 - Math.exp(-dt * 8));
          fv.head.rotation.y = fv.yaw;
          hpList.push(fv.x, 84, fv.z, fs.hp / fs.maxHp, -36);
          if (fs.hp < fs.maxHp * 0.45 && frameNo % 6 === 0) smoke(fv.x, 46, fv.z, 1, 8, 1.6, 16, 0.14, 40);
        } else if (frameNo % 10 === 0) smoke(fv.x + (Math.random() - 0.5) * 30, 12, fv.z + (Math.random() - 0.5) * 30, 1, 8, 2.6, 22, 0.12, 40);
        // nexus
        var ns = S.nexusOf(st, o), nv = nexus[side];
        if (ns.hp < nv.lastHp - 0.5) nv.flash = 0.12;
        nv.lastHp = ns.hp;
        if (nv.flash > 0) nv.flash -= dt;
        if (!nv.dead) {
          var hurt = 1 - Math.max(0, ns.hp) / ns.maxHp;
          var pul = 1 + 0.08 * Math.sin(time * (2 + hurt * 6) + o) + (nv.flash > 0 ? 0.5 : 0);
          nv.core.rotation.y = time * 0.7; nv.core.position.y = 80 + Math.sin(time * 1.3 + o) * 4; nv.core.scale.setScalar(pul);
          nv.r1.rotation.set(Math.sin(time * 0.6) * 0.5, time * 0.8, 0.35);
          nv.r2.rotation.set(0.6, -time * 1.1, Math.cos(time * 0.5) * 0.5);
          nv.r1.position.y = nv.r2.position.y = nv.core.position.y;
          nv.beam.material.opacity = (0.2 + 0.07 * Math.sin(time * 3 + o) + (nv.flash > 0 ? 0.3 : 0)) * lerp(0.5, 1, look.ni);
          nv.light.intensity = 9000 * pul * nexusLightK;
          if (hurt > 0.5 && frameNo % 4 === 0) smoke(nv.x + (Math.random() - 0.5) * 100, 30 + Math.random() * 50, D.NEXUS.y + (Math.random() - 0.5) * 100, 1, 10, 2.2, 30, 0.13, 46);
          if (hurt > 0.75 && frameNo % 9 === 0) burst(nv.x + (Math.random() - 0.5) * 90, 30 + Math.random() * 40, D.NEXUS.y + (Math.random() - 0.5) * 90, 4, 80, 0.5, 5, C_HOT, 160);
          hpList.push(nv.x, 196, D.NEXUS.y, ns.hp / ns.maxHp, -80);
        } else {
          var age = time - nv.deathT;
          if (nv.core.visible) {
            if (age < 1.0) {
              nv.core.scale.setScalar(1 + age * 2.5);
              if (frameNo % 2 === 0) explode(nv.x + (Math.random() - 0.5) * 130, 20 + Math.random() * 80, D.NEXUS.y + (Math.random() - 0.5) * 130, 2 + Math.random() * 2, M.TEAM[side].glow);
            } else {
              nv.base.visible = nv.core.visible = nv.r1.visible = nv.r2.visible = nv.beam.visible = false; nv.wreck.visible = true; nv.light.intensity = 0;
              addBall(nv.x, 60, D.NEXUS.y, 40, 300, 0.9, [3.6, 2.8, 1.8]);
              addRing(nv.x, D.NEXUS.y, 30, 420, 1.1, [3.4, 3.0, 2.4], 4); addRing(nv.x, D.NEXUS.y, 20, 300, 1.5, M.TEAM[side].glow, 4);
              burst(nv.x, 50, D.NEXUS.y, 220, 620, 2.0, 14, M.TEAM[side].glow, 260, 160);
              burst(nv.x, 50, D.NEXUS.y, 120, 380, 1.6, 16, C_HOT, 200, 120);
              smoke(nv.x, 40, D.NEXUS.y, 40, 190, 5, 90, 0.2, 70);
              debris(nv.x, 50, D.NEXUS.y, 34, 300, side, 11);
              addDecal(nv.x, D.NEXUS.y, 250, 200);
              flashAt(nv.x, 160, D.NEXUS.y, [3.5, 2.8, 2.0], 1200000, 1.2);
              shake = 30; screenFlash = 1.2;
            }
          } else if (frameNo % 4 === 0) {
            smoke(nv.x + (Math.random() - 0.5) * 120, 14, D.NEXUS.y + (Math.random() - 0.5) * 120, 1, 14, 3.4, 44, 0.14, 44);
          }
        }
      }

      // placement / selection markers
      selRing.visible = false; rangeCircle.visible = false; aimCircle.visible = false; aimDisc.visible = false;
      if (meIdx >= 0) {
        var me = st.players[meIdx], pend = session.pendingCommands(), tgm = M.TEAM[0].glow, j, cc2;
        for (j = 0; j < pend.length && nPlots < 47; j++) {
          if (pend[j].t !== 'b') continue;
          cc2 = D.cellCenter(meIdx, pend[j].c, pend[j].r);
          mtx.makeTranslation(vx(cc2.x), 2.7, cc2.y); plotMesh.setMatrixAt(nPlots, mtx);
          col.setRGB(tgm[0] * 0.3, tgm[1] * 0.3, tgm[2] * 0.3); plotMesh.setColorAt(nPlots, col); nPlots++;
        }
        if (ui.selected) {
          var sx, sz, sr;
          if (ui.selected.pad !== undefined) {
            var tt = S.turretOf(st, meIdx, ui.selected.pad); sx = vx(tt.x); sz = tt.y; sr = 46;
            if (tt.lvl > 0) { rangeCircle.visible = true; rangeCircle.position.set(sx, 3, sz); rangeCircle.scale.setScalar(D.TURRET.levels[tt.lvl - 1].range + tt.r); }
          } else { cc2 = D.cellCenter(meIdx, ui.selected.c, ui.selected.r); sx = vx(cc2.x); sz = cc2.y; sr = 46; }
          selRing.visible = true; selRing.position.set(sx, 3.6, sz); selRing.scale.setScalar(sr); selRing.rotation.y = time * 1.6;
        }
        if (ui.placing && ui.mouse) {
          if (ui.placing === 'strike') {
            aimCircle.visible = aimDisc.visible = true;
            aimCircle.position.set(vx(ui.mouse.x), 3.4, ui.mouse.y); aimCircle.scale.setScalar(D.NUKE.radius);
            aimDisc.position.copy(aimCircle.position); aimDisc.scale.setScalar(D.NUKE.radius);
          } else if (ui.placing === 'turret') {
            var pad = padAt(meIdx, ui.mouse.x, ui.mouse.y);
            if (pad >= 0) {
              var tp2 = S.turretOf(st, meIdx, pad);
              rangeCircle.visible = true; rangeCircle.position.set(vx(tp2.x), 3, tp2.y); rangeCircle.scale.setScalar(D.TURRET.levels[0].range + tp2.r);
              selRing.visible = true; selRing.position.set(vx(tp2.x), 3.6, tp2.y); selRing.scale.setScalar(46); selRing.rotation.y = time * 1.6;
            }
          } else {
            var cell = cellAt(meIdx, ui.mouse.x, ui.mouse.y);
            if (cell && nPlots < 48) {
              var free = !me.grid[D.cellIndex(cell.c, cell.r)];
              for (j = 0; j < pend.length; j++) if (pend[j].t === 'b' && pend[j].c === cell.c && pend[j].r === cell.r) free = false;
              cc2 = D.cellCenter(meIdx, cell.c, cell.r);
              mtx.makeTranslation(vx(cc2.x), 2.9, cc2.y); plotMesh.setMatrixAt(nPlots, mtx);
              if (free) col.setRGB(0.2, 0.95, 0.42); else col.setRGB(1.1, 0.14, 0.17);
              plotMesh.setColorAt(nPlots, col); nPlots++;
              if (free) {
                var gk = ui.placing, ginf = M.UNIT_INFO[gk];
                if (gk === 'reactor') {
                  eul.set(0, time * 1.2, 0); quat.setFromEuler(eul); pos.set(vx(cc2.x), 30 + Math.sin(time * 3) * 2, cc2.y); scl.set(1, 1, 1); mtx.compose(pos, quat, scl); put(corePair, mtx);
                } else if (ginf) {
                  var gs = U[gk].r > 14 ? 0.62 : 0.9;
                  eul.set(0, time * 1.2, 0); quat.setFromEuler(eul);
                  pos.set(vx(cc2.x), (ginf.fly ? 24 : (gk === 'burster' ? 20 : 8)) + Math.sin(time * 3) * 2, cc2.y); scl.set(gs, gs, gs); mtx.compose(pos, quat, scl);
                  put(unitPairs[gk][0], mtx);
                }
              }
            }
          }
        }
      }
      plotMesh.count = nPlots; plotMesh.instanceMatrix.needsUpdate = true; if (plotMesh.instanceColor) plotMesh.instanceColor.needsUpdate = true;
      bars.count = nBars; bars.instanceMatrix.needsUpdate = true; if (bars.instanceColor) bars.instanceColor.needsUpdate = true;

      // incoming orbital strikes
      for (var n = 0; n < strikeMarks.length; n++) {
        var mk = strikeMarks[n], nk = st.nukes[n];
        mk.g.visible = !!nk;
        if (!nk) continue;
        var a2 = 1 - nk.t / D.NUKE.delayTicks;
        mk.g.position.set(vx(nk.x), 3, nk.y);
        mk.ring.rotation.y = time * 0.6;
        mk.disc.scale.setScalar(Math.max(1, D.NUKE.radius * a2));
        mk.disc.material.opacity = 0.14 + 0.32 * a2;
        var top = 1900 * (1 - a2);
        mk.beam.scale.set(1 + a2 * 2.4, 520, 1 + a2 * 2.4); mk.beam.position.y = top + 260;
        if (frameNo % 2 === 0) emit(vx(nk.x), top, nk.y, 0, 0, 0, 0.4, 34, 3.4, 2.4, 1.0, 0, 0);
      }
    }

    function drawFx(dt) {
      var keep = 0, i, f, a, n = 0;
      for (i = 0; i < bolts.length; i++) {
        f = bolts[i]; f.t += dt;
        if (f.t >= f.life) continue;
        bolts[keep++] = f;
        a = f.t / f.life;
        var dx = f.ex - f.sx, dy = f.ey - f.sy, dz = f.ez - f.sz, len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        if (f.beam) {
          pos.set(f.sx + dx * 0.5, f.sy + dy * 0.5, f.sz + dz * 0.5);
          dirv.set(dx / len, dy / len, dz / len); quat.setFromUnitVectors(X_AXIS, dirv);
          var wv = f.w * (1 - a);
          scl.set(len, wv, wv); col.setRGB(f.c[0] * (1 - a * 0.5), f.c[1] * (1 - a * 0.5), f.c[2] * (1 - a * 0.5));
        } else {
          var px = f.sx + dx * a, py = f.sy + dy * a + Math.sin(a * Math.PI) * f.arc, pz = f.sz + dz * a;
          var vy = dy + Math.cos(a * Math.PI) * Math.PI * f.arc, vl = Math.sqrt(dx * dx + vy * vy + dz * dz) || 1;
          dirv.set(dx / vl, vy / vl, dz / vl); quat.setFromUnitVectors(X_AXIS, dirv);
          pos.set(px, py, pz); scl.set(Math.min(f.len, len * 0.8), f.w, f.w); col.setRGB(f.c[0], f.c[1], f.c[2]);
          if (f.trail) {
            emit(px, py, pz, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 0.35, f.w * 2.4, f.trail[0], f.trail[1], f.trail[2], 0, 0.5);
            if (f.arc > 100 && frameNo % 2 === 0) emit(px, py, pz, 0, 4, 0, 0.9, f.w * 3.2, 0.3, 0.28, 0.27, -2, 0.6, 1.2, 1);
          }
        }
        if (n < MAXB) { mtx.compose(pos, quat, scl); boltMesh.setMatrixAt(n, mtx); boltMesh.setColorAt(n, col); n++; }
      }
      bolts.length = keep;
      boltMesh.count = n; boltMesh.instanceMatrix.needsUpdate = true; if (boltMesh.instanceColor) boltMesh.instanceColor.needsUpdate = true;

      keep = 0; n = 0; quat.identity();
      for (i = 0; i < rings.length; i++) {
        f = rings[i]; f.t += dt;
        if (f.t >= f.life) continue;
        rings[keep++] = f;
        a = f.t / f.life;
        var rr2 = f.r0 + (f.r1 - f.r0) * (1 - (1 - a) * (1 - a)), fade = (1 - a) * (1 - a);
        pos.set(f.x, f.y, f.z); scl.set(rr2, 1, rr2); mtx.compose(pos, quat, scl);
        ringMesh.setMatrixAt(n, mtx); col.setRGB(f.c[0] * fade, f.c[1] * fade, f.c[2] * fade); ringMesh.setColorAt(n, col); n++;
      }
      rings.length = keep;
      ringMesh.count = n; ringMesh.instanceMatrix.needsUpdate = true; if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

      keep = 0; n = 0;
      for (i = 0; i < balls.length; i++) {
        f = balls[i]; f.t += dt;
        if (f.t >= f.life) continue;
        balls[keep++] = f;
        a = f.t / f.life;
        var br = f.r0 + (f.r1 - f.r0) * (1 - (1 - a) * (1 - a) * (1 - a)), bf = (1 - a) * (1 - a) * 0.6;
        pos.set(f.x, f.y, f.z); scl.set(br, br * 0.8, br); mtx.compose(pos, quat, scl);
        ballMesh.setMatrixAt(n, mtx); col.setRGB(f.c[0] * bf, f.c[1] * bf, f.c[2] * bf); ballMesh.setColorAt(n, col); n++;
      }
      balls.length = keep;
      ballMesh.count = n; ballMesh.instanceMatrix.needsUpdate = true; if (ballMesh.instanceColor) ballMesh.instanceColor.needsUpdate = true;

      // scorch marks
      keep = 0; n = 0;
      for (i = 0; i < decals.length; i++) {
        f = decals[i]; f.t += dt;
        if (f.t >= f.life) continue;
        decals[keep++] = f;
        a = f.t / f.life;
        eul.set(0, f.rot, 0); quat.setFromEuler(eul);
        pos.set(f.x, 0.4 + n * 0.004, f.z); scl.set(f.r, 1, f.r); mtx.compose(pos, quat, scl);
        decalMesh.setMatrixAt(n, mtx);
        col.setRGB(Math.min(1, f.t * 6) * (1 - sstep(0.7, 1, a)), Math.exp(-f.t * 1.5), f.seed); decalMesh.setColorAt(n, col); n++;
      }
      decals.length = keep; quat.identity();
      decalMesh.count = n; decalMesh.instanceMatrix.needsUpdate = true; decalMesh.instanceColor.needsUpdate = true;

      // wreckage
      keep = 0; n = 0;
      for (i = 0; i < chunks.length; i++) {
        f = chunks[i]; f.t += dt;
        if (f.t >= f.life) continue;
        chunks[keep++] = f;
        f.vy -= 420 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        var floor = f.sy * 0.5;
        if (f.y < floor) { f.y = floor; f.vy *= -0.34; f.vx *= 0.55; f.vz *= 0.55; f.wx *= 0.5; f.wy *= 0.5; if (Math.abs(f.vy) < 26) { f.vy = 0; f.wx = f.wy = 0; } }
        f.rx += f.wx * dt; f.ry += f.wy * dt;
        var shrink = 1 - sstep(0.72, 1, f.t / f.life);
        eul.set(f.rx, f.ry, 0); quat.setFromEuler(eul);
        pos.set(f.x, f.y, f.z); scl.set(f.sx * shrink, f.sy * shrink, f.sz * shrink); mtx.compose(pos, quat, scl);
        chunkMesh.setMatrixAt(n, mtx); chunkMesh.setColorAt(n, f.c); n++;
      }
      chunks.length = keep; quat.identity();
      chunkMesh.count = n; chunkMesh.instanceMatrix.needsUpdate = true; if (chunkMesh.instanceColor) chunkMesh.instanceColor.needsUpdate = true;

      flashes.forEach(function (l) {
        var d = l.userData;
        if (d.t < d.life) { d.t += dt; var q = Math.max(0, 1 - d.t / d.life); l.intensity = d.peak * q * q; } else l.intensity = 0;
      });
      updateParticles(dt);
    }

    // drifting motes: fireflies once the light goes, embers in overtime
    function ambience(dt) {
      if (pN > MAXP - 900) return;
      if (look.ni > 0.3 && Math.random() < look.ni * 22 * dt) {
        var far = Math.random() < 0.6, fx = Math.random() * W, fz = far ? -80 + Math.random() * 130 : H - 50 + Math.random() * 130;
        emit(fx, 6 + Math.random() * 26, fz, (Math.random() - 0.5) * 18, (Math.random() - 0.3) * 10, (Math.random() - 0.5) * 18, 2.4 + Math.random() * 2, 3.2, 1.5, 2.2, 0.5, 0, 0.2);
      }
      if (look.blood > 0.05 && Math.random() < look.blood * 40 * dt) {
        emit(Math.random() * W, 2, 60 + Math.random() * (H - 120), 18 + Math.random() * 24, 26 + Math.random() * 34, (Math.random() - 0.5) * 20, 2.6 + Math.random() * 2, 3.4, 3.2, 0.9, 0.22, -6, 0.1);
      }
    }

    function roundRect(c, x, y, w, h, r) {
      c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r); c.lineTo(x + w, y + h - r);
      c.arcTo(x + w, y + h, x + w - r, y + h, r); c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r); c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
    }
    function drawOverlay(dt) {
      o2.clearRect(0, 0, cw, ch);
      if (mode !== 'game') return;
      var pxPerUnit = ch / (2 * cur.dist * tanHalf), i;
      for (i = 0; i < hpList.length; i += 5) {
        v3.set(hpList[i], hpList[i + 1], hpList[i + 2]).project(camera);
        if (v3.z > 1) continue;
        var sx = (v3.x * 0.5 + 0.5) * cw, sy = (-v3.y * 0.5 + 0.5) * ch, frac = Math.max(0, Math.min(1, hpList[i + 3])), r = hpList[i + 4];
        var w, h;
        if (r < 0) {
          w = Math.max(44, -r * 2 * pxPerUnit); h = r < -50 ? 8 : 5;
          var lft = hpList[i] < W / 2;
          o2.fillStyle = 'rgba(8,11,20,0.82)'; roundRect(o2, sx - w / 2 - 2, sy - 2, w + 4, h + 4, 3); o2.fill();
          o2.fillStyle = lft ? '#4cc2ff' : '#ff7448';
          if (frac > 0) { roundRect(o2, sx - w / 2, sy, Math.max(3, w * frac), h, 2); o2.fill(); }
          o2.fillStyle = 'rgba(255,255,255,0.3)'; o2.fillRect(sx - w / 2 + 1, sy, Math.max(0, w * frac - 2), 1.5);
        } else {
          w = Math.max(16, Math.min(70, r * 3 * pxPerUnit)); h = 3;
          o2.fillStyle = 'rgba(8,11,20,0.82)'; o2.fillRect(sx - w / 2 - 1, sy - 1, w + 2, h + 2);
          o2.fillStyle = frac > 0.5 ? '#86ff9f' : (frac > 0.25 ? '#ffd35a' : '#ff5d5d');
          o2.fillRect(sx - w / 2, sy, w * frac, h);
        }
      }
      var keep = 0;
      o2.textAlign = 'center'; o2.textBaseline = 'middle'; o2.lineJoin = 'round';
      for (i = 0; i < floats.length; i++) {
        var f = floats[i]; f.t += dt;
        if (f.t >= f.life) continue;
        floats[keep++] = f;
        var a = f.t / f.life, p = toScreen(f.x, f.y, f.h + a * 50), pop = 1 + 0.35 * Math.max(0, 1 - f.t * 5);
        o2.globalAlpha = a < 0.7 ? 1 : (1 - a) / 0.3;
        o2.font = '700 ' + Math.round(f.size * pop) + 'px "Chakra Petch", sans-serif';
        o2.strokeStyle = 'rgba(10,12,20,0.85)'; o2.lineWidth = f.size > 20 ? 5 : 3.5; o2.strokeText(f.text, p.x, p.y);
        o2.fillStyle = '#ffd15c'; o2.fillText(f.text, p.x, p.y);
      }
      floats.length = keep; o2.globalAlpha = 1;
    }

    var menuX = W / 2;
    function ease(t) { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (t * 6 - 15) + 10); }
    function frame(now, ui) {
      if (!session) return;
      var rawDt = lastNow ? now - lastNow : 16;
      var dt = Math.min(0.1, rawDt / 1000);
      lastNow = now; time += dt; frameNo++;
      watchPerf(rawDt);
      var st = session.state;

      // light for this moment of the match
      var mins = mode === 'menu' ? MENU_TIME : st.tick / D.TICK_RATE / 60;
      if (todOverride !== null) mins = todOverride;
      var blood = mode === 'menu' || todOverride !== null ? (todOverride !== null && todOverride > 12.4 ? 1 : 0) : sstep(D.OVERTIME.startTick, D.OVERTIME.startTick + 30 * D.TICK_RATE, st.tick);
      todNow = mins;
      applyLook(lookAt(mins, blood));

      // camera
      var sx = 0, sy = 0, camDist;
      if (shake > 0.2) { sx = (Math.random() - 0.5) * shake * 2; sy = (Math.random() - 0.5) * shake * 2; shake *= Math.pow(0.02, dt); } else shake = 0;
      if (mode === 'menu') {
        var sum = 0, cnt = 0;
        for (var i = 0; i < st.units.length; i += 3) { sum += st.units[i].x; cnt++; }
        var front = cnt ? sum / cnt : W / 2;
        menuX += (Math.max(700, Math.min(W - 700, front)) - menuX) * (1 - Math.exp(-dt * 0.5));
        camDist = 1220;
        var visW = 2 * camDist * tanHalf * camera.aspect;
        placeCamera(menuX - visW * (camera.aspect > 1.2 ? 0.16 : 0), H / 2 + 60, camDist, 0.185, Math.sin(time * 0.06) * 0.22 - 0.06, sx, sy, 85);
      } else {
        if (outro) {
          outro.t += dt;
          cam.dist = cam.fitDist * 0.6; cam.tx = W / 2 + (outro.x - W / 2) * 0.72; cam.tz = cam.fitTz - 40;
        }
        var kk = 1 - Math.exp(-dt * (outro ? 2.4 : 12));
        cur.tx += (cam.tx - cur.tx) * kk; cur.tz += (cam.tz - cur.tz) * kk; cur.dist += (cam.dist - cur.dist) * kk;
        var gp = cam.pitch, gy = 0, gd = cur.dist, gx = cur.tx, gz = cur.tz, ly = 0;
        if (introT < INTRO) {                         // fly in from behind your own base
          introT += dt;
          var e = ease(introT / INTRO);
          gp = lerp(0.3, cam.pitch, e); gy = lerp(-0.62, 0, e); gd = lerp(cam.fitDist * 0.36, cur.dist, e);
          gx = lerp(560, cur.tx, e); gz = lerp(H / 2 + 30, cur.tz, e); ly = lerp(90, 0, e);
        }
        camDist = gd;
        placeCamera(gx, gz, gd, gp, gy, sx, sy, ly);
      }
      scene.fog.near = camDist + (mode === 'menu' ? 900 : 700); scene.fog.far = camDist + (mode === 'menu' ? 7600 : 5600);
      waterU.fogNear.value = scene.fog.near; waterU.fogFar.value = scene.fog.far;
      sky.position.copy(camera.position);
      planet.position.copy(camera.position).addScaledVector(PLANET_DIR, 16000);
      skyU.uTime.value = time; waterU.uTime.value = time; groundU.uGTime.value = time;

      nPools = 0;
      drawUnits(st, dt);
      drawBases(st, ui, dt);
      for (var a = 0; a < allPairs.length; a++) flush(allPairs[a]);
      pools.count = nPools; pools.instanceMatrix.needsUpdate = true; if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
      ambience(dt);
      drawFx(dt);

      if (screenFlash > 0.01) screenFlash *= Math.pow(0.012, dt); else screenFlash = 0;
      if (gradePass) {
        var gu = gradePass.uniforms;
        gu.uFlash.value.set(screenFlash * 0.9, screenFlash * 0.72, screenFlash * 0.5);
        if (mode === 'menu') { gu.uBlur.value = 5.0 * gradePass.userData.blur; gu.uFocus.value.set(0.34, 0.15); }
        else {
          var bandC = 0.5 + (inset.bottom - inset.top) / (2 * ch);       // focus sits on the lane, not under the HUD
          gu.uBlur.value = 2.6 * gradePass.userData.blur * (introT < INTRO ? 1.8 : Math.max(0, (cur.dist / cam.fitDist - 0.45) / 0.55)); gu.uFocus.value.set(bandC, 0.31);
        }
        gu.uTint.value.set(1 + look.blood * 0.05, 1, 1);
      }
      if (composer) composer.render(dt); else renderer.render(scene, camera);
      drawOverlay(dt);

      if (frameNo % 240 === 0) states.forEach(function (v, id) { if (v.seen < frameNo - 2) states.delete(id); });
    }

    var api = {
      resize: resize, setSession: setSession, setMode: setMode, setInsets: setInsets, frame: frame, onEvents: onEvents,
      toWorld: toWorld, toScreen: toScreen, zoomAt: zoomAt, pan: pan,
      cellAt: cellAt, padAt: padAt,
      isZoomed: function () { return cam.dist < cam.fitDist - 1; },
      portrait: function (k) { return portraitCache[k] || null; },
      timeOfDay: function () { return { minutes: todNow, night: look.ni, blood: look.blood }; },
      debug: { cam: cam, scene: scene, renderer: renderer, tier: function () { return tier; }, setTod: function (v) { todOverride = v === null || v === undefined ? null : v; }, sun: sun }
    };
    applyLook(lookAt(MENU_TIME, 0));
    renderPortraits();
    resize(true);
    return api;
  }

  // ================================================================== API
  R.create = function (canvas) {
    if (T && M && !FORCE_2D) {
      try {
        live = create3d(canvas);
        R.is3d = true;
        document.documentElement.classList.add('gfx-3d');
        return live;
      } catch (e) {
        if (root.console) console.warn('3D renderer unavailable, using the flat renderer.', e);
        var old = document.getElementById('overlay');
        if (old) old.parentNode.removeChild(old);
        // a canvas that already handed out a WebGL context cannot give a 2D one: swap it
        var fresh = canvas.cloneNode(false);
        canvas.parentNode.replaceChild(fresh, canvas);
        canvas = fresh;
      }
    }
    var r2 = R2.create(canvas);
    r2.canvas = canvas;
    return r2;
  };

  // Card and tooltip pictures: a rendered portrait when 3D is running, a flat glyph otherwise.
  R.iconCanvas = function (key, size, color) {
    var src = live ? live.portrait(key) : null;
    if (!src) return R2.iconCanvas(key, size, color);
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var c = document.createElement('canvas');
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = size + 'px';
    var ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  };

  root.NXRender = R;
})(typeof self !== 'undefined' ? self : this);
