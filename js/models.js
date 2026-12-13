/* Nexus Clash — procedural 3D models.
   Every unit, building and structure is assembled here from simple solids,
   coloured per team, and merged into two meshes: a lit "body" and an
   unlit, over-bright "glow" layer that the bloom pass picks up.
   Models face +X, stand on Y = 0, and are sized in world units. */
(function (root) {
  'use strict';

  var T = root.THREE;
  if (!T) { root.NXModels = null; return; }
  var M = {};

  var PAL = {
    hull: 0x47506a, dark: 0x1d2233, trim: 0xa3aec4, white: 0xe2e8f2, brass: 0xc9a046,
    tank: 0xb9782b, deck: 0x2a3148, black: 0x0c0f18, pad: 0x262a36
  };
  // view teams: 0 = you (azure), 1 = opponent (ember)
  var TEAM = [
    { plate: 0x2e8ee0, plate2: 0x1c5f9e, glow: [0.30, 1.25, 2.9] },
    { plate: 0xe0532a, plate2: 0x9a3418, glow: [3.0, 0.72, 0.26] }
  ];
  var GLOW = { hot: [3.2, 1.35, 0.3], heal: [0.35, 2.8, 1.15], white: [2.3, 2.5, 2.8], gold: [3.0, 1.9, 0.45], dim: [0.62, 0.34, 1.7], spore: [2.6, 1.9, 0.5] };
  M.TEAM = TEAM; M.GLOW = GLOW; M.PAL = PAL;

  var tmpColor = new T.Color();
  var mat4 = new T.Matrix4(), quat = new T.Quaternion(), eul = new T.Euler(), pos = new T.Vector3(), scl = new T.Vector3();

  function Builder(team) { this.team = team; this.body = []; this.glow = []; }

  Builder.prototype.add = function (geo, x, y, z, o) {
    o = o || {};
    if (geo.index) geo = geo.toNonIndexed();
    geo.deleteAttribute('uv');
    eul.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YZX');
    quat.setFromEuler(eul);
    pos.set(x, y, z); scl.set(o.sx || 1, o.sy || 1, o.sz || 1);
    mat4.compose(pos, quat, scl);
    geo.applyMatrix4(mat4);
    var n = geo.attributes.position.count, col = new Float32Array(n * 3), r, g, b;
    if (o.g) {
      var gc = o.g === 'team' ? TEAM[this.team].glow : GLOW[o.g];
      var k = o.k || 1;
      r = gc[0] * k; g = gc[1] * k; b = gc[2] * k;
    } else {
      var c = o.c || 'hull';
      var hex = c === 'team' ? TEAM[this.team].plate : (c === 'team2' ? TEAM[this.team].plate2 : (typeof c === 'number' ? c : PAL[c]));
      tmpColor.setHex(hex);
      r = tmpColor.r; g = tmpColor.g; b = tmpColor.b;
    }
    for (var i = 0; i < n; i++) { col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b; }
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    (o.g ? this.glow : this.body).push(geo);
    return this;
  };
  Builder.prototype.box = function (w, h, d, x, y, z, o) { return this.add(new T.BoxGeometry(w, h, d), x, y, z, o); };
  // cylinder / cone; o.axis 'x' or 'z' lays it down (default upright)
  Builder.prototype.cyl = function (rTop, rBot, h, seg, x, y, z, o) {
    var g = new T.CylinderGeometry(rTop, rBot, h, seg);
    if (o && o.axis === 'x') g.rotateZ(-Math.PI / 2);
    else if (o && o.axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(g, x, y, z, o);
  };
  Builder.prototype.ball = function (r, x, y, z, o) { return this.add(new T.IcosahedronGeometry(r, (o && o.detail) || 1), x, y, z, o); };
  Builder.prototype.octa = function (r, x, y, z, o) { return this.add(new T.OctahedronGeometry(r, 0), x, y, z, o); };
  Builder.prototype.torus = function (R, r, x, y, z, o) {
    var g = new T.TorusGeometry(R, r, (o && o.tube) || 6, (o && o.seg) || 20);
    if (!o || !o.upright) g.rotateX(Math.PI / 2);        // lies flat by default
    return this.add(g, x, y, z, o);
  };
  Builder.prototype.build = function () {
    var out = { body: null, glow: null };
    if (this.body.length) out.body = T.mergeGeometries(this.body, false);
    if (this.glow.length) out.glow = T.mergeGeometries(this.glow, false);
    this.body.forEach(function (g) { g.dispose(); }); this.glow.forEach(function (g) { g.dispose(); });
    return out;
  };
  M.Builder = Builder;

  var SIDES = [-1, 1];

  // ================================================================= units
  var UNITS = {};

  UNITS.trooper = function (b) {           // light bipedal rifle mech
    SIDES.forEach(function (s) {
      b.box(4, 9, 4.6, 0, 4.5, s * 3.6, { c: 'dark' });
      b.box(7, 2.4, 5, 1.2, 1.2, s * 3.6);
      b.box(4.8, 3.4, 3.8, 0.4, 20.4, s * 7.3, { c: 'trim' });
      b.box(3.2, 7.4, 3.2, 0.8, 15.4, s * 7.6);
    });
    b.box(7, 4, 9.6, 0, 10.8, 0);
    b.box(8.6, 8.6, 10.6, 0.6, 16.8, 0, { c: 'team' });
    b.box(2, 5, 8, 4.8, 17.2, 0, { c: 'trim', rz: -0.16 });
    b.box(5.2, 4.6, 6, 1.6, 23.4, 0);
    b.box(0.9, 1.6, 5, 4.3, 23.7, 0, { g: 'team' });
    b.box(4.2, 7, 7.6, -5.6, 17.4, 0, { c: 'dark' });
    b.box(1, 1.2, 4, -7.9, 18.6, 0, { g: 'team', k: 0.7 });
    b.cyl(0.35, 0.35, 8, 4, -6.4, 25, -2.6, { c: 'trim' });
    b.box(15, 2.2, 2.2, 8.5, 15.4, 6.6, { c: 'dark' });
    b.box(4.4, 3.2, 2.8, 3.6, 15.2, 6.6, { c: 'trim' });
    b.box(1.4, 1.5, 1.5, 16.4, 15.4, 6.6, { g: 'white' });
  };

  UNITS.brawler = function (b) {           // hunched melee bruiser with energy blades
    SIDES.forEach(function (s) {
      b.box(6, 10, 6, -0.5, 5, s * 5.6, { c: 'dark' });
      b.box(9.5, 3, 7.4, 1, 1.5, s * 5.6);
      b.box(10, 5.4, 6.6, 0.5, 26.4, s * 11, { c: 'team', rx: s * 0.18 });
      b.box(10.6, 1.6, 7.2, 0.5, 29.6, s * 11.2, { c: 'trim', rx: s * 0.18 });
      b.box(5, 9, 5, 3.4, 19, s * 11.6);
      b.box(7.6, 7.6, 7.6, 7.6, 13.4, s * 11.6, { c: 'trim' });
      b.box(13, 1.3, 3.2, 16.6, 13.4, s * 11.6, { g: 'team' });
      b.box(4, 2.2, 5, 11.8, 13.4, s * 11.6, { c: 'dark' });
    });
    b.box(9, 5, 13, 0, 12.4, 0);
    b.box(13.6, 11, 16, 1.4, 20.8, 0, { c: 'team', rz: -0.12 });
    b.box(3, 7, 12, 8, 20.2, 0, { c: 'team2', rz: -0.3 });
    b.box(5.4, 4.2, 6.4, 5, 27.6, 0);
    b.box(0.9, 1.4, 5.2, 7.8, 27.8, 0, { g: 'team' });
    b.box(4.6, 8, 10, -6.6, 21.6, 0, { c: 'dark' });
    b.box(1, 5, 2.2, -9.2, 22, 2.6, { g: 'hot', k: 0.8 });
    b.box(1, 5, 2.2, -9.2, 22, -2.6, { g: 'hot', k: 0.8 });
  };

  UNITS.scorcher = function (b) {          // three-axle flame buggy
    [-9, 0.5, 9.5].forEach(function (x) {
      SIDES.forEach(function (s) {
        b.cyl(4.6, 4.6, 3.6, 10, x, 4.6, s * 8.6, { axis: 'z', c: 'black' });
        b.cyl(2.2, 2.2, 3.9, 6, x, 4.6, s * 8.7, { axis: 'z', c: 'trim' });
      });
    });
    b.box(27, 4.6, 13.4, 0, 6.8, 0);
    b.box(9, 4.6, 13.6, 11.6, 8.4, 0, { c: 'team', rz: -0.38 });
    b.box(10.4, 5.4, 10.4, -1.4, 11.6, 0, { c: 'team' });
    b.box(0.9, 2.4, 8.4, 4, 12.4, 0, { g: 'team', k: 0.7 });
    SIDES.forEach(function (s) {
      b.cyl(3.3, 3.3, 11, 8, -9.4, 12, s * 4, { axis: 'x', c: 'tank' });
      b.cyl(3.5, 3.5, 1.4, 8, -6.4, 12, s * 4, { axis: 'x', c: 'dark' });
      b.cyl(3.5, 3.5, 1.4, 8, -12.4, 12, s * 4, { axis: 'x', c: 'dark' });
    });
    b.box(5, 3.6, 4.6, 6.8, 13, 0, { c: 'dark' });
    b.cyl(1.7, 2.3, 12, 8, 13.4, 13, 0, { axis: 'x', c: 'dark' });
    b.cyl(3, 2, 3.4, 8, 20.4, 13, 0, { axis: 'x', c: 'trim' });
    b.ball(1.9, 22.2, 13, 0, { g: 'hot' });
    b.box(1.2, 1.2, 1.6, 14.6, 8.4, 5, { g: 'white', k: 0.8 });
    b.box(1.2, 1.2, 1.6, 14.6, 8.4, -5, { g: 'white', k: 0.8 });
  };

  UNITS.lancer = function (b) {            // armoured walker carrying a long lance cannon
    SIDES.forEach(function (s) {
      b.box(5.4, 8, 5.4, -2.4, 9.4, s * 6.6, { c: 'dark', rz: 0.5 });
      b.box(4.4, 8.4, 4.4, 0.2, 4.4, s * 6.6, { c: 'hull', rz: -0.3 });
      b.box(9.4, 2.6, 6.4, 2, 1.3, s * 6.6, { c: 'trim' });
    });
    b.box(13.6, 8.6, 12.6, 0, 17.4, 0, { c: 'team' });
    b.box(6, 8.8, 12.8, 7.4, 17, 0, { c: 'team2', rz: -0.45 });
    b.box(14, 1.6, 13.2, -0.4, 22.4, 0, { c: 'trim' });
    b.box(1, 1.6, 7.6, 10.2, 18.6, 0, { g: 'team' });
    b.box(6, 6, 9, -8.4, 17.6, 0, { c: 'dark' });
    b.box(11, 5.4, 5.4, -1, 25.6, 5.6, { c: 'hull' });
    b.cyl(1.5, 1.5, 34, 8, 16, 25.6, 5.6, { axis: 'x', c: 'trim' });
    b.cyl(2.5, 2.5, 2.4, 8, 12, 25.6, 5.6, { axis: 'x', c: 'dark' });
    b.cyl(2.5, 2.5, 2.4, 8, 22, 25.6, 5.6, { axis: 'x', c: 'dark' });
    b.cyl(2.2, 1.2, 3.4, 8, 33.6, 25.6, 5.6, { axis: 'x', g: 'gold', k: 0.9 });
    b.box(8.4, 6.4, 4.4, -1.6, 25.4, -5.6, { c: 'dark' });
    b.box(1, 3.4, 3, -6.2, 25.6, -5.6, { g: 'team', k: 0.6 });
  };

  UNITS.burster = function (b) {           // rolling plasma mine (origin at its centre)
    b.ball(7.4, 0, 0, 0, { c: 'hull' });
    var dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    dirs.forEach(function (d) {
      var o = { c: 'trim' };
      if (d[0]) o.rz = d[0] > 0 ? -Math.PI / 2 : Math.PI / 2;
      else if (d[1] < 0) o.rz = Math.PI;
      else if (d[2]) o.rx = d[2] > 0 ? Math.PI / 2 : -Math.PI / 2;
      b.cyl(0, 2.6, 5.6, 5, d[0] * 9.2, d[1] * 9.2, d[2] * 9.2, o);
    });
    var k = 0.577 * 7.3;
    [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]].forEach(function (d) {
      b.ball(2.1, d[0] * k, d[1] * k, d[2] * k, { g: 'hot', detail: 0 });
    });
    b.torus(7.5, 0.7, 0, 0, 0, { g: 'team', k: 0.8, upright: true, seg: 14, tube: 4 });
  };

  UNITS.skewer = function (b) {            // four-legged anti-air missile walker
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (q) {
      b.box(4, 9, 4, q[0] * 8.6, 8.4, q[1] * 8.4, { c: 'dark', rz: q[0] * -0.5, rx: q[1] * 0.35 });
      b.box(3.4, 8, 3.4, q[0] * 11.6, 3.8, q[1] * 10.4, { c: 'hull' });
      b.box(6, 1.8, 5, q[0] * 12, 0.9, q[1] * 10.4, { c: 'trim' });
    });
    b.box(17, 6.4, 14, 0, 12.4, 0);
    b.box(17.6, 1.6, 14.6, 0, 16, 0, { c: 'team' });
    b.box(1, 2, 9, 8.8, 12.8, 0, { g: 'team', k: 0.7 });
    b.cyl(5.4, 6, 3, 8, 0, 18.2, 0, { c: 'trim' });
    SIDES.forEach(function (s) {
      b.box(17, 5.6, 5.6, 2.6, 25, s * 4.6, { c: 'team', rz: 0.62 });
      b.box(1.4, 6, 6, 9.9, 30.2, s * 4.6, { c: 'dark', rz: 0.62 });
      b.box(1, 1.7, 1.7, 10.4, 31.8, s * 3.3, { g: 'hot', rz: 0.62 });
      b.box(1, 1.7, 1.7, 10.4, 31.8, s * 5.9, { g: 'hot', rz: 0.62 });
      b.box(1, 1.7, 1.7, 11.5, 30.3, s * 3.3, { g: 'hot', rz: 0.62 });
      b.box(1, 1.7, 1.7, 11.5, 30.3, s * 5.9, { g: 'hot', rz: 0.62 });
    });
    b.box(4, 5, 3, -4.6, 21.6, 0, { c: 'dark' });
    b.ball(2, -7.4, 22.6, 0, { g: 'team', detail: 0 });
  };

  UNITS.wasp = function (b) {              // light strike fighter (origin at its centre, it flies)
    b.cyl(3.3, 3.3, 15, 8, -0.5, 0, 0, { axis: 'x', c: 'team' });
    b.cyl(0.5, 3.3, 11, 8, 12.5, 0, 0, { axis: 'x', c: 'team2' });
    b.cyl(3.3, 2.2, 5, 8, -10.5, 0, 0, { axis: 'x', c: 'dark' });
    b.box(7.4, 2.2, 4, 4.6, 2.8, 0, { c: 'black' });
    b.box(6.6, 0.7, 3.2, 4.8, 3.9, 0, { g: 'team', k: 0.55 });
    SIDES.forEach(function (s) {
      b.box(10, 1.1, 17, -1, -0.4, s * 10.6, { c: 'hull', ry: s * 0.42 });
      b.box(9.4, 1.3, 5, 2, -0.3, s * 17.6, { c: 'team', ry: s * 0.42 });
      b.box(5.4, 0.9, 1.3, 4.6, -0.3, s * 20.4, { g: 'team', ry: s * 0.42 });
      b.box(7, 7, 1, -9.6, 3.6, s * 3.2, { c: 'hull', rx: s * -0.5, rz: -0.35 });
      b.cyl(2.3, 2.3, 9, 8, -7.4, -1.2, s * 5, { axis: 'x', c: 'dark' });
      b.cyl(1.8, 1.8, 0.8, 8, -12.2, -1.2, s * 5, { axis: 'x', g: 'hot' });
      b.cyl(0.6, 0.6, 7, 5, 6.4, -1.8, s * 6.4, { axis: 'x', c: 'trim' });
    });
    b.cyl(1.7, 1.7, 0.8, 8, -13.3, 0, 0, { axis: 'x', g: 'hot' });
  };

  UNITS.mortar = function (b) {            // tracked siege gun
    SIDES.forEach(function (s) {
      b.box(24, 6.4, 5.4, 0, 3.4, s * 8.6, { c: 'black' });
      b.cyl(3.2, 3.2, 5.4, 8, 12, 3.4, s * 8.6, { axis: 'z', c: 'black' });
      b.cyl(3.2, 3.2, 5.4, 8, -12, 3.4, s * 8.6, { axis: 'z', c: 'black' });
      [-9, -3, 3, 9].forEach(function (x) { b.cyl(2, 2, 5.9, 6, x, 3.2, s * 8.7, { axis: 'z', c: 'trim' }); });
      b.box(26, 1.4, 6.4, 0, 7.2, s * 8.6, { c: 'team' });
      b.box(8, 2.4, 2.4, -12, 5.4, s * 12.4, { c: 'dark', rz: 0.5 });
    });
    b.box(22, 5.4, 12, 0, 8.2, 0);
    b.box(8, 3, 12.2, 8.4, 11, 0, { c: 'team', rz: -0.3 });
    b.cyl(6.6, 7.2, 3.4, 8, -1, 12.4, 0, { c: 'trim' });
    b.box(9, 7.4, 9.4, -3.4, 16, 0, { c: 'team' });
    b.cyl(3.6, 4.4, 19, 8, 3.6, 23.6, 0, { axis: 'x', c: 'hull', rz: 0.95 });
    b.cyl(4.9, 4.9, 2.6, 8, 8.4, 30.4, 0, { axis: 'x', c: 'trim', rz: 0.95 });
    b.cyl(2.6, 2.6, 1, 8, 9.6, 31.9, 0, { axis: 'x', g: 'hot', rz: 0.95 });
    b.box(5, 4, 5, -9.4, 12.6, 0, { c: 'dark' });
    b.box(1, 2, 3.4, -12, 12.8, 0, { g: 'team', k: 0.7 });
  };

  UNITS.mender = function (b) {            // hovering repair drone (origin at ground, body floats)
    b.ball(5.4, 0, 15, 0, { c: 'white' });
    b.cyl(4.4, 5.6, 3.4, 8, 0, 10.6, 0, { c: 'hull' });
    b.torus(10.4, 1.5, 0, 14, 0, { c: 'team', seg: 16, tube: 5 });
    b.torus(10.5, 0.6, 0, 15.5, 0, { g: 'heal', k: 0.6, seg: 16, tube: 4 });
    [0, 2.094, 4.189].forEach(function (a) {
      b.box(5.4, 1.4, 1.6, Math.cos(a) * 7.4, 13.6, Math.sin(a) * 7.4, { c: 'dark', ry: -a });
      b.ball(2.1, Math.cos(a + 1.05) * 10.4, 10.6, Math.sin(a + 1.05) * 10.4, { g: 'heal', detail: 0 });
    });
    b.box(7.4, 1, 2.2, 0, 20.6, 0, { g: 'heal' });
    b.box(2.2, 1, 7.4, 0, 20.6, 0, { g: 'heal' });
    b.cyl(0, 2.6, 4.4, 6, 6.6, 15, 0, { axis: 'x', g: 'heal', k: 0.8 });
    b.cyl(1.2, 0.2, 5, 6, 0, 6.4, 0, { g: 'heal', k: 0.5 });
  };

  UNITS.juggernaut = function (b) {        // heavy assault tank
    SIDES.forEach(function (s) {
      b.box(44, 10.4, 10.4, 0, 6, s * 16.4, { c: 'black' });
      b.cyl(5.2, 5.2, 10.4, 8, 22, 6, s * 16.4, { axis: 'z', c: 'black' });
      b.cyl(5.2, 5.2, 10.4, 8, -22, 6, s * 16.4, { axis: 'z', c: 'black' });
      [-18, -9, 0, 9, 18].forEach(function (x) { b.cyl(3.4, 3.4, 11, 8, x, 5.4, s * 16.6, { axis: 'z', c: 'trim' }); });
      b.box(48, 2.4, 12.4, 0, 12.4, s * 16.4, { c: 'team' });
      b.box(10, 6, 12.6, 21.4, 9.4, s * 16.4, { c: 'team2', rz: -0.6 });
      b.box(1.2, 1.8, 3, 27.4, 13.6, s * 9, { g: 'white' });
      b.box(1.4, 5, 5.4, -22.6, 17, s * 6.4, { g: 'hot', k: 0.85 });
      b.box(5, 8, 7, -20, 17, s * 6.4, { c: 'dark' });
    });
    b.box(42, 10, 23, 0, 15, 0);
    b.box(14, 10.2, 23.2, 22, 14, 0, { c: 'team', rz: -0.5 });
    b.cyl(12.4, 13.4, 3, 10, -3, 21.4, 0, { c: 'trim' });
    b.box(22, 9.4, 19, -3, 27.4, 0, { c: 'team' });
    b.box(8, 9.6, 19.2, 9.6, 26.6, 0, { c: 'team2', rz: -0.4 });
    b.box(16, 1.8, 14, -5, 32.8, 0, { c: 'trim' });
    b.cyl(3.1, 3.1, 30, 8, 25, 27.4, 0, { axis: 'x', c: 'trim' });
    b.cyl(4.4, 4.4, 5, 8, 12.4, 27.4, 0, { axis: 'x', c: 'dark' });
    b.box(6, 7, 7, 39, 27.4, 0, { c: 'dark' });
    b.cyl(2.2, 2.2, 1, 8, 42.4, 27.4, 0, { axis: 'x', g: 'hot' });
    b.box(6, 4, 6, -8, 35.4, 4.4, { c: 'dark' });
    b.ball(1.6, -8, 38.4, 4.4, { g: 'team', detail: 0 });
    b.cyl(0.4, 0.4, 12, 4, -12, 39, -6, { c: 'trim' });
    b.box(1, 2, 12, 12.4, 30, 0, { g: 'team', k: 0.6 });
  };

  UNITS.railgun = function (b) {           // long-barrelled hover tank
    b.box(27, 5, 14.4, -3, 8.4, 0);
    b.box(12, 5.2, 14.6, 12, 7.6, 0, { c: 'team', rz: -0.28 });
    b.box(27.4, 1.4, 11, -3, 11.6, 0, { c: 'team' });
    [[-12, -1], [-12, 1], [8, -1], [8, 1]].forEach(function (q) {
      b.cyl(4, 3, 3.4, 8, q[0], 4.6, q[1] * 7.6, { c: 'dark' });
      b.cyl(2.6, 2.6, 0.8, 8, q[0], 2.6, q[1] * 7.6, { g: 'team', k: 0.9 });
    });
    b.box(12, 7.4, 9.4, -8.4, 15.6, 0, { c: 'team2' });
    b.box(1, 3, 6, -14.6, 16, 0, { g: 'team', k: 0.7 });
    SIDES.forEach(function (s) {
      b.box(40, 2, 1.8, 13.6, 16, s * 2.6, { c: 'trim' });
      b.box(7, 7, 1.2, -13, 19, s * 5.6, { c: 'hull', rx: s * -0.4, rz: -0.4 });
    });
    b.box(37, 0.9, 1.6, 14.6, 16, 0, { g: 'team' });
    [1, 11, 21, 31].forEach(function (x) {
      b.box(1.8, 5, 8, x, 16, 0, { c: 'dark' });
      b.box(0.8, 3.4, 0.8, x, 16, 4.3, { g: 'team', k: 0.8 });
      b.box(0.8, 3.4, 0.8, x, 16, -4.3, { g: 'team', k: 0.8 });
    });
    b.box(3, 3, 5, 3, 13.4, 0, { c: 'dark' });
  };

  UNITS.dreadnought = function (b) {       // capital gunship (origin at its centre, it flies)
    b.box(46, 9, 15, -2, 0, 0);
    b.cyl(1.2, 8.6, 20, 4, 31, 0, 0, { axis: 'x', c: 'team', rx: Math.PI / 4, sz: 0.9, sy: 0.6 });
    b.box(48, 2, 16.4, -2, 4.6, 0, { c: 'team' });
    b.box(30, 5.4, 11, -7, 8, 0, { c: 'team2' });
    b.box(9, 7, 7.4, -14, 13.6, 0, { c: 'trim' });
    b.box(1, 1.7, 6, -9.3, 14.6, 0, { g: 'team' });
    b.box(1, 1.7, 5.4, -18.7, 14.6, 0, { g: 'team', k: 0.6 });
    b.cyl(0.4, 0.4, 9, 4, -15, 21, 1.6, { c: 'trim' });
    b.box(34, 3, 3, -2, -5.6, 0, { c: 'dark' });
    b.box(16, 9, 2, -16, -8, 0, { c: 'hull', rz: 0.3 });
    SIDES.forEach(function (s) {
      b.box(31, 6.6, 6.6, -6, -1, s * 14.6, { c: 'hull' });
      b.box(31.4, 1.6, 7, -6, 2.6, s * 14.6, { c: 'team' });
      b.cyl(1.4, 3.4, 8, 6, 13, -1, s * 14.6, { axis: 'x', c: 'team2' });
      b.box(12, 2.4, 5, -6, -0.6, s * 9.6, { c: 'dark' });
      b.cyl(2.7, 2.7, 1.2, 8, -22, -1, s * 14.6, { axis: 'x', g: 'hot' });
      b.cyl(3.4, 3.4, 3, 8, -20.4, -1, s * 14.6, { axis: 'x', c: 'dark' });
      [-14, -4, 6, 16].forEach(function (x) { b.box(2.6, 0.9, 0.8, x, 1, s * 7.7, { g: 'team', k: 0.7 }); });
      b.cyl(2.3, 2.6, 2.4, 6, 8, 6.6, s * 5, { c: 'dark' });
      b.cyl(0.6, 0.6, 7.4, 5, 11.6, 7.2, s * 5, { axis: 'x', c: 'trim' });
      b.cyl(2.3, 2.6, 2.4, 6, 14, -5.6, s * 5, { c: 'dark' });
      b.cyl(0.6, 0.6, 7.4, 5, 17.6, -6.4, s * 5, { axis: 'x', c: 'trim' });
    });
    b.cyl(3.6, 3.6, 1.2, 8, -25.4, 0, 0, { axis: 'x', g: 'hot' });
    b.cyl(4.6, 4.6, 3.4, 8, -24, 0, 0, { axis: 'x', c: 'dark' });
    b.cyl(2.6, 3, 2.6, 6, 2, 12, 0, { c: 'dark' });
    b.cyl(0.8, 0.8, 10, 5, 7, 12.6, 0, { axis: 'x', c: 'trim' });
  };

  // ============================================================ structures
  var STRUCTS = {};

  // production building: a foundry pad with a gantry; the unit it builds is displayed on top
  STRUCTS.foundry = function (b) {
    b.cyl(31, 34, 5, 8, 0, 2.5, 0, { c: 'dark', ry: Math.PI / 8 });
    b.cyl(25, 27, 4, 8, 0, 7, 0, { c: 'hull', ry: Math.PI / 8 });
    b.torus(22.6, 0.9, 0, 9.3, 0, { g: 'team', k: 0.75, seg: 24, tube: 4 });
    b.cyl(20, 20, 0.6, 24, 0, 9.1, 0, { c: 'black' });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      var back = q[1] < 0;
      b.box(6, back ? 26 : 11, 6, q[0] * 24, back ? 13 : 5.5, q[1] * 24, { c: 'hull' });
      b.box(6.6, 2.4, 6.6, q[0] * 24, back ? 26.4 : 11.4, q[1] * 24, { c: 'team' });
      b.box(2.4, 1.2, 2.4, q[0] * 24, back ? 28.2 : 13.2, q[1] * 24, { g: 'team' });
    });
    b.box(44, 6, 5, 0, 23, -24.4, { c: 'team' });
    b.box(44.4, 1.4, 5.4, 0, 19.4, -24.4, { c: 'trim' });
    b.box(30, 1.6, 0.8, 0, 23, -21.7, { g: 'team', k: 0.8 });
    b.box(48, 12, 2.4, 0, 10, -27, { c: 'dark' });
    b.box(8, 5, 8, -29.4, 6, 6, { c: 'hull' });
    b.box(1, 2.4, 5, -33.6, 6.4, 6, { g: 'team', k: 0.6 });
    b.box(8, 7, 10, 29.4, 5, -6, { c: 'hull' });
    b.cyl(1.6, 1.6, 12, 6, 29.4, 12, -8.4, { c: 'trim' });
  };

  STRUCTS.reactor = function (b) {
    b.cyl(31, 34, 5, 8, 0, 2.5, 0, { c: 'dark', ry: Math.PI / 8 });
    b.cyl(22, 26, 5, 8, 0, 7.5, 0, { c: 'hull', ry: Math.PI / 8 });
    b.cyl(11, 14, 8, 8, 0, 14, 0, { c: 'brass' });
    b.torus(12.4, 1, 0, 18.4, 0, { g: 'gold', k: 0.8, seg: 20, tube: 4 });
    [0, 1, 2, 3].forEach(function (i) {
      var a = i * Math.PI / 2 + Math.PI / 4, cx = Math.cos(a), cz = Math.sin(a);
      b.box(5, 30, 5, cx * 22, 20, cz * 22, { c: 'hull', ry: -a, rz: 0.26 });
      b.box(5.6, 8, 5.6, cx * 18.6, 33, cz * 18.6, { c: 'team', ry: -a, rz: 0.26 });
      b.box(2, 2, 2, cx * 17.4, 38, cz * 17.4, { g: 'gold' });
      b.box(1, 14, 1.6, cx * 19.4, 18, cz * 19.4, { g: 'gold', k: 0.5, ry: -a, rz: 0.26 });
    });
  };
  // the floating crystal above a reactor (shared by both teams)
  STRUCTS.reactorCore = function (b) {
    b.octa(8.4, 0, 0, 0, { g: 'gold', sy: 1.7, k: 0.6 });
    b.torus(13.4, 0.8, 0, 0, 0, { g: 'gold', k: 0.4, seg: 20, tube: 4 });
  };
  STRUCTS.reactorPip = function (b) { b.octa(3, 0, 0, 0, { g: 'gold', sy: 1.5, k: 0.7 }); };

  STRUCTS.turretBase = function (b) {
    b.cyl(27, 31, 7, 10, 0, 3.5, 0, { c: 'dark' });
    b.cyl(20, 24, 6, 10, 0, 10, 0, { c: 'hull' });
    b.torus(24.4, 1, 0, 7.4, 0, { g: 'team', k: 0.7, seg: 24, tube: 4 });
    [0, 1, 2, 3, 4].forEach(function (i) {
      var a = i * Math.PI * 2 / 5 + 0.3;
      b.box(8, 9, 6, Math.cos(a) * 26, 4.5, Math.sin(a) * 26, { c: 'team', ry: -a });
    });
  };
  STRUCTS.turretHead1 = function (b) {
    b.cyl(13, 15, 5, 10, 0, 2.5, 0, { c: 'trim' });
    b.box(24, 12, 20, -1, 11, 0, { c: 'team' });
    b.box(9, 12.4, 20.4, 12.4, 10, 0, { c: 'team2', rz: -0.45 });
    b.box(20, 2, 16, -3, 18, 0, { c: 'hull' });
    SIDES.forEach(function (s) {
      b.cyl(2.5, 2.5, 26, 8, 22, 11.4, s * 5.4, { axis: 'x', c: 'trim' });
      b.cyl(3.6, 3.6, 5, 8, 14, 11.4, s * 5.4, { axis: 'x', c: 'dark' });
      b.cyl(1.8, 1.8, 1, 8, 35.4, 11.4, s * 5.4, { axis: 'x', g: 'team' });
    });
    b.box(1, 3, 10, -13.4, 12, 0, { g: 'team', k: 0.7 });
    b.ball(2.4, -6, 21.4, 0, { g: 'team', detail: 0 });
  };
  STRUCTS.turretHead2 = function (b) {
    b.cyl(15, 17, 6, 10, 0, 3, 0, { c: 'trim' });
    b.box(30, 15, 25, -1, 13.4, 0, { c: 'team' });
    b.box(11, 15.4, 25.4, 15.4, 12, 0, { c: 'team2', rz: -0.45 });
    b.box(24, 2.4, 20, -4, 22, 0, { c: 'hull' });
    SIDES.forEach(function (s) {
      b.cyl(3.2, 3.2, 32, 8, 28, 15, s * 7.4, { axis: 'x', c: 'trim' });
      b.cyl(4.6, 4.6, 6, 8, 18, 15, s * 7.4, { axis: 'x', c: 'dark' });
      b.cyl(2.4, 2.4, 1, 8, 44.4, 15, s * 7.4, { axis: 'x', g: 'team' });
      b.box(22, 17, 3, -2, 13, s * 15, { c: 'hull' });
      b.box(16, 1.4, 0.8, -2, 16, s * 16.8, { g: 'team', k: 0.7 });
    });
    b.cyl(2.4, 2.4, 26, 8, 26, 8, 0, { axis: 'x', c: 'trim' });
    b.cyl(1.7, 1.7, 1, 8, 39.4, 8, 0, { axis: 'x', g: 'hot' });
    b.box(1, 4, 14, -16.4, 14, 0, { g: 'team', k: 0.7 });
    b.ball(3, -8, 26, 0, { g: 'team', detail: 0 });
  };

  // the forward turret's bastion: a hexagonal plinth on the end of the spine wall
  STRUCTS.frontBase = function (b) {
    b.cyl(38, 43, 8, 6, 0, 4, 0, { c: 'dark' });
    b.cyl(30, 36, 14, 6, 0, 15, 0, { c: 'hull' });
    b.cyl(25, 30, 5, 6, 0, 24.5, 0, { c: 'trim' });
    b.torus(34.6, 1.2, 0, 9.4, 0, { g: 'team', k: 0.7, seg: 6, tube: 4, ry: Math.PI / 6 });
    b.torus(27.6, 0.9, 0, 27.2, 0, { g: 'team', k: 0.5, seg: 6, tube: 4, ry: Math.PI / 6 });
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3 + Math.PI / 6, cx = Math.cos(a), cz = Math.sin(a);
      b.box(10, 22, 9, cx * 35, 11, cz * 35, { c: 'team', ry: -a, rz: 0.16 });
      b.box(10.6, 3, 9.6, cx * 33.4, 22.4, cz * 33.4, { c: 'team2', ry: -a, rz: 0.16 });
      b.box(1.2, 12, 3, cx * 40.4, 11, cz * 40.4, { g: 'team', k: 0.55, ry: -a, rz: 0.16 });
    }
  };
  // ...and what is left of it once it has fallen
  STRUCTS.frontWreck = function (b) {
    b.cyl(38, 43, 6, 6, 0, 3, 0, { c: 'black' });
    b.cyl(22, 34, 8, 6, 0, 9, 0, { c: 'dark' });
    [0.5, 2.2, 3.9, 5.3].forEach(function (a, i) {
      b.box(10, 12 + i * 4, 9, Math.cos(a) * 30, 8 + i * 2, Math.sin(a) * 30, { c: 'dark', ry: -a, rz: 0.5 + i * 0.2 });
    });
    b.box(30, 6, 8, 5, 14.4, -4, { c: 'dark', ry: 0.7, rz: 0.32 });
    b.cyl(2.6, 2.6, 24, 8, -8, 13, 9, { axis: 'x', c: 'trim', ry: -0.5, rz: 0.2 });
    b.ball(5, 3, 13, 3, { g: 'hot', k: 0.32, detail: 0 });
  };

  STRUCTS.nexusBase = function (b) {
    b.cyl(84, 92, 9, 6, 0, 4.5, 0, { c: 'dark' });
    b.cyl(68, 76, 9, 6, 0, 13.5, 0, { c: 'hull' });
    b.cyl(50, 58, 8, 6, 0, 22, 0, { c: 'team2' });
    b.cyl(30, 38, 9, 6, 0, 30.5, 0, { c: 'trim' });
    b.cyl(19, 19, 1.6, 6, 0, 35.4, 0, { c: 'black' });
    b.torus(24.4, 1.6, 0, 35.6, 0, { g: 'team', seg: 6, tube: 4, ry: Math.PI / 6 });
    b.torus(62, 1.2, 0, 18.4, 0, { g: 'team', k: 0.6, seg: 6, tube: 4, ry: Math.PI / 6 });
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3 + Math.PI / 6, cx = Math.cos(a), cz = Math.sin(a);
      b.box(15, 58, 13, cx * 62, 29, cz * 62, { c: 'hull', ry: -a, rz: 0.3 });
      b.box(15.6, 18, 13.6, cx * 55.4, 53, cz * 55.4, { c: 'team', ry: -a, rz: 0.3 });
      b.box(8, 8, 8, cx * 51.4, 64.4, cz * 51.4, { c: 'trim', ry: -a, rz: 0.3 });
      b.box(4, 4, 4, cx * 50.4, 70, cz * 50.4, { g: 'team', ry: -a, rz: 0.3 });
      b.box(1.4, 34, 3.4, cx * 56, 27, cz * 56, { g: 'team', k: 0.55, ry: -a, rz: 0.3 });
      b.box(20, 12, 18, cx * 78, 6, cz * 78, { c: 'hull', ry: -a });
      b.box(20.4, 2.4, 18.4, cx * 78, 13, cz * 78, { c: 'team', ry: -a });
    }
  };
  STRUCTS.nexusCore = function (b) {
    b.octa(19, 0, 0, 0, { g: 'team', sy: 1.9, k: 0.55 });
  };
  STRUCTS.nexusRing = function (b) {
    b.torus(36, 2.2, 0, 0, 0, { c: 'trim', seg: 28, tube: 6 });
    [0, 1, 2, 3].forEach(function (i) {
      var a = i * Math.PI / 2;
      b.box(9, 5.4, 7, Math.cos(a) * 36, 0, Math.sin(a) * 36, { c: 'team', ry: -a });
      b.box(4, 1.6, 7.6, Math.cos(a) * 36, 3.2, Math.sin(a) * 36, { g: 'team', ry: -a });
    });
  };
  STRUCTS.wreck = function (b) {
    b.cyl(84, 92, 9, 6, 0, 4.5, 0, { c: 'black' });
    b.cyl(60, 76, 7, 6, 0, 12, 0, { c: 'dark' });
    [0.4, 1.9, 3.1, 4.6].forEach(function (a, i) {
      b.box(15, 20 + i * 6, 13, Math.cos(a) * 58, 10 + i * 3, Math.sin(a) * 58, { c: 'dark', ry: -a, rz: 0.6 + i * 0.2 });
    });
    b.ball(10, 6, 16, 4, { g: 'hot', k: 0.35, detail: 0 });
    b.ball(7, -20, 15, -14, { g: 'hot', k: 0.3, detail: 0 });
  };

  // ---------------------------------------------------------------- base dressing
  // a build plot: a recessed steel pad with lit corner brackets
  STRUCTS.plot = function (b) {
    b.box(63, 1.6, 63, 0, 0.8, 0, { c: 'pad' });
    b.box(53, 0.5, 53, 0, 1.75, 0, { c: 'black' });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      b.box(10, 0.7, 1.7, q[0] * 23.6, 2.05, q[1] * 28.4, { g: 'team', k: 0.5 });
      b.box(1.7, 0.7, 10, q[0] * 28.4, 2.05, q[1] * 23.6, { g: 'team', k: 0.5 });
      b.cyl(1.5, 1.5, 0.5, 6, q[0] * 19, 2.05, q[1] * 19, { c: 'trim' });
    });
  };
  // marker light along the lane edge
  STRUCTS.pylon = function (b) {
    b.cyl(5, 6.6, 4, 6, 0, 2, 0, { c: 'dark' });
    b.cyl(1.5, 2.3, 24, 6, 0, 16, 0, { c: 'hull' });
    b.box(4.6, 3, 4.6, 0, 29.5, 0, { c: 'trim' });
    b.octa(3.3, 0, 36, 0, { g: 'team', sy: 1.5, k: 0.85 });
  };
  // the tall pylons either side of a base entrance
  STRUCTS.gate = function (b) {
    b.cyl(17, 20, 7, 6, 0, 3.5, 0, { c: 'dark' });
    b.box(15, 44, 15, 0, 29, 0, { c: 'hull' });
    b.box(16.4, 9, 16.4, 0, 40, 0, { c: 'team' });
    b.box(16.4, 2.4, 16.4, 0, 19, 0, { c: 'trim' });
    b.box(10.4, 30, 10.4, 0, 66, 0, { c: 'trim' });
    b.box(11.6, 5, 11.6, 0, 76, 0, { c: 'team2' });
    b.box(1.4, 28, 5, 7.9, 30, 0, { g: 'team', k: 0.7 });
    b.box(1.4, 28, 5, -7.9, 30, 0, { g: 'team', k: 0.45 });
    b.octa(6.4, 0, 92, 0, { g: 'team', sy: 1.7 });
    b.torus(9, 0.8, 0, 84, 0, { g: 'team', k: 0.6, seg: 6, tube: 4 });
  };
  // perimeter wall, 100 long (along X), lit strip on the +Z face
  STRUCTS.wall = function (b) {
    b.box(100, 5, 13, 0, 2.5, 0, { c: 'dark' });
    b.box(100, 18, 9, 0, 13, 0, { c: 'hull' });
    b.box(100, 3, 11, 0, 23.5, 0, { c: 'team' });
    [-37.5, -12.5, 12.5, 37.5].forEach(function (x) {
      b.box(11, 4.4, 11.6, x, 27.2, 0, { c: 'team2' });
      b.box(3, 14, 1.2, x, 12, 5, { c: 'dark' });
    });
    b.box(64, 1.4, 0.9, 0, 17.6, 4.9, { g: 'team', k: 0.45 });
  };
  STRUCTS.tower = function (b) {
    b.cyl(13, 15, 6, 6, 0, 3, 0, { c: 'dark' });
    b.cyl(10, 11.5, 34, 6, 0, 23, 0, { c: 'hull' });
    b.cyl(13, 11, 6, 6, 0, 43, 0, { c: 'team' });
    b.cyl(12.4, 12.4, 2, 6, 0, 47, 0, { c: 'trim' });
    b.cyl(0.5, 0.5, 16, 4, 4, 56, -3, { c: 'trim' });
    b.ball(2.2, 4, 64.6, -3, { g: 'team', detail: 0 });
    b.torus(11.7, 0.8, 0, 38, 0, { g: 'team', k: 0.55, seg: 6, tube: 4 });
  };
  // neutral obelisk on the halfway line
  STRUCTS.beacon = function (b) {
    b.cyl(9, 11, 5, 6, 0, 2.5, 0, { c: 'dark' });
    b.cyl(4, 7, 34, 4, 0, 22, 0, { c: 'trim', ry: Math.PI / 4 });
    b.cyl(5.4, 5.4, 2, 4, 0, 40, 0, { c: 'hull', ry: Math.PI / 4 });
    b.octa(4.6, 0, 50, 0, { g: 'white', sy: 1.6, k: 0.8 });
  };
  // supply yard: crates and a fuel tank
  STRUCTS.depot = function (b) {
    b.box(26, 13, 13, 0, 6.5, 0, { c: 'team2' });
    b.box(26.4, 1.4, 13.4, 0, 9, 0, { c: 'trim' });
    b.box(22, 12, 12, 3, 19, 1, { c: 'hull' });
    b.box(13, 13, 24, -24, 6.5, 6, { c: 'hull' });
    b.box(13.4, 1.4, 24.4, -24, 4, 6, { c: 'team' });
    b.cyl(8, 8, 24, 10, 26, 8, -8, { axis: 'z', c: 'tank' });
    b.cyl(8.4, 8.4, 2, 10, 26, 8, -1, { axis: 'z', c: 'dark' });
    b.cyl(8.4, 8.4, 2, 10, 26, 8, -15, { axis: 'z', c: 'dark' });
    b.box(1, 5, 5, 13.4, 7, 0, { g: 'team', k: 0.5 });
  };
  // comms mast with a dish
  STRUCTS.mast = function (b) {
    b.cyl(9, 11, 5, 6, 0, 2.5, 0, { c: 'dark' });
    b.box(9, 12, 9, 0, 10, 0, { c: 'hull' });
    b.cyl(1.1, 2, 70, 5, 0, 50, 0, { c: 'trim' });
    b.box(16, 1, 1, 0, 60, 0, { c: 'trim' });
    b.box(11, 1, 1, 0, 72, 0, { c: 'trim' });
    b.cyl(9, 1.6, 5, 10, 6.5, 40, 0, { axis: 'x', c: 'white', rz: 0.5 });
    b.cyl(0.5, 0.5, 6, 4, 9.6, 42, 0, { axis: 'x', c: 'dark', rz: 0.5 });
    b.ball(2, 0, 86.6, 0, { g: 'team', detail: 0 });
    b.box(1, 4, 4, 4.8, 11, 0, { g: 'team', k: 0.6 });
  };

  // ---------------------------------------------------------------------- nature
  STRUCTS.pine = function (b) {            // teal conifer
    b.cyl(2, 3, 14, 5, 0, 7, 0, { c: 0x4a3a31 });
    b.cyl(0, 16, 24, 6, 0, 23, 0, { c: 0x2c6654 });
    b.cyl(0, 12.6, 21, 6, 0, 36, 0, { c: 0x34765f, ry: 0.5 });
    b.cyl(0, 8.6, 18, 6, 0, 48, 0, { c: 0x40886a });
  };
  STRUCTS.bulb = function (b) {            // orchid-canopy tree with glowing seed pods
    b.cyl(1.9, 3.3, 30, 5, 0, 15, 0, { c: 0xcdbba8 });
    b.cyl(1.2, 1.6, 14, 4, 7, 26, 4, { c: 0xcdbba8, rz: -0.7 });
    b.ball(15.5, 0, 42, 0, { c: 0xa55bc7, detail: 0, sy: 0.72 });
    b.ball(10.5, 12, 33, 6, { c: 0x8f4bb4, detail: 0, sy: 0.72 });
    b.ball(9, -10, 36, -8, { c: 0xba74d6, detail: 0, sy: 0.72 });
    b.ball(1.7, 13, 26, 10, { g: 'spore', detail: 0 });
    b.ball(1.5, -11, 29, -3, { g: 'spore', detail: 0 });
    b.ball(1.4, 3, 30, -12, { g: 'spore', detail: 0, k: 0.8 });
  };
  STRUCTS.tuft = function (b) {            // scrub
    b.cyl(0, 4.4, 9, 5, 0, 4.5, 0, { c: 0x4f8a57 });
    b.cyl(0, 3.4, 7, 5, 4.4, 3.5, 2, { c: 0x3f7650, rz: -0.3 });
    b.cyl(0, 3.2, 6.4, 5, -3.6, 3.2, -2.6, { c: 0x5c9a58, rz: 0.3 });
  };
  STRUCTS.crystal = function (b) {
    b.octa(10, 0, 14, 0, { g: 'dim', sy: 2.3, k: 1.0 });
    b.octa(6, 9, 8, 4, { g: 'dim', sy: 2, k: 0.8, rz: -0.5 });
    b.octa(5, -8, 7, -3, { g: 'dim', sy: 2.2, k: 0.7, rz: 0.45, rx: 0.3 });
    b.add(new T.DodecahedronGeometry(9, 0), 2, 1, -1, { c: 0x5d5560, sy: 0.5 });
  };
  STRUCTS.rock = function (b) {
    b.add(new T.DodecahedronGeometry(18, 0), 0, 6, 0, { c: 0x857b74, sy: 0.72, ry: 0.4 });
    b.add(new T.DodecahedronGeometry(11, 0), 15, 3, 8, { c: 0x736a66, sy: 0.8, ry: 1.3 });
    b.add(new T.DodecahedronGeometry(8, 0), -13, 2, -9, { c: 0x94897f, ry: 2.2 });
  };
  STRUCTS.boulder = function (b) {
    b.add(new T.DodecahedronGeometry(10, 0), 0, 4, 0, { c: 0x7d736d, sy: 0.75, ry: 0.9 });
    b.add(new T.DodecahedronGeometry(5, 0), 8, 1.6, 4, { c: 0x8f857c, sy: 0.8 });
  };

  // unit display tuning
  M.UNIT_INFO = {
    trooper: { h: 27, ground: 0 }, brawler: { h: 32, ground: 0 }, scorcher: { h: 17, ground: 0 }, lancer: { h: 30, ground: 0 },
    burster: { h: 20, ground: 10, roll: true }, skewer: { h: 34, ground: 0 }, wasp: { h: 12, fly: 58, bank: true },
    mortar: { h: 34, ground: 0 }, mender: { h: 24, ground: 0, hover: 2.4 }, juggernaut: { h: 42, ground: 0 },
    railgun: { h: 24, ground: 0, hover: 1.2 }, dreadnought: { h: 24, fly: 76, bank: true }
  };

  M.build = function (name, team) {
    var b = new Builder(team || 0);
    (UNITS[name] || STRUCTS[name])(b);
    return b.build();
  };
  M.UNIT_NAMES = Object.keys(UNITS);

  root.NXModels = M;
})(typeof self !== 'undefined' ? self : this);
