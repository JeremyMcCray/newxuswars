/* Nexus Clash — computer opponent.
   It plays through the same commands a human sends, and only reads what a
   human could see on screen (both build grids, unit positions, incomes). */
(function (root) {
  'use strict';

  var D = root.NXData || require('./data.js');
  var S = root.NXSim || require('./sim.js');
  var U = D.UNITS;
  var AI = {};

  var LEVELS = {
    easy:   { think: 130, noise: 1.0, counter: 0.1, spread: 0.5, eco: 0.35, nuke: false, sell: false, research: 0.25, label: 'Easy' },
    normal: { think: 40, noise: 0.35, counter: 0.8, spread: 0.5, eco: 0.85, nuke: true, sell: false, research: 0.8, label: 'Normal' },
    hard:   { think: 30, noise: 0.3, counter: 1.0, spread: 0.9, eco: 1.0, nuke: true, sell: true, research: 1.0, label: 'Hard' }
  };
  AI.LEVELS = LEVELS;

  // ---- matchup table: how well one building of A trades against one of B, per mineral ----
  function dps(a, b) {
    if (a.heal) return 0;
    if (b.air ? !a.hitsAir : !a.hitsGround) return 0;
    var raw = a.dmg;
    if (a.bonus && (a.bonus.vs === b.cls || (a.bonus.vs === 'air' && b.air))) raw += a.bonus.amt;
    var v = Math.max(1, raw - b.armor);
    if (a.suicide) return v * 0.5 * (a.splash ? 1.8 : 1);       // one bang per life
    var mobility = a.range < 40 && !b.air ? 0.8 : 1;              // melee wastes time walking
    return v / a.cd * (a.splash ? 1.7 : 1) * mobility;
  }
  var MATCH = {};
  D.UNIT_KEYS.forEach(function (ka) {
    MATCH[ka] = {};
    D.UNIT_KEYS.forEach(function (kb) {
      var a = U[ka], b = U[kb];
      var sa = Math.sqrt(dps(a, b) * a.hp) * a.count / a.period / a.cost;
      var sb = Math.sqrt(dps(b, a) * b.hp) * b.count / b.period / b.cost;
      var r;
      if (sa === 0 && sb === 0) r = 1;
      else if (sb === 0) r = 3;
      else r = sa / sb;
      MATCH[ka][kb] = Math.max(0.25, Math.min(3, r));
    });
  });
  AI.MATCH = MATCH;

  var FRONT = { brawler: 1, juggernaut: 1, scorcher: 1, burster: 1 };
  var BASE_PREF = {
    trooper: 1.0, brawler: 1.0, scorcher: 0.75, lancer: 0.85, burster: 0.6, skewer: 0.45,
    wasp: 0.95, mortar: 0.9, mender: 0.5, juggernaut: 1.15, railgun: 0.8, dreadnought: 1.15
  };

  function mkRng(seed) {
    var s = seed | 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function census(p) {
    var c = { count: {}, total: 0, supply: 0, reactors: [], prod: 0, free: [] };
    D.UNIT_KEYS.forEach(function (k) { c.count[k] = 0; });
    for (var i = 0; i < p.grid.length; i++) {
      var b = p.grid[i];
      if (!b) { c.free.push(i); continue; }
      if (b.u === 'reactor') { c.reactors.push({ i: i, b: b }); continue; }
      c.count[b.u]++; c.prod++; c.supply += U[b.u].supply;
    }
    return c;
  }

  AI.create = function (me, level, seed) {
    var L = LEVELS[level] || LEVELS.normal;
    var rng = mkRng((seed | 0) ^ 0x51ed27 ^ (me * 977));
    var foe = 1 - me;
    var nextThink = 30 + Math.floor(rng() * 20);
    var saveFor = null;     // unit key the AI is saving up for
    var lastNukeTick = -9999;

    function pickCell(st, key, mine) {
      if (!mine.free.length) return -1;
      var cols = D.GRID.cols;
      var want;
      if (key === 'reactor') want = 0;
      else {
        var d = U[key];
        if (FRONT[key]) want = cols - 1;
        else if (d.air || d.heal) want = 1;
        else if (d.range >= 300) want = 1;
        else want = 3;
      }
      var best = -1, bestScore = 1e9;
      for (var n = 0; n < mine.free.length; n++) {
        var idx = mine.free[n];
        var c = idx % cols, r = (idx - c) / cols;
        var score = Math.abs(c - want) * 2 + Math.abs(r - 3) * 0.6 + rng() * 2.2;
        if (score < bestScore) { bestScore = score; best = idx; }
      }
      return best;
    }

    function threat(st) {
      // enemy vs friendly unit "value" near my nexus
      var nx = S.nexusOf(st, me);
      var foeV = 0, myV = 0, cx = 0, cy = 0, cn = 0;
      for (var i = 0; i < st.units.length; i++) {
        var u = st.units[i];
        var dx = u.x - nx.x;
        if (dx < 0) dx = -dx;
        if (dx > 1150) continue;
        var d = U[u.k];
        var v = d.cost * d.period / (20 * d.count) * (u.hp / d.hp);
        if (u.o === me) myV += v;
        else { foeV += v; cx += u.x; cy += u.y; cn++; }
      }
      return { foe: foeV, mine: myV, n: cn };
    }

    function bestNukeSpot(st) {
      var nx = S.nexusOf(st, me);
      var best = null, bestV = 0;
      var R2 = D.NUKE.radius * D.NUKE.radius;
      for (var i = 0; i < st.units.length; i += 2) {
        var a = st.units[i];
        if (a.o === me) continue;
        var ax = a.x - nx.x; if (ax < 0) ax = -ax;
        if (ax > 1300) continue;
        var v = 0;
        for (var j = 0; j < st.units.length; j++) {
          var b = st.units[j];
          if (b.o === me) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          if (dx * dx + dy * dy > R2) continue;
          var d = U[b.k];
          v += d.cost * d.period / (20 * d.count) * Math.min(1, b.hp / D.NUKE.dmg + 0.35);
        }
        if (v > bestV) { bestV = v; best = a; }
      }
      return best ? { x: best.x, y: best.y, v: bestV } : null;
    }

    function chooseUnit(st, p, mine, theirs) {
      var foeSupply = Math.max(1, theirs.supply);
      var myTotal = Math.max(1, mine.supply);
      var foeAir = 0;
      var k;
      D.UNIT_KEYS.forEach(function (kk) { if (U[kk].air) foeAir += theirs.count[kk] * U[kk].supply; });
      foeAir /= foeSupply;
      var myAA = 0, myFront = 0, myMender = 0;
      D.UNIT_KEYS.forEach(function (kk) {
        var sup = mine.count[kk] * U[kk].supply;
        if (U[kk].hitsAir) myAA += sup;
        if (FRONT[kk]) myFront += sup;
        if (U[kk].heal) myMender += sup;
      });
      myAA /= myTotal; myFront /= myTotal; myMender /= myTotal;

      var best = null, bestScore = -1e9;
      for (var n = 0; n < D.UNIT_KEYS.length; n++) {
        k = D.UNIT_KEYS[n];
        var d = U[k];
        if (d.tier > p.tier) continue;
        if (mine.supply + d.supply > D.SUPPLY_CAP) continue;
        var score = BASE_PREF[k];
        if (theirs.prod > 0) {
          var m = 0;
          for (var q = 0; q < D.UNIT_KEYS.length; q++) {
            var kb = D.UNIT_KEYS[q];
            if (!theirs.count[kb]) continue;
            m += theirs.count[kb] * U[kb].supply / foeSupply * Math.log(MATCH[k][kb]);
          }
          score += m * 0.9 * L.counter;
        }
        if (d.hitsAir && foeAir > myAA * 0.8) score += (foeAir * 2.2 + 0.2) * L.counter * (k === 'skewer' ? 1.3 : 1);
        if (!d.hitsAir && !d.heal && foeAir > 0.3) score -= 0.4 * L.counter;
        if (FRONT[k] && k !== 'burster' && myFront < 0.3) score += 0.45;
        if (d.heal) score += (mine.prod >= 6 && myMender < 0.1) ? 0.5 : -0.6;
        if (d.tier === 1 && p.tier === 3 && mine.prod > 12) score -= 0.25;
        // do not pile everything into one building type
        score -= L.spread * (mine.count[k] * d.supply / myTotal);
        score += (rng() - 0.5) * 2 * L.noise;
        if (score > bestScore) { bestScore = score; best = k; }
      }
      return best;
    }

    function think(st) {
      var out = [];
      var p = st.players[me], q = st.players[foe];
      var mine = census(p), theirs = census(q);
      var money = p.minerals;
      var th = threat(st);
      var danger = th.foe > 60 && th.foe > th.mine * 1.25;
      var nexus = S.nexusOf(st, me);
      var hurtBase = nexus.hp < nexus.maxHp * 0.97;
      var i, cell, col, row;

      function spend(cmd, cost) { out.push(cmd); money -= cost; }

      // --- emergency: orbital strike on a push that is winning at my door
      if (L.nuke && p.nukes > 0 && st.tick - lastNukeTick > 200 && danger && (th.foe > 320 || nexus.hp < nexus.maxHp * 0.7)) {
        var spot = bestNukeSpot(st);
        if (spot && (spot.v > 220 || (nexus.hp < nexus.maxHp * 0.45 && spot.v > 90))) {
          out.push({ t: 'n', x: spot.x, y: spot.y });
          lastNukeTick = st.tick;
        }
      }

      // --- turrets when the base is taking hits or a push keeps arriving
      if ((danger && th.foe > 150) || hurtBase) {
        for (i = 0; i < 2; i++) {
          var tr = S.turretOf(st, me, i);
          if (tr.lvl === 0 && money >= D.TURRET.cost) { spend({ t: 't', p: i }, D.TURRET.cost); break; }
          if (tr.lvl === 1 && tr.build === 0 && money >= D.TURRET.upCost + 100 && p.income > 120) { spend({ t: 'u', p: i }, D.TURRET.upCost); break; }
        }
      }

      // --- tech
      if (p.tier === 1 && mine.prod >= 4 && money >= D.RESEARCH.t.costs[0] && !danger && rng() < L.research) {
        spend({ t: 'r', k: 't' }, D.RESEARCH.t.costs[0]);
      } else if (p.tier === 2 && mine.prod >= 9 && p.income >= 90 && money >= D.RESEARCH.t.costs[1] && !danger && rng() < L.research) {
        spend({ t: 'r', k: 't' }, D.RESEARCH.t.costs[1]);
      }

      // --- economy: reactors and their upgrades
      var wantReactors = Math.min(D.REACTOR.max, Math.floor((mine.prod + 1) / 2 * L.eco + 0.01));
      if (!danger && mine.reactors.length < wantReactors && money >= D.REACTOR.cost && mine.free.length > 0) {
        cell = pickCell(st, 'reactor', mine);
        if (cell >= 0) {
          col = cell % D.GRID.cols; row = (cell - col) / D.GRID.cols;
          spend({ t: 'b', u: 'reactor', c: col, r: row }, D.REACTOR.cost);
          mine.free.splice(mine.free.indexOf(cell), 1);
        }
      }
      if (!danger && mine.reactors.length === D.REACTOR.max && rng() < L.eco) {
        var lowest = null;
        for (i = 0; i < mine.reactors.length; i++) {
          var rb = mine.reactors[i];
          if (rb.b.build === 0 && rb.b.lvl <= D.REACTOR.upCosts.length && (!lowest || rb.b.lvl < lowest.b.lvl)) lowest = rb;
        }
        if (lowest) {
          var upc = D.REACTOR.upCosts[lowest.b.lvl - 1];
          var needProd = lowest.b.lvl === 1 ? 6 : (lowest.b.lvl === 2 ? 11 : 16);
          if (mine.prod >= needProd && money >= upc) {
            col = lowest.i % D.GRID.cols; row = (lowest.i - col) / D.GRID.cols;
            spend({ t: 'u', c: col, r: row }, upc);
          }
        }
      }

      // --- army
      var capped = mine.supply >= D.SUPPLY_CAP || mine.free.length === 0;
      var guard = 0;
      while (!capped && guard++ < 4) {
        var key = saveFor && U[saveFor].tier <= p.tier && mine.supply + U[saveFor].supply <= D.SUPPLY_CAP ? saveFor : chooseUnit(st, p, mine, theirs);
        if (!key) { capped = true; break; }
        var def = U[key];
        if (money < def.cost) {
          // save for it if it is within reach, otherwise settle for something cheaper
          if (!danger && def.cost - money <= p.income * 2.5 && L.noise < 0.6) { saveFor = key; break; }
          saveFor = null;
          var alt = null;
          for (i = 0; i < D.UNIT_KEYS.length; i++) {
            var ak = D.UNIT_KEYS[i], ad = U[ak];
            if (ad.tier <= p.tier && ad.cost <= money && mine.supply + ad.supply <= D.SUPPLY_CAP && !ad.heal &&
                (!alt || MATCH_SUM(ak, theirs) > MATCH_SUM(alt, theirs))) alt = ak;
          }
          if (!alt || !danger) break;
          key = alt; def = U[key];
        }
        cell = pickCell(st, key, mine);
        if (cell < 0) break;
        col = cell % D.GRID.cols; row = (cell - col) / D.GRID.cols;
        spend({ t: 'b', u: key, c: col, r: row }, def.cost);
        mine.free.splice(mine.free.indexOf(cell), 1);
        mine.count[key]++; mine.prod++; mine.supply += def.supply;
        saveFor = null;
        if (mine.supply >= D.SUPPLY_CAP) break;
      }

      // --- research with spare money
      var nearCap = mine.supply >= D.SUPPLY_CAP - 6 || mine.free.length <= 2;
      if (rng() < L.research && (nearCap || (p.income >= 150 && money > 500))) {
        var wl = p.w, al = p.a;
        var rk = wl <= al ? 'w' : 'a';
        var lvl = rk === 'w' ? wl : al;
        if (lvl < D.RESEARCH[rk].costs.length && money >= D.RESEARCH[rk].costs[lvl]) {
          spend({ t: 'r', k: rk }, D.RESEARCH[rk].costs[lvl]);
        }
      }

      // --- at the cap with money to burn: swap a cheap building for a heavy one
      if (L.sell && nearCap && p.tier >= 3 && money > 600) {
        var worst = -1, worstScore = 1e9;
        for (i = 0; i < p.grid.length; i++) {
          var b = p.grid[i];
          if (!b || b.u === 'reactor' || b.build > 0 || U[b.u].tier !== 1) continue;
          var sc = MATCH_SUM(b.u, theirs) + rng() * 0.2;
          if (sc < worstScore) { worstScore = sc; worst = i; }
        }
        if (worst >= 0) {
          col = worst % D.GRID.cols; row = (worst - col) / D.GRID.cols;
          out.push({ t: 's', c: col, r: row });
        }
      }
      return out;
    }

    function MATCH_SUM(k, theirs) {
      var m = 0, tot = 0;
      for (var q = 0; q < D.UNIT_KEYS.length; q++) {
        var kb = D.UNIT_KEYS[q];
        if (!theirs.count[kb]) continue;
        var w = theirs.count[kb] * U[kb].supply;
        m += w * Math.log(MATCH[k][kb]); tot += w;
      }
      return tot ? m / tot : 0;
    }

    return {
      level: level,
      // Call every tick; returns commands to apply now (usually none).
      update: function (st) {
        if (st.winner >= 0 || st.tick < nextThink) return null;
        nextThink = st.tick + L.think + Math.floor(rng() * 6);
        var cmds = think(st);
        return cmds.length ? cmds : null;
      }
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.NXAI = AI;
})(typeof self !== 'undefined' ? self : this);
