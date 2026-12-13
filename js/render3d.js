/* Nexus Clash — 3D renderer (three.js).
   A tilted camera over a lit deck: instanced low-poly units, buildings that show
   what they produce, bloom on every glowing part, particles, beams and shockwaves.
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

  var DECK = { x0: -70, x1: W + 70, z0: D.LANE_TOP - 70, z1: D.LANE_BOTTOM + 70 };
  var BG = 0x060913;
  var FOV = 30;
  var CAP = 280;                   // instances per unit type and team

  function mulberry(s) {
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ================================================================ textures
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  function hexPath(c, x, y, r, rot) {
    c.beginPath();
    for (var i = 0; i < 6; i++) c.lineTo(x + Math.cos(i / 6 * TAU + rot) * r, y + Math.sin(i / 6 * TAU + rot) * r);
    c.closePath();
  }

  function deckTextures(maxSize) {
    var dw = DECK.x1 - DECK.x0, dh = DECK.z1 - DECK.z0;
    var tw = Math.min(4096, maxSize), s = tw / dw, th = Math.round(dh * s);
    var a = document.createElement('canvas'), e = document.createElement('canvas');
    a.width = e.width = tw; a.height = e.height = th;
    var c = a.getContext('2d'), g = e.getContext('2d');
    var rnd = mulberry(77);
    function X(x) { return (x - DECK.x0) * s; }
    function Y(y) { return (y - DECK.z0) * s; }
    var ME = '76,194,255', FOE = '255,116,72';

    // ---- albedo: plated deck
    c.fillStyle = '#272d40'; c.fillRect(0, 0, tw, th);
    var tile = 65 * s, i, j;
    for (j = 0; j * tile < th; j++) {
      for (i = 0; i * tile < tw; i++) {
        var v = 36 + Math.floor(rnd() * 14);
        c.fillStyle = 'rgb(' + v + ',' + (v + 6) + ',' + (v + 24) + ')';
        c.fillRect(i * tile + 1.5, j * tile + 1.5, tile - 3, tile - 3);
        var k = rnd();
        if (k < 0.12) {           // vent grille
          c.fillStyle = 'rgba(8,10,18,0.55)';
          for (var q = 0; q < 5; q++) c.fillRect(i * tile + tile * 0.2, j * tile + tile * (0.24 + q * 0.12), tile * 0.6, tile * 0.05);
        } else if (k < 0.2) {     // hatch plate
          c.strokeStyle = 'rgba(160,175,210,0.16)'; c.lineWidth = 1.5;
          c.strokeRect(i * tile + tile * 0.22, j * tile + tile * 0.22, tile * 0.56, tile * 0.56);
        } else if (k < 0.3) {     // bolts
          c.fillStyle = 'rgba(170,185,215,0.22)';
          [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]].forEach(function (p) { c.beginPath(); c.arc(i * tile + tile * p[0], j * tile + tile * p[1], 1.6, 0, TAU); c.fill(); });
        }
      }
    }
    c.fillStyle = 'rgba(8,10,18,0.5)';
    for (i = 0; i * tile <= tw; i++) c.fillRect(i * tile - 1.2, 0, 2.4, th);
    for (j = 0; j * tile <= th; j++) c.fillRect(0, j * tile - 1.2, tw, 2.4);
    // worn centre track
    var grad = c.createLinearGradient(0, Y(D.LANE_TOP + 120), 0, Y(D.LANE_BOTTOM - 120));
    grad.addColorStop(0, 'rgba(70,84,120,0)'); grad.addColorStop(0.5, 'rgba(70,84,120,0.20)'); grad.addColorStop(1, 'rgba(70,84,120,0)');
    c.fillStyle = grad; c.fillRect(X(880), 0, X(W - 880) - X(880), th);
    // grime
    for (i = 0; i < 260; i++) {
      var gx = rnd() * tw, gy = rnd() * th, gr = (20 + rnd() * 90) * s;
      var rg = c.createRadialGradient(gx, gy, 0, gx, gy, gr);
      rg.addColorStop(0, 'rgba(6,8,14,' + (0.08 + rnd() * 0.12) + ')'); rg.addColorStop(1, 'rgba(6,8,14,0)');
      c.fillStyle = rg; c.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    }
    // team-tinted base floors
    grad = c.createLinearGradient(X(0), 0, X(900), 0);
    grad.addColorStop(0, 'rgba(' + ME + ',0.20)'); grad.addColorStop(1, 'rgba(' + ME + ',0)');
    c.fillStyle = grad; c.fillRect(0, 0, X(900), th);
    grad = c.createLinearGradient(X(W), 0, X(W - 900), 0);
    grad.addColorStop(0, 'rgba(' + FOE + ',0.20)'); grad.addColorStop(1, 'rgba(' + FOE + ',0)');
    c.fillStyle = grad; c.fillRect(X(W - 900), 0, tw - X(W - 900), th);
    // hazard strips on the long edges
    [[DECK.z0, DECK.z0 + 26], [DECK.z1 - 26, DECK.z1]].forEach(function (b) {
      c.save(); c.beginPath(); c.rect(0, Y(b[0]), tw, Y(b[1]) - Y(b[0])); c.clip();
      c.fillStyle = '#141824'; c.fillRect(0, Y(b[0]), tw, Y(b[1]) - Y(b[0]));
      c.strokeStyle = 'rgba(214,170,70,0.5)'; c.lineWidth = 9 * s;
      for (var x = -100; x < tw + 100; x += 34 * s) { c.beginPath(); c.moveTo(x, Y(b[1])); c.lineTo(x + 26 * s, Y(b[0])); c.stroke(); }
      c.restore();
    });

    // ---- emissive: everything that glows
    g.fillStyle = '#000'; g.fillRect(0, 0, tw, th);
    g.lineCap = 'round';
    function sideRGB(side) { return side === 0 ? ME : FOE; }
    function wx(side, x) { return side === 0 ? x : W - x; }

    // lane edge light strips, azure fading into ember
    [D.LANE_TOP - 34, D.LANE_BOTTOM + 34].forEach(function (y) {
      grad = g.createLinearGradient(X(0), 0, X(W), 0);
      grad.addColorStop(0, 'rgba(' + ME + ',1)'); grad.addColorStop(0.42, 'rgba(' + ME + ',0.5)');
      grad.addColorStop(0.5, 'rgba(230,235,255,0.5)');
      grad.addColorStop(0.58, 'rgba(' + FOE + ',0.5)'); grad.addColorStop(1, 'rgba(' + FOE + ',1)');
      g.fillStyle = grad; g.fillRect(X(-40), Y(y) - 2.2 * s, X(W + 40) - X(-40), 4.4 * s);
    });
    // centre line
    g.strokeStyle = 'rgba(225,232,255,0.5)'; g.lineWidth = 3 * s; g.setLineDash([22 * s, 18 * s]);
    g.beginPath(); g.moveTo(X(W / 2), Y(D.LANE_TOP - 20)); g.lineTo(X(W / 2), Y(D.LANE_BOTTOM + 20)); g.stroke(); g.setLineDash([]);
    g.strokeStyle = 'rgba(225,232,255,0.35)'; g.lineWidth = 2.5 * s;
    hexPath(g, X(W / 2), Y(H / 2), 70 * s, 0); g.stroke();
    hexPath(g, X(W / 2), Y(H / 2), 48 * s, 0); g.stroke();
    // advance chevrons
    for (var side = 0; side < 2; side++) {
      g.strokeStyle = 'rgba(' + sideRGB(side) + ',0.34)'; g.lineWidth = 5 * s; g.lineJoin = 'miter';
      for (var cx = 960; cx < W / 2 - 110; cx += 120) {
        [300, 500, 700].forEach(function (cy) {
          var dir = side === 0 ? 1 : -1, x0 = wx(side, cx);
          g.beginPath(); g.moveTo(X(x0 - dir * 14), Y(cy - 22)); g.lineTo(X(x0 + dir * 10), Y(cy)); g.lineTo(X(x0 - dir * 14), Y(cy + 22)); g.stroke();
        });
      }
    }
    // build plots, turret pads, nexus pad
    var G = D.GRID, half = G.cell / 2 - 5;
    for (side = 0; side < 2; side++) {
      var rgb = sideRGB(side);
      for (j = 0; j < G.rows; j++) {
        for (i = 0; i < G.cols; i++) {
          var px = wx(side, G.x0 + (i + 0.5) * G.cell), py = G.y0 + (j + 0.5) * G.cell;
          c.fillStyle = '#151a28'; rr(c, X(px - half), Y(py - half), half * 2 * s, half * 2 * s, 7 * s); c.fill();
          c.strokeStyle = 'rgba(150,170,215,0.22)'; c.lineWidth = 1.5; c.stroke();
          c.fillStyle = 'rgba(' + rgb + ',0.07)'; rr(c, X(px - half + 5), Y(py - half + 5), (half * 2 - 10) * s, (half * 2 - 10) * s, 5 * s); c.fill();
          g.strokeStyle = 'rgba(' + rgb + ',0.55)'; g.lineWidth = 1.7 * s;
          rr(g, X(px - half), Y(py - half), half * 2 * s, half * 2 * s, 7 * s); g.stroke();
          g.fillStyle = 'rgba(' + rgb + ',0.5)';
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { g.fillRect(X(px + q[0] * (half - 9)) - 2.2 * s, Y(py + q[1] * (half - 9)) - 2.2 * s, 4.4 * s, 4.4 * s); });
        }
      }
      for (j = 0; j < 2; j++) {
        var tx = wx(side, D.TURRET.pads[j].x), ty = D.TURRET.pads[j].y;
        c.fillStyle = '#131722'; c.beginPath(); c.arc(X(tx), Y(ty), 40 * s, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(150,170,215,0.25)'; c.lineWidth = 2; c.stroke();
        g.strokeStyle = 'rgba(' + rgb + ',0.7)'; g.lineWidth = 2.4 * s; g.setLineDash([10 * s, 7 * s]);
        g.beginPath(); g.arc(X(tx), Y(ty), 40 * s, 0, TAU); g.stroke(); g.setLineDash([]);
        g.lineWidth = 1.2 * s; g.strokeStyle = 'rgba(' + rgb + ',0.35)';
        g.beginPath(); g.arc(X(tx), Y(ty), 52 * s, 0, TAU); g.stroke();
      }
      var nx = wx(side, D.NEXUS.x);
      c.fillStyle = '#10141f'; hexPath(c, X(nx), Y(D.NEXUS.y), 112 * s, 0); c.fill();
      g.strokeStyle = 'rgba(' + rgb + ',0.9)'; g.lineWidth = 3.4 * s; hexPath(g, X(nx), Y(D.NEXUS.y), 112 * s, 0); g.stroke();
      g.strokeStyle = 'rgba(' + rgb + ',0.4)'; g.lineWidth = 1.6 * s; hexPath(g, X(nx), Y(D.NEXUS.y), 128 * s, 0); g.stroke();
      // power conduits from the nexus to the grid
      g.strokeStyle = 'rgba(' + rgb + ',0.4)'; g.lineWidth = 2 * s;
      for (j = 0; j < G.rows; j += 2) {
        var cy2 = G.y0 + (j + 0.5) * G.cell;
        g.beginPath(); g.moveTo(X(wx(side, D.NEXUS.x + 100)), Y(D.NEXUS.y + (cy2 - D.NEXUS.y) * 0.25));
        g.lineTo(X(wx(side, 236)), Y(cy2)); g.lineTo(X(wx(side, 262)), Y(cy2)); g.stroke();
      }
      // base boundary
      g.strokeStyle = 'rgba(' + rgb + ',0.5)'; g.lineWidth = 2.4 * s; g.setLineDash([40 * s, 14 * s]);
      g.beginPath(); g.moveTo(X(wx(side, 880)), Y(D.LANE_TOP - 20)); g.lineTo(X(wx(side, 880)), Y(D.LANE_BOTTOM + 20)); g.stroke(); g.setLineDash([]);
    }

    // stencilled deck markings
    c.font = '700 ' + Math.round(30 * s) + 'px "Chakra Petch", sans-serif'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(190,205,240,0.16)';
    c.textAlign = 'left'; c.fillText('BAY A', X(270), Y(D.GRID.y0 - 30)); c.fillText('LANE 01', X(930), Y(D.LANE_TOP + 6));
    c.textAlign = 'right'; c.fillText('BAY B', X(W - 270), Y(D.GRID.y0 - 30)); c.fillText('LANE 01', X(W - 930), Y(D.LANE_TOP + 6));
    c.textAlign = 'center'; c.fillText('MIDLINE', X(W / 2), Y(D.LANE_BOTTOM - 4));
    c.font = '700 ' + Math.round(15 * s) + 'px "Chakra Petch", sans-serif';
    for (j = 0; j < G.rows; j++) {
      c.textAlign = 'right'; c.fillText('A' + (j + 1), X(G.x0 - 12), Y(G.y0 + (j + 0.5) * G.cell));
      c.textAlign = 'left'; c.fillText('B' + (j + 1), X(W - G.x0 + 12), Y(G.y0 + (j + 0.5) * G.cell));
    }
    // range ticks along both edges
    g.fillStyle = 'rgba(200,215,255,0.45)';
    for (i = 900; i <= W - 900; i += 50) {
      var tall = (i - W / 2) % 200 === 0 ? 20 : 9;
      g.fillRect(X(i) - 1 * s, Y(D.LANE_TOP - 28), 2 * s, tall * s);
      g.fillRect(X(i) - 1 * s, Y(D.LANE_BOTTOM + 28) - tall * s, 2 * s, tall * s);
    }

    var map = new T.CanvasTexture(a), emi = new T.CanvasTexture(e);
    map.colorSpace = emi.colorSpace = T.SRGBColorSpace;
    map.anisotropy = emi.anisotropy = 8;
    return { map: map, emissive: emi };
  }

  function terrainTexture() {
    var n = 1024, cv = document.createElement('canvas'); cv.width = cv.height = n;
    var c = cv.getContext('2d'), rnd = mulberry(5);
    c.fillStyle = '#0b1020'; c.fillRect(0, 0, n, n);
    for (var i = 0; i < 500; i++) {
      var x = rnd() * n, y = rnd() * n, r = 10 + rnd() * 70;
      var rg = c.createRadialGradient(x, y, 0, x, y, r);
      var cold = rnd() < 0.5;
      rg.addColorStop(0, cold ? 'rgba(34,48,92,0.5)' : 'rgba(46,32,78,0.45)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.strokeStyle = 'rgba(96,130,220,0.16)'; c.lineWidth = 1;
    for (i = 0; i <= n; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, n); c.moveTo(0, i); c.lineTo(n, i); c.stroke(); }
    c.strokeStyle = 'rgba(120,150,235,0.22)'; c.lineWidth = 2;
    for (i = 0; i <= n; i += 128) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, n); c.moveTo(0, i); c.lineTo(n, i); c.stroke(); }
    for (i = 0; i < 700; i++) {
      c.fillStyle = 'rgba(' + (170 + Math.floor(rnd() * 80)) + ',' + (190 + Math.floor(rnd() * 60)) + ',255,' + (0.15 + rnd() * 0.5) + ')';
      c.fillRect(rnd() * n, rnd() * n, rnd() < 0.85 ? 1 : 2, 1);
    }
    // fade to the background colour toward the edges
    var fg = c.createRadialGradient(n / 2, n / 2, n * 0.16, n / 2, n / 2, n * 0.5);
    fg.addColorStop(0, 'rgba(6,9,19,0)'); fg.addColorStop(1, 'rgba(6,9,19,1)');
    c.fillStyle = fg; c.fillRect(0, 0, n, n);
    var t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  // ================================================================= create
  function create3d(canvas) {
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 required');
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.setClearColor(BG, 1);

    var scene = new T.Scene();
    scene.background = new T.Color(BG);
    var camera = new T.PerspectiveCamera(FOV, 1, 20, 14000);

    var pmrem = new T.PMREMGenerator(renderer);
    var envTex = pmrem.fromScene(new T.RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;

    var bodyMat = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42, flatShading: true });
    var glowMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

    // overlay for health bars and floating numbers
    var overlay = document.createElement('canvas');
    overlay.id = 'overlay';
    canvas.parentNode.insertBefore(overlay, canvas.nextSibling);
    var o2 = overlay.getContext('2d');

    var cw = 1, ch = 1;
    var session = null, viewer = 0, flip = false, mode = 'menu';
    var time = 0, lastNow = 0, frameNo = 0;

    function vx(x) { return flip ? W - x : x; }
    function sideOf(o) { return o === viewer ? 0 : 1; }
    function dirOf(o) { return o === viewer ? 1 : -1; }

    // ------------------------------------------------------------- lights
    var hemi = new T.HemisphereLight(0x9ab8ff, 0x1c1426, 0.75);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0dc, 2.6);
    sun.position.set(W / 2 - 520, 1150, H / 2 + 760);
    sun.target.position.set(W / 2, 0, H / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 2048);
    var sc = sun.shadow.camera;
    sc.left = -1560; sc.right = 1560; sc.top = 760; sc.bottom = -760; sc.near = 300; sc.far = 3000;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 2.2; sun.shadow.radius = 2.5;
    scene.add(sun); scene.add(sun.target);
    var rim = new T.DirectionalLight(0x6f8cff, 0.7);
    rim.position.set(W / 2 + 700, 500, H / 2 - 900); rim.target.position.set(W / 2, 0, H / 2);
    scene.add(rim); scene.add(rim.target);

    // ------------------------------------------------------------ scenery
    var caps = renderer.capabilities;
    var deckTex = deckTextures(caps.maxTextureSize);
    var deckMat = new T.MeshStandardMaterial({
      map: deckTex.map, emissiveMap: deckTex.emissive, emissive: 0xffffff, emissiveIntensity: 2.4,
      metalness: 0.5, roughness: 0.62
    });
    var dw = DECK.x1 - DECK.x0, dd = DECK.z1 - DECK.z0;
    var deck = new T.Mesh(new T.PlaneGeometry(dw, dd).rotateX(-Math.PI / 2), deckMat);
    deck.position.set((DECK.x0 + DECK.x1) / 2, 0, (DECK.z0 + DECK.z1) / 2);
    deck.receiveShadow = true;
    scene.add(deck);

    (function buildSurroundings() {
      var darkMat = new T.MeshStandardMaterial({ color: 0x171c2b, metalness: 0.6, roughness: 0.5, flatShading: true });
      var skirt = new T.Mesh(new T.BoxGeometry(dw + 24, 90, dd + 24), darkMat);
      skirt.position.set(deck.position.x, -45.6, deck.position.z);
      scene.add(skirt);
      var b = new M.Builder(0), i;
      var cxm = deck.position.x;
      // glowing trim around the deck edge and struts underneath
      [[DECK.z1 + 12.4, 1], [DECK.z0 - 12.4, -1]].forEach(function (e) {
        b.box(dw / 2 - 20, 3, 1.2, DECK.x0 + dw / 4, -14, e[0], { g: 'team', k: 0.9 });
        b.box(dw / 2 - 60, 1.4, 1.2, DECK.x0 + dw / 4, -34, e[0], { g: 'team', k: 0.4 });
        for (i = 0; i < 16; i++) b.box(26, 70, 14, DECK.x0 + 80 + i * (dw - 160) / 15, -60, e[0] + e[1] * 4, { c: 'dark' });
        for (i = 0; i < 2; i++) b.box(dw + 30, 9, 7, cxm, 4.5, e[0] - e[1] * 5, { c: 'dark' });
      });
      [DECK.x0 - 12.4, DECK.x1 + 12.4].forEach(function (x) { b.box(7, 9, dd + 30, x, 4.5, deck.position.z, { c: 'dark' }); });
      var gA = b.build();
      scene.add(new T.Mesh(gA.body, bodyMat));
      var b2 = new M.Builder(1);
      [DECK.z1 + 12.4, DECK.z0 - 12.4].forEach(function (z) {
        b2.box(dw / 2 - 20, 3, 1.2, DECK.x1 - dw / 4, -14, z, { g: 'team', k: 0.9 });
        b2.box(dw / 2 - 60, 1.4, 1.2, DECK.x1 - dw / 4, -34, z, { g: 'team', k: 0.4 });
      });
      var gB = b2.build();
      var m1 = new T.Mesh(gA.glow, glowMat), m2 = new T.Mesh(gB.glow, glowMat);
      scene.add(m1); scene.add(m2);

      // far ground
      var terr = new T.Mesh(new T.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: terrainTexture() }));
      terr.position.set(W / 2, -120, H / 2);
      scene.add(terr);

      // light posts along both long edges, rocks and crystals beyond
      var rnd = mulberry(91), dummy = new T.Object3D();
      function scatter(name, team, list, useGlow) {
        var gm = M.build(name, team);
        var meshes = [];
        if (gm.body) meshes.push(new T.InstancedMesh(gm.body, bodyMat, list.length));
        if (gm.glow && useGlow !== false) meshes.push(new T.InstancedMesh(gm.glow, glowMat, list.length));
        list.forEach(function (p, n) {
          dummy.position.set(p[0], p[1], p[2]); dummy.rotation.set(0, p[3] || 0, 0); dummy.scale.setScalar(p[4] || 1); dummy.updateMatrix();
          meshes.forEach(function (m) { m.setMatrixAt(n, dummy.matrix); });
        });
        meshes.forEach(function (m) { m.frustumCulled = false; scene.add(m); });
      }
      var posts = [];
      for (i = 0; i < 15; i++) {
        var px = DECK.x0 + 100 + i * (dw - 200) / 14;
        posts.push([px, 9, DECK.z0 - 6, -Math.PI / 2, 1.2]);
        posts.push([px, 9, DECK.z1 + 6, Math.PI / 2, 1.2]);
      }
      scatter('lightPost', 0, posts);
      var rocks = [], crystals = [];
      for (i = 0; i < 150; i++) {
        var x = W / 2 + (rnd() - 0.5) * 6200, z = H / 2 + (rnd() - 0.5) * 4400;
        if (x > DECK.x0 - 150 && x < DECK.x1 + 150 && z > DECK.z0 - 150 && z < DECK.z1 + 150) continue;
        if (rnd() < 0.62) rocks.push([x, -120, z, rnd() * TAU, 1.5 + rnd() * 4.5]);
        else crystals.push([x, -120, z, rnd() * TAU, 1.5 + rnd() * 3.5]);
      }
      scatter('rock', 0, rocks);
      scatter('crystal', 0, crystals);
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
    ['foundry', 'reactor', 'turretBase', 'turretHead1', 'turretHead2', 'nexusBase', 'nexusCore', 'nexusRing'].forEach(function (k) {
      structGeo[k] = [M.build(k, 0), M.build(k, 1)];
    });
    var foundryPairs = [pair(structGeo.foundry[0], 44), pair(structGeo.foundry[1], 44)];
    var reactorPairs = [pair(structGeo.reactor[0], 6), pair(structGeo.reactor[1], 6)];
    var corePair = pair(M.build('reactorCore', 0), 12, false);
    var pipPair = pair(M.build('reactorPip', 0), 40, false);
    allPairs.push(foundryPairs[0], foundryPairs[1], reactorPairs[0], reactorPairs[1], corePair, pipPair);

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
    var nexus = [], turrets = [];
    [0, 1].forEach(function (side) {
      var X0 = side === 0 ? D.NEXUS.x : W - D.NEXUS.x;
      var g = new T.Group(); g.position.set(X0, 0, D.NEXUS.y);
      var base = single(structGeo.nexusBase[side]); g.add(base);
      var core = new T.Mesh(structGeo.nexusCore[side].glow, glowMat); core.position.y = 78; g.add(core);
      var r1 = single(structGeo.nexusRing[side]), r2 = single(structGeo.nexusRing[side]);
      r1.position.y = 78; r2.position.y = 78; r2.scale.setScalar(0.72); g.add(r1); g.add(r2);
      var tg = M.TEAM[side].glow;
      var beamMat = new T.MeshBasicMaterial({ color: new T.Color(tg[0] * 0.4, tg[1] * 0.4, tg[2] * 0.4), transparent: true, opacity: 0.3, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
      var beam = new T.Mesh(new T.CylinderGeometry(1.2, 6, 240, 10, 1, true), beamMat); beam.position.y = 78 + 120; g.add(beam);
      var light = new T.PointLight(new T.Color(tg[0], tg[1], tg[2]), 9000, 620, 1.7); light.position.y = 90; g.add(light);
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
    });

    // ------------------------------------------------------------ effects
    var MAXP = 2600;
    var pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pSize = new Float32Array(MAXP);
    var pVel = new Float32Array(MAXP * 3), pBase = new Float32Array(MAXP * 3), pLife = new Float32Array(MAXP), pMax = new Float32Array(MAXP),
      pGrav = new Float32Array(MAXP), pDrag = new Float32Array(MAXP), pSz0 = new Float32Array(MAXP), pGrow = new Float32Array(MAXP);
    var pN = 0;
    var pGeo = new T.BufferGeometry();
    pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3).setUsage(T.DynamicDrawUsage));
    pGeo.setAttribute('pcolor', new T.BufferAttribute(pCol, 3).setUsage(T.DynamicDrawUsage));
    pGeo.setAttribute('size', new T.BufferAttribute(pSize, 1).setUsage(T.DynamicDrawUsage));
    var pMat = new T.ShaderMaterial({
      uniforms: { scale: { value: 800 } },
      vertexShader: 'attribute float size; attribute vec3 pcolor; varying vec3 vColor; uniform float scale;' +
        'void main(){ vColor = pcolor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vColor; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = 1.0 - d * 2.0; gl_FragColor = vec4(vColor * a * a, 1.0); }',
      blending: T.AdditiveBlending, transparent: true, depthWrite: false, depthTest: true
    });
    var points = new T.Points(pGeo, pMat); points.frustumCulled = false; scene.add(points);

    function emit(x, y, z, vx_, vy, vz, life, size, r, g, b, grav, drag, grow) {
      if (pN >= MAXP) return;
      var i = pN++, j = i * 3;
      pPos[j] = x; pPos[j + 1] = y; pPos[j + 2] = z;
      pVel[j] = vx_; pVel[j + 1] = vy; pVel[j + 2] = vz;
      pBase[j] = r; pBase[j + 1] = g; pBase[j + 2] = b;
      pLife[i] = 0; pMax[i] = life; pSz0[i] = size; pGrav[i] = grav || 0; pDrag[i] = drag || 0; pGrow[i] = grow || 0;
    }
    function burst(x, y, z, n, speed, life, size, c, grav, up) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, e = Math.random() * 1.2 - 0.2, sp = speed * (0.3 + Math.random() * 0.7);
        var ce = Math.cos(e);
        emit(x, y, z, Math.cos(a) * ce * sp, Math.sin(e) * sp + (up || 0), Math.sin(a) * ce * sp,
          life * (0.5 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.6), c[0], c[1], c[2], grav === undefined ? 160 : grav, 1.6);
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
            pLife[i] = pLife[last]; pMax[i] = pMax[last]; pSz0[i] = pSz0[last]; pGrav[i] = pGrav[last]; pDrag[i] = pDrag[last]; pGrow[i] = pGrow[last];
          }
          continue;
        }
        var j = i * 3, f = 1 - pLife[i] / pMax[i], damp = 1 - pDrag[i] * dt;
        if (damp < 0) damp = 0;
        pVel[j] *= damp; pVel[j + 1] = pVel[j + 1] * damp - pGrav[i] * dt; pVel[j + 2] *= damp;
        pPos[j] += pVel[j] * dt; pPos[j + 1] += pVel[j + 1] * dt; pPos[j + 2] += pVel[j + 2] * dt;
        if (pPos[j + 1] < 0.6 && pGrav[i] > 0) { pPos[j + 1] = 0.6; pVel[j + 1] *= -0.35; }
        pCol[j] = pBase[j] * f; pCol[j + 1] = pBase[j + 1] * f * f; pCol[j + 2] = pBase[j + 2] * f * f;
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
    var shake = 0;
    var floats = [];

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

    var C_HOT = [3.4, 1.5, 0.35], C_FIRE = [3.2, 0.9, 0.2], C_WHITE = [2.6, 2.6, 2.8], C_TRACER = [3.0, 2.5, 1.3], C_HEAL = [0.4, 2.6, 1.1], C_GOLD = [3.2, 2.2, 0.6], C_SMOKE = [0.35, 0.3, 0.3];
    function teamC(o) { return M.TEAM[sideOf(o)].glow; }

    function explode(x, y, z, size, c) {
      burst(x, y, z, Math.round(9 * size), 110 * size, 0.7, 4.5 * size, C_HOT, 220);
      burst(x, y, z, Math.round(5 * size), 50 * size, 0.45, 8 * size, [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6], 0);
      burst(x, y + 4, z, Math.round(4 * size), 30 * size, 1.1, 14 * size, C_SMOKE, -30);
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
    var selRing = new T.Mesh(new T.RingGeometry(0.9, 1, 40, 1, 0, TAU * 0.8).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(2.4, 2.5, 2.8), toneMapped: false, side: T.DoubleSide }));
    selRing.visible = false; scene.add(selRing);
    var rangeCircle = mkCircle([1.2, 1.3, 1.6]);
    var aimCircle = mkCircle([3, 2.2, 0.8]);
    var aimDisc = new T.Mesh(new T.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(1.6, 1.0, 0.3), transparent: true, opacity: 0.16, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
    aimDisc.visible = false; scene.add(aimDisc);
    var strikeMarks = [];
    for (var sm = 0; sm < 4; sm++) {
      var sg = new T.Group();
      var sl = new T.LineLoop(circGeo, new T.LineBasicMaterial({ color: new T.Color(3.2, 2.2, 0.7), toneMapped: false })); sl.scale.setScalar(D.NUKE.radius); sg.add(sl);
      var sd = new T.Mesh(new T.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.2, 0.3), transparent: true, opacity: 0.25, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
      sg.add(sd);
      var sb = new T.Mesh(new T.CylinderGeometry(3, 3, 1, 8, 1, true), new T.MeshBasicMaterial({ color: new T.Color(3.4, 2.8, 1.6), transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }));
      sg.add(sb);
      sg.visible = false; sg.position.y = 2; scene.add(sg);
      strikeMarks.push({ g: sg, disc: sd, beam: sb });
    }

    // ------------------------------------------------------------- camera
    var cam = { tx: W / 2, tz: H / 2, dist: 2600, pitch: 56 * Math.PI / 180, yaw: 0, fitDist: 2600, fitTz: H / 2 };
    var tanHalf = Math.tan(FOV * Math.PI / 360);
    var v3 = new T.Vector3(), v3b = new T.Vector3();
    var ray = new T.Raycaster(), groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0), ndc = new T.Vector2();

    function placeCamera(tx, tz, dist, pitch, yaw, sx, sy) {
      var cp = Math.cos(pitch), sp = Math.sin(pitch);
      camera.position.set(tx + Math.sin(yaw) * cp * dist + (sx || 0), sp * dist + (sy || 0), tz + Math.cos(yaw) * cp * dist);
      camera.lookAt(tx + (sx || 0), sy || 0, tz);
      camera.updateMatrixWorld();
    }
    function fitCamera() {
      var pts = [[DECK.x0, 0, DECK.z0], [DECK.x1, 0, DECK.z0], [DECK.x0 - 10, 0, DECK.z1 + 14], [DECK.x1 + 10, 0, DECK.z1 + 14], [D.NEXUS.x, 190, D.NEXUS.y], [W - D.NEXUS.x, 190, D.NEXUS.y], [W / 2, 60, DECK.z0]];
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
      for (var it = 0; it < 4; it++) {
        var lo = 300, hi = 12000;
        for (var k = 0; k < 22; k++) {
          dist = (lo + hi) / 2;
          var b = bounds(dist, tz);
          if (b.x > 0.985 || b.y1 - b.y0 > 1.9) lo = dist; else hi = dist;
        }
        dist = hi;
        var bb = bounds(dist, tz);
        tz -= (bb.y0 + bb.y1) / 2 * dist * tanHalf / Math.sin(cam.pitch);
      }
      var wasFit = cam.dist >= cam.fitDist - 1;
      cam.fitDist = dist; cam.fitTz = tz;
      if (wasFit || cam.dist > dist) { cam.dist = dist; cam.tx = W / 2; cam.tz = tz; }
      clampCam();
    }
    function clampCam() {
      var minD = cam.fitDist * 0.2;
      if (cam.dist > cam.fitDist) cam.dist = cam.fitDist;
      if (cam.dist < minD) cam.dist = minD;
      var t = (cam.fitDist - cam.dist) / (cam.fitDist - minD);
      var rx = t * W / 2, rz = t * H / 2;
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
    function gameCam() { placeCamera(cam.tx, cam.tz, cam.dist, cam.pitch, 0); }
    function zoomAt(px, py, factor) {
      gameCam();
      groundAt(px, py, v3b);
      var bx = v3b.x, bz = v3b.z;
      cam.dist /= factor; clampCam(); gameCam();
      groundAt(px, py, v3b);
      cam.tx += bx - v3b.x; cam.tz += bz - v3b.z;
      clampCam(); gameCam();
    }
    function pan(dx, dy) {
      gameCam();
      groundAt(cw / 2, ch / 2, v3b); var ax = v3b.x, az = v3b.z;
      groundAt(cw / 2 - dx, ch / 2 - dy, v3b);
      cam.tx += v3b.x - ax; cam.tz += v3b.z - az;
      clampCam(); gameCam();
    }
    function cellAt(owner, wx, wy) {
      var g = D.GRID;
      var c = Math.floor((D.mirrorX(owner, wx) - g.x0) / g.cell), r = Math.floor((wy - g.y0) / g.cell);
      if (c < 0 || c >= g.cols || r < 0 || r >= g.rows) return null;
      return { c: c, r: r };
    }
    function padAt(owner, wx, wy) {
      for (var p = 0; p < 2; p++) {
        var dx = wx - D.mirrorX(owner, D.TURRET.pads[p].x), dy = wy - D.TURRET.pads[p].y;
        if (dx * dx + dy * dy <= 50 * 50) return p;
      }
      return -1;
    }

    // ------------------------------------------------------------ quality
    var TIERS = [
      { pr: 2, bloom: true, shadow: true, samples: 4 },
      { pr: 1.25, bloom: true, shadow: true, samples: 2 },
      { pr: 1, bloom: true, shadow: false, samples: 0 },
      { pr: 0.75, bloom: false, shadow: false, samples: 0 }
    ];
    var tier = FORCE_Q === 'low' ? 3 : (FORCE_Q === 'mid' ? 1 : ((root.innerWidth * root.innerHeight * Math.pow(Math.min(2, root.devicePixelRatio || 1), 2) > 6.5e6) ? 1 : 0));
    var composer = null, bloomPass = null, slow = 0, emaDt = 16;
    var glc = renderer.getContext();
    var canFloat = !!(glc.getExtension('EXT_color_buffer_float') || glc.getExtension('EXT_color_buffer_half_float'));
    function pixelRatio() { return Math.min(root.devicePixelRatio || 1, TIERS[tier].pr); }
    function buildComposer() {
      if (composer) { if (composer.dispose) composer.dispose(); composer = null; }
      var q = TIERS[tier], pr = pixelRatio();
      renderer.setPixelRatio(pr);
      renderer.setSize(cw, ch, false);
      sun.castShadow = q.shadow;
      if (!q.bloom || !canFloat) return;
      var rt = new T.WebGLRenderTarget(Math.round(cw * pr), Math.round(ch * pr), { type: T.HalfFloatType, samples: q.samples });
      composer = new T.EffectComposer(renderer, rt);
      composer.setPixelRatio(pr); composer.setSize(cw, ch);
      composer.addPass(new T.RenderPass(scene, camera));
      bloomPass = new T.UnrealBloomPass(new T.Vector2(cw * pr, ch * pr), 0.42, 0.5, 1.0);
      composer.addPass(bloomPass);
      composer.addPass(new T.OutputPass());
    }
    function resize() {
      var rect = canvas.getBoundingClientRect();
      var nw = Math.max(1, Math.round(rect.width)), nh = Math.max(1, Math.round(rect.height));
      if (nw === cw && nh === ch) return;
      cw = nw; ch = nh;
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
      buildComposer();
      var dpr = Math.min(2, root.devicePixelRatio || 1);
      overlay.width = Math.round(cw * dpr); overlay.height = Math.round(ch * dpr);
      o2.setTransform(dpr, 0, 0, dpr, 0, 0);
      pMat.uniforms.scale.value = ch * pixelRatio() / (2 * tanHalf);
      fitCamera();
    }
    function watchPerf(dtMs) {
      if (FORCE_Q || document.hidden) return;
      emaDt += (dtMs - emaDt) * 0.05;
      if (emaDt > 30) { if (++slow > 120 && tier < TIERS.length - 1) { tier++; slow = 0; emaDt = 16; cw = 0; resize(); } } else slow = 0;
    }

    // ---------------------------------------------------------- portraits
    var portraitCache = {};
    function renderPortraits() {
      var P = 144;
      var ps = new T.Scene();
      ps.environment = envTex; ps.environmentIntensity = 0.7;
      ps.add(new T.HemisphereLight(0xa9c2ff, 0x241a30, 1.1));
      var key = new T.DirectionalLight(0xfff2e0, 3.2); key.position.set(-40, 80, 60); ps.add(key);
      var back = new T.DirectionalLight(0x5f8cff, 1.6); back.position.set(60, 30, -70); ps.add(back);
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
        var cv = document.createElement('canvas'); cv.width = cv.height = P;
        cv.getContext('2d').drawImage(renderer.domElement, 0, 0);
        portraitCache[k] = cv;
      });
      renderer.setClearColor(BG, 1);
      cw = 0;      // force resize() to restore the real size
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
      states.clear(); pN = 0; bolts.length = 0; rings.length = 0; balls.length = 0; floats.length = 0; shake = 0;
      nexus.forEach(function (n) {
        n.dead = false; n.flash = 0; n.lastHp = D.NEXUS.hp;
        n.base.visible = n.core.visible = n.r1.visible = n.r2.visible = n.beam.visible = true; n.wreck.visible = false;
      });
      cam.dist = cam.fitDist; cam.tx = W / 2; cam.tz = cam.fitTz;
    }
    function setMode(m) { mode = m; }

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
            if (e.k === 'turret') {
              for (var q = 0; q < turrets.length; q++) if (Math.abs(turrets[q].x - x) < 2 && Math.abs(turrets[q].z - z) < 2) { turrets[q].aim = Math.atan2(-(tz - z), tx - x); turrets[q].aimT = time; }
            }
            sy = e.k === 'nexus' ? 78 : (e.k === 'turret' ? 30 : heightOf(e.k));
            ty = e.tair ? 62 : 14;
            var dx = tx - x, dz = tz - z, dl = Math.sqrt(dx * dx + dz * dz) || 1, ux = dx / dl, uz = dz / dl;
            c = teamC(e.o);
            switch (e.k) {
              case 'trooper':
                addBolt(x + ux * 14, sy, z + uz * 14, tx, ty, tz, 0.1, 1.1, 16, C_TRACER);
                emit(x + ux * 16, sy, z + uz * 16, 0, 0, 0, 0.06, 9, 3, 2.4, 1.2, 0, 0);
                break;
              case 'brawler':
                burst(tx - ux * 6, 14, tz - uz * 6, 5, 90, 0.25, 4, c, 200);
                emit(tx - ux * 6, 14, tz - uz * 6, 0, 0, 0, 0.12, 22, c[0], c[1], c[2], 0, 0);
                break;
              case 'scorcher':
                for (var f = 0; f < 9; f++) {
                  var sp = 150 + Math.random() * 90, jx = (Math.random() - 0.5) * 50, jz = (Math.random() - 0.5) * 50;
                  emit(x + ux * 22, 13, z + uz * 22, ux * sp + jx, 10 + Math.random() * 30, uz * sp + jz, 0.42 + Math.random() * 0.2, 9, 3.4, 1.3 + Math.random(), 0.25, -40, 1.4, 2.4);
                }
                break;
              case 'lancer':
                addBolt(x + ux * 30, 26, z + uz * 30, tx, ty, tz, 0.11, 2.2, 30, C_GOLD);
                emit(x + ux * 32, 26, z + uz * 32, 0, 0, 0, 0.08, 16, 3.2, 2.2, 0.6, 0, 0);
                break;
              case 'skewer':
                addBolt(x + ux * 8, 30, z + uz * 8, tx, ty, tz, 0.2, 1.8, 10, C_HOT, { trail: C_FIRE, arc: e.tair ? 0 : 20 });
                break;
              case 'wasp':
                addBolt(x + ux * 12, sy - 2, z + uz * 12, tx, ty, tz, 0.1, 1.4, 22, c);
                break;
              case 'mortar':
                addBolt(x + ux * 10, 32, z + uz * 10, tx, 2, tz, e.d / D.TICK_RATE, 4.2, 6, C_HOT, { arc: 150, trail: C_FIRE });
                burst(x + ux * 10, 32, z + uz * 10, 6, 60, 0.35, 8, C_HOT, 0, 50);
                flashAt(x, 40, z, C_HOT, 9000, 0.15);
                break;
              case 'juggernaut':
                addBolt(x + ux * 42, 27, z + uz * 42, tx, ty, tz, 0.1, 3.4, 26, C_HOT);
                burst(x + ux * 44, 27, z + uz * 44, 5, 70, 0.25, 9, C_HOT, 0);
                break;
              case 'railgun':
                addBolt(x + ux * 34, 16, z + uz * 34, tx, ty, tz, 0.34, 2.6, 0, [c[0] * 1.2 + 1, c[1] * 1.2 + 1, c[2] * 1.2 + 1], { beam: true });
                addBolt(x + ux * 34, 16, z + uz * 34, tx, ty, tz, 0.5, 5.5, 0, [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], { beam: true });
                burst(tx, ty, tz, 8, 110, 0.35, 5, c, 120);
                flashAt(tx, 30, tz, c, 14000, 0.2);
                break;
              case 'dreadnought':
                var sd2 = (Math.random() < 0.5 ? 1 : -1) * 6;
                addBolt(x + ux * 14 - uz * sd2, sy - 2, z + uz * 14 + ux * sd2, tx, ty, tz, 0.09, 1.5, 26, c);
                break;
              case 'nexus':
                addBolt(x, 78, z, tx, ty, tz, 0.12, 3.2, 40, [c[0] * 1.3, c[1] * 1.3, c[2] * 1.3]);
                burst(tx, ty, tz, 4, 70, 0.25, 5, c, 100);
                break;
              case 'turret':
                addBolt(x + ux * 40, 27, z + uz * 40, tx, ty, tz, 0.1, 2.6, 30, [c[0] * 1.2, c[1] * 1.2, c[2] * 1.2]);
                emit(x + ux * 42, 27, z + uz * 42, 0, 0, 0, 0.07, 18, c[0], c[1], c[2], 0, 0);
                break;
            }
            break;
          case 'splash':
            x = vx(e.x); z = e.y;
            if (e.k === 'mortar') { explode(x, 4, z, 1.5, C_HOT); addRing(x, z, 8, e.r * 1.1, 0.45, [1.5, 0.7, 0.2]); flashAt(x, 30, z, C_HOT, 16000, 0.25); }
            else if (e.k === 'juggernaut') { explode(x, 6, z, 0.9, C_HOT); }
            else if (e.k === 'turret') { addRing(x, z, 4, e.r, 0.3, teamC(e.o)); burst(x, 8, z, 5, 70, 0.3, 5, teamC(e.o), 120); }
            break;
          case 'boom':
            x = vx(e.x); z = e.y;
            explode(x, 8, z, 1.7, teamC(e.o)); addRing(x, z, 8, 66, 0.4, [1.6, 0.75, 0.2]); addBall(x, 10, z, 6, 30, 0.28, [1.4, 0.6, 0.15]);
            break;
          case 'die':
            x = vx(e.x); z = e.y;
            var big = U[e.k].r > 14, hy = heightOf(e.k);
            explode(x, hy, z, big ? 2.6 : (U[e.k].r > 10 ? 1.1 : 0.75), teamC(e.o));
            if (big) { shake = Math.max(shake, 4); burst(x, hy, z, 16, 200, 1.0, 6, teamC(e.o), 260); }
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
            burst(x, 20, z, 150, 520, 1.5, 12, C_HOT, 240, 120);
            burst(x, 20, z, 60, 200, 2.2, 26, C_FIRE, -20, 60);
            flashAt(x, 160, z, [3.5, 2.6, 1.6], 900000, 0.9);
            shake = 16;
            break;
          case 'income':
            if (e.o === viewer && session.me >= 0) {
              var nxs = S.nexusOf(session.state, e.o);
              floats.push({ x: nxs.x, y: nxs.y, h: 170, text: '+' + e.n, t: 0, life: 1.6, size: 26 });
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
            break;
          case 'turretDown':
            x = vx(e.x); z = e.y;
            explode(x, 20, z, 3.2, teamC(e.o)); addRing(x, z, 10, 110, 0.7, C_HOT); shake = Math.max(shake, 7);
            break;
          case 'end':
            if (e.w === 0 || e.w === 1) {
              var n = nexus[sideOf(1 - e.w)];
              n.dead = true; n.deathT = time;
              shake = 24;
            }
            break;
        }
      }
    }

    // --------------------------------------------------------------- frame
    function drawUnits(st, dt) {
      var units = st.units, k = 1 - Math.exp(-dt * 16), kr = 1 - Math.exp(-dt * 9);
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
          y += Math.abs(Math.sin(time * 9 + u.id)) * 1.3;      // walking bob
        }
        if (s.recoil > 0) s.recoil = Math.max(0, s.recoil - dt * 7);
        var rc = s.recoil * (def.r > 14 ? 3 : 1.6);
        var grow = Math.min(1, 0.25 + (time - s.born) * 3) * (def.r > 14 ? 1.05 : 1.18);   // drawn slightly oversize so small units read at full zoom-out
        eul.set(bank, s.yaw, pitch, 'YZX'); quat.setFromEuler(eul);
        pos.set(s.vx - Math.cos(s.yaw) * rc, y, s.y + Math.sin(s.yaw) * rc);
        scl.set(grow, grow, grow);
        mtx.compose(pos, quat, scl);
        put(unitPairs[u.k][sideOf(u.o)], mtx);
        if (u.hp < def.hp) hpList.push(s.vx, y + inf.h + 7, s.y, u.hp / def.hp, def.r);
        // engine and idle sparkle
        if (inf.fly && (frameNo + u.id) % 3 === 0 && pN < MAXP - 300) {
          var back = u.k === 'dreadnought' ? 27 : 14;
          emit(s.vx - Math.cos(s.yaw) * back, y - 1, s.y + Math.sin(s.yaw) * back, 0, -6, 0, 0.28, u.k === 'dreadnought' ? 8 : 5, 3.0, 1.3, 0.3, 0, 0);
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
              mtx.makeTranslation(X, 1.2, Z); plotMesh.setMatrixAt(nPlots, mtx);
              var pulse = 0.045 + 0.025 * Math.sin(time * 4 + c * 0.6 + r * 0.4);
              col.setRGB(tg[0] * pulse, tg[1] * pulse, tg[2] * pulse); plotMesh.setColorAt(nPlots, col); nPlots++;
            }
            continue;
          }
          var prog = b.build > 0 ? 1 - b.build / D.BUILD_TICKS : 1;
          var sy = 0.12 + 0.88 * prog;
          quat.identity(); pos.set(X, 0, Z); scl.set(1, sy, 1); mtx.compose(pos, quat, scl);
          if (b.u === 'reactor') {
            put(reactorPairs[side], mtx);
            if (b.build === 0) {
              eul.set(0, time * 0.9 + i, 0); quat.setFromEuler(eul);
              pos.set(X, 46 + Math.sin(time * 1.6 + i) * 2.4, Z); scl.set(1, 1, 1); mtx.compose(pos, quat, scl); put(corePair, mtx);
              for (var l = 0; l < b.lvl; l++) {
                var a = time * 1.3 + l * TAU / b.lvl + i;
                eul.set(0, -a, 0); quat.setFromEuler(eul);
                pos.set(X + Math.cos(a) * 21, 46 + Math.sin(time * 2 + l) * 3, Z + Math.sin(a) * 21); mtx.compose(pos, quat, scl); put(pipPair, mtx);
              }
            }
          } else {
            put(foundryPairs[side], mtx);
            var def = U[b.u], inf = M.UNIT_INFO[b.u];
            if (b.build === 0) {
              var ds = def.r > 14 ? 0.62 : (b.u === 'lancer' || b.u === 'railgun' || b.u === 'mortar' ? 0.8 : 1);
              eul.set(0, time * 0.5 + i * 0.7, 0); quat.setFromEuler(eul);
              pos.set(X, (inf.fly ? 22 : (b.u === 'burster' ? 19 : 9.6)) + Math.sin(time * 1.5 + i) * 1.2, Z); scl.set(ds, ds, ds);
              mtx.compose(pos, quat, scl); put(unitPairs[b.u][side], mtx);
              // wave timer
              var frac = (st.tick % def.periodTicks) / def.periodTicks;
              quat.identity(); pos.set(X - 26, 3, Z + 33.5); scl.set(Math.max(0.5, 52 * frac), 1, 1); mtx.compose(pos, quat, scl);
              bars.setMatrixAt(nBars, mtx);
              var hot = frac > 0.92 ? 2 : 1;
              col.setRGB(tg[0] * 0.8 * hot, tg[1] * 0.8 * hot, tg[2] * 0.8 * hot); bars.setColorAt(nBars, col); nBars++;
            }
          }
          if (b.build > 0) {
            if ((frameNo + i) % 3 === 0) emit(X + (Math.random() - 0.5) * 50, 2 + Math.random() * 20 * prog, Z + (Math.random() - 0.5) * 50, 0, 50, 0, 0.5, 4, tg[0], tg[1], tg[2], 0, 0.4);
            quat.identity(); pos.set(X - 26, 3, Z + 33.5); scl.set(Math.max(0.5, 52 * prog), 1, 1); mtx.compose(pos, quat, scl);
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
          }
        }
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
          nv.beam.material.opacity = 0.24 + 0.08 * Math.sin(time * 3 + o) + (nv.flash > 0 ? 0.3 : 0);
          nv.light.intensity = 9000 * pul;
          if (hurt > 0.5 && frameNo % 4 === 0) emit(nv.x + (Math.random() - 0.5) * 100, 20 + Math.random() * 50, D.NEXUS.y + (Math.random() - 0.5) * 100, 0, 30, 0, 1.2, 18, 0.4, 0.34, 0.34, -20, 0.3, 1.5);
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
              flashAt(nv.x, 160, D.NEXUS.y, [3.5, 2.8, 2.0], 1200000, 1.2);
              shake = 30;
            }
          } else if (frameNo % 5 === 0) {
            emit(nv.x + (Math.random() - 0.5) * 120, 14, D.NEXUS.y + (Math.random() - 0.5) * 120, 0, 40, 0, 2.2, 26, 0.5, 0.36, 0.3, -18, 0.2, 1.6);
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
          mtx.makeTranslation(vx(cc2.x), 1.4, cc2.y); plotMesh.setMatrixAt(nPlots, mtx);
          col.setRGB(tgm[0] * 0.3, tgm[1] * 0.3, tgm[2] * 0.3); plotMesh.setColorAt(nPlots, col); nPlots++;
        }
        if (ui.selected) {
          var sx, sz, sr;
          if (ui.selected.pad !== undefined) {
            var tt = S.turretOf(st, meIdx, ui.selected.pad); sx = vx(tt.x); sz = tt.y; sr = 46;
            if (tt.lvl > 0) { rangeCircle.visible = true; rangeCircle.position.set(sx, 2, sz); rangeCircle.scale.setScalar(D.TURRET.levels[tt.lvl - 1].range + tt.r); }
          } else { cc2 = D.cellCenter(meIdx, ui.selected.c, ui.selected.r); sx = vx(cc2.x); sz = cc2.y; sr = 44; }
          selRing.visible = true; selRing.position.set(sx, 2.4, sz); selRing.scale.setScalar(sr); selRing.rotation.y = time * 1.6;
        }
        if (ui.placing && ui.mouse) {
          if (ui.placing === 'strike') {
            aimCircle.visible = aimDisc.visible = true;
            aimCircle.position.set(vx(ui.mouse.x), 2.4, ui.mouse.y); aimCircle.scale.setScalar(D.NUKE.radius);
            aimDisc.position.copy(aimCircle.position); aimDisc.scale.setScalar(D.NUKE.radius);
          } else if (ui.placing === 'turret') {
            var pad = padAt(meIdx, ui.mouse.x, ui.mouse.y);
            if (pad >= 0) {
              var tp2 = S.turretOf(st, meIdx, pad);
              rangeCircle.visible = true; rangeCircle.position.set(vx(tp2.x), 2, tp2.y); rangeCircle.scale.setScalar(D.TURRET.levels[0].range + tp2.r);
              selRing.visible = true; selRing.position.set(vx(tp2.x), 2.4, tp2.y); selRing.scale.setScalar(46); selRing.rotation.y = time * 1.6;
            }
          } else {
            var cell = cellAt(meIdx, ui.mouse.x, ui.mouse.y);
            if (cell && nPlots < 48) {
              var free = !me.grid[D.cellIndex(cell.c, cell.r)];
              for (j = 0; j < pend.length; j++) if (pend[j].t === 'b' && pend[j].c === cell.c && pend[j].r === cell.r) free = false;
              cc2 = D.cellCenter(meIdx, cell.c, cell.r);
              mtx.makeTranslation(vx(cc2.x), 1.6, cc2.y); plotMesh.setMatrixAt(nPlots, mtx);
              if (free) col.setRGB(0.16, 0.75, 0.34); else col.setRGB(0.9, 0.12, 0.15);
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
        mk.g.position.set(vx(nk.x), 2.2, nk.y);
        mk.disc.scale.setScalar(Math.max(1, D.NUKE.radius * a2));
        mk.disc.material.opacity = 0.12 + 0.3 * a2;
        var top = 1600 * (1 - a2);
        mk.beam.scale.set(1 + a2 * 2, 420, 1 + a2 * 2); mk.beam.position.y = top + 210;
        if (frameNo % 2 === 0) emit(vx(nk.x), top, nk.y, 0, 0, 0, 0.4, 30, 3.4, 2.4, 1.0, 0, 0);
      }
    }

    function drawFx(dt) {
      var keep = 0, i, f, a, n = 0;
      for (i = 0; i < bolts.length; i++) {
        f = bolts[i]; f.t += dt;
        if (f.t >= f.life) {
          if (f.arc > 100) { /* mortar shells explode through the sim's splash event */ }
          continue;
        }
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
          if (f.trail) emit(px, py, pz, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 0.35, f.w * 2.4, f.trail[0], f.trail[1], f.trail[2], 0, 0.5);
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

      flashes.forEach(function (l) {
        var d = l.userData;
        if (d.t < d.life) { d.t += dt; var q = Math.max(0, 1 - d.t / d.life); l.intensity = d.peak * q * q; } else l.intensity = 0;
      });
      updateParticles(dt);
    }

    function drawOverlay(dt) {
      o2.clearRect(0, 0, cw, ch);
      if (mode !== 'game') return;
      var pxPerUnit = ch / (2 * cam.dist * tanHalf), i;
      for (i = 0; i < hpList.length; i += 5) {
        v3.set(hpList[i], hpList[i + 1], hpList[i + 2]).project(camera);
        if (v3.z > 1) continue;
        var sx = (v3.x * 0.5 + 0.5) * cw, sy = (-v3.y * 0.5 + 0.5) * ch, frac = Math.max(0, Math.min(1, hpList[i + 3])), r = hpList[i + 4];
        var w, h;
        if (r < 0) { w = Math.max(40, -r * 2 * pxPerUnit); h = r < -50 ? 7 : 4; }
        else { w = Math.max(16, Math.min(70, r * 3 * pxPerUnit)); h = 3; }
        o2.fillStyle = 'rgba(5,8,16,0.8)'; o2.fillRect(sx - w / 2 - 1, sy - 1, w + 2, h + 2);
        o2.fillStyle = r < 0 ? (hpList[i] < W / 2 ? '#4cc2ff' : '#ff7448') : (frac > 0.5 ? '#7dff9a' : (frac > 0.25 ? '#ffd35a' : '#ff5d5d'));
        o2.fillRect(sx - w / 2, sy, w * frac, h);
      }
      var keep = 0;
      o2.textAlign = 'center'; o2.textBaseline = 'middle';
      for (i = 0; i < floats.length; i++) {
        var f = floats[i]; f.t += dt;
        if (f.t >= f.life) continue;
        floats[keep++] = f;
        var a = f.t / f.life, p = toScreen(f.x, f.y, f.h + a * 50);
        o2.globalAlpha = a < 0.7 ? 1 : (1 - a) / 0.3;
        o2.font = '700 ' + f.size + 'px "Chakra Petch", sans-serif';
        o2.fillStyle = 'rgba(0,0,0,0.7)'; o2.fillText(f.text, p.x + 1.5, p.y + 1.5);
        o2.fillStyle = '#f3c04b'; o2.fillText(f.text, p.x, p.y);
      }
      floats.length = keep; o2.globalAlpha = 1;
    }

    var menuX = W / 2;
    function frame(now, ui) {
      if (!session) return;
      var rawDt = lastNow ? now - lastNow : 16;
      var dt = Math.min(0.1, rawDt / 1000);
      lastNow = now; time += dt; frameNo++;
      watchPerf(rawDt);
      var st = session.state;

      // camera
      var sx = 0, sy = 0;
      if (shake > 0.2) { sx = (Math.random() - 0.5) * shake * 2; sy = (Math.random() - 0.5) * shake * 2; shake *= Math.pow(0.02, dt); } else shake = 0;
      if (mode === 'menu') {
        var sum = 0, cnt = 0;
        for (var i = 0; i < st.units.length; i += 3) { sum += st.units[i].x; cnt++; }
        var front = cnt ? sum / cnt : W / 2;
        menuX += (front - menuX) * (1 - Math.exp(-dt * 0.5));
        var visW = 2 * 1150 * tanHalf * camera.aspect;
        placeCamera(menuX - visW * 0.17, H / 2 + 40, 1150, 0.62, Math.sin(time * 0.07) * 0.3, sx, sy);
      } else {
        placeCamera(cam.tx, cam.tz, cam.dist, cam.pitch, 0, sx, sy);
      }

      drawUnits(st, dt);
      drawBases(st, ui, dt);
      for (var a = 0; a < allPairs.length; a++) flush(allPairs[a]);
      drawFx(dt);

      if (composer) composer.render(dt); else renderer.render(scene, camera);
      drawOverlay(dt);

      if (frameNo % 240 === 0) states.forEach(function (v, id) { if (v.seen < frameNo - 2) states.delete(id); });
    }

    var api = {
      resize: resize, setSession: setSession, setMode: setMode, frame: frame, onEvents: onEvents,
      toWorld: toWorld, toScreen: toScreen, zoomAt: zoomAt, pan: pan,
      cellAt: cellAt, padAt: padAt,
      isZoomed: function () { return cam.dist < cam.fitDist - 1; },
      portrait: function (k) { return portraitCache[k] || null; },
      debug: { cam: cam, scene: scene, renderer: renderer, tier: function () { return tier; } }
    };
    renderPortraits();
    resize();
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
