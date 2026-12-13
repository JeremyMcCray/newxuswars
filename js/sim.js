/* Nexus Clash — deterministic simulation.
   Both players run this with the same seed and the same commands on the same
   ticks, so only commands travel over the network. To keep that true:
   - no Math.random, Date, or trig/pow/exp (only + - * / and Math.sqrt)
   - every loop iterates arrays in a fixed order
   - the whole state is plain JSON (it can be snapshotted and re-sent) */
(function (root) {
  'use strict';

  var D = root.NXData || require('./data.js');
  var U = D.UNITS;
  var S = {};

  var W = D.WORLD_W, H = D.WORLD_H;
  var CELL = 64;
  var GC = Math.ceil(W / CELL) + 1;
  var GR = Math.ceil(H / CELL) + 1;
  var STRUCT_ID_MAX = 6;       // ids 1..6 are structures, units start at 100

  // scratch buffers (not part of the state)
  var cells = [];
  for (var ci = 0; ci < GC * GR; ci++) cells.push([]);
  var byId = new Map();
  var unitCount = [0, 0];

  // ------------------------------------------------------------------ state
  function mkPlayer() {
    var grid = [];
    for (var i = 0; i < D.GRID_CELLS; i++) grid.push(null);
    return {
      minerals: D.START_MINERALS, income: D.BASE_INCOME, supply: 0,
      tier: 1, w: 0, a: 0, nukes: D.NUKE.count, grid: grid,
      kills: 0, lost: 0, earned: D.START_MINERALS, spent: 0, spawned: 0
    };
  }

  S.createState = function (seed) {
    var st = {
      v: D.VERSION, tick: 0, rng: seed | 0, nextId: 100, winner: -1,
      players: [mkPlayer(), mkPlayer()],
      structs: [], units: [], hits: [], nukes: []
    };
    for (var o = 0; o < 2; o++) {
      st.structs.push({
        id: o + 1, o: o, kind: 'nexus', x: D.mirrorX(o, D.NEXUS.x), y: D.NEXUS.y,
        r: D.NEXUS.r, hp: D.NEXUS.hp, maxHp: D.NEXUS.hp, lvl: 1, build: 0, cd: 0
      });
    }
    for (o = 0; o < 2; o++) {
      for (var p = 0; p < 2; p++) {
        st.structs.push({
          id: 3 + o * 2 + p, o: o, kind: 'turret', pad: p,
          x: D.mirrorX(o, D.TURRET.pads[p].x), y: D.TURRET.pads[p].y,
          r: D.TURRET.r, hp: 0, maxHp: D.TURRET.levels[0].hp, lvl: 0, build: 0, cd: 0
        });
      }
    }
    return st;
  };

  S.nexusOf = function (st, o) { return st.structs[o]; };
  S.turretOf = function (st, o, pad) { return st.structs[2 + o * 2 + pad]; };

  function rnd(st) {
    st.rng = (st.rng + 0x6D2B79F5) | 0;
    var t = st.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function recalc(p) {
    var inc = D.BASE_INCOME, sup = 0;
    for (var i = 0; i < p.grid.length; i++) {
      var b = p.grid[i];
      if (!b) continue;
      if (b.u === 'reactor') {
        if (b.build === 0) inc += D.REACTOR.income[b.lvl - 1];
      } else {
        sup += U[b.u].supply;
        if (b.build === 0) inc += U[b.u].income;
      }
    }
    p.income = inc;
    p.supply = sup;
  }

  S.reactorCount = function (p) {
    var n = 0;
    for (var i = 0; i < p.grid.length; i++) if (p.grid[i] && p.grid[i].u === 'reactor') n++;
    return n;
  };

  // --------------------------------------------------------------- commands
  // Returns null when the command is legal, otherwise a short reason.
  S.check = function (st, pi, c) {
    if (!c || st.winner >= 0) return 'Game over';
    var p = st.players[pi];
    var b, s, cost;
    switch (c.t) {
      case 'b': {
        if (!(c.c >= 0 && c.c < D.GRID.cols && c.r >= 0 && c.r < D.GRID.rows) ||
            c.c !== (c.c | 0) || c.r !== (c.r | 0)) return 'Bad cell';
        if (p.grid[D.cellIndex(c.c, c.r)]) return 'That plot is taken';
        if (c.u === 'reactor') {
          if (S.reactorCount(p) >= D.REACTOR.max) return 'Four reactors is the limit';
          if (p.minerals < D.REACTOR.cost) return 'Not enough minerals';
          return null;
        }
        var def = U.hasOwnProperty(c.u) ? U[c.u] : null;
        if (!def) return 'Unknown unit';
        if (def.tier > p.tier) return 'Research tech tier ' + def.tier + ' first';
        if (p.minerals < def.cost) return 'Not enough minerals';
        if (p.supply + def.supply > D.SUPPLY_CAP) return 'Supply cap reached';
        return null;
      }
      case 't': {
        if (c.p !== 0 && c.p !== 1) return 'Bad pad';
        s = S.turretOf(st, pi, c.p);
        if (s.lvl > 0) return 'A turret already stands there';
        if (p.minerals < D.TURRET.cost) return 'Not enough minerals';
        return null;
      }
      case 'u': {
        if (c.p === 0 || c.p === 1) {
          s = S.turretOf(st, pi, c.p);
          if (s.lvl === 0) return 'No turret there';
          if (s.build > 0) return 'Still under construction';
          if (s.lvl >= D.TURRET.levels.length) return 'Fully upgraded';
          if (p.minerals < D.TURRET.upCost) return 'Not enough minerals';
          return null;
        }
        if (!(c.c >= 0 && c.c < D.GRID.cols && c.r >= 0 && c.r < D.GRID.rows)) return 'Bad cell';
        b = p.grid[D.cellIndex(c.c | 0, c.r | 0)];
        if (!b || b.u !== 'reactor') return 'Only reactors and turrets upgrade';
        if (b.build > 0) return 'Still under construction';
        if (b.lvl > D.REACTOR.upCosts.length) return 'Fully upgraded';
        if (p.minerals < D.REACTOR.upCosts[b.lvl - 1]) return 'Not enough minerals';
        return null;
      }
      case 's': {
        if (!(c.c >= 0 && c.c < D.GRID.cols && c.r >= 0 && c.r < D.GRID.rows)) return 'Bad cell';
        b = p.grid[D.cellIndex(c.c | 0, c.r | 0)];
        if (!b) return 'Nothing to sell';
        return null;
      }
      case 'r': {
        var R = D.RESEARCH.hasOwnProperty(c.k) ? D.RESEARCH[c.k] : null;
        if (!R) return 'Unknown research';
        var lvl = c.k === 't' ? p.tier - 1 : p[c.k];
        if (lvl >= R.costs.length) return 'Fully researched';
        cost = R.costs[lvl];
        if (p.minerals < cost) return 'Not enough minerals';
        return null;
      }
      case 'n': {
        if (p.nukes <= 0) return 'No orbital strikes left';
        if (!(c.x >= 0 && c.x <= W && c.y >= 0 && c.y <= H)) return 'Out of bounds';
        return null;
      }
    }
    return 'Unknown command';
  };

  S.buildingValue = function (b) {
    if (b.u === 'reactor') {
      var v = D.REACTOR.cost;
      for (var i = 0; i < b.lvl - 1; i++) v += D.REACTOR.upCosts[i];
      return v;
    }
    return U[b.u].cost;
  };

  S.apply = function (st, pi, c, ev) {
    if (S.check(st, pi, c) !== null) return false;
    var p = st.players[pi];
    var b, s, cost, idx;
    switch (c.t) {
      case 'b':
        cost = c.u === 'reactor' ? D.REACTOR.cost : U[c.u].cost;
        p.minerals -= cost; p.spent += cost;
        p.grid[D.cellIndex(c.c, c.r)] = { u: c.u, lvl: 1, build: D.BUILD_TICKS };
        recalc(p);
        if (ev) ev.push({ e: 'place', o: pi, c: c.c, r: c.r, u: c.u });
        break;
      case 't':
        s = S.turretOf(st, pi, c.p);
        p.minerals -= D.TURRET.cost; p.spent += D.TURRET.cost;
        s.lvl = 1; s.build = D.BUILD_TICKS; s.cd = 0;
        s.maxHp = D.TURRET.levels[0].hp; s.hp = s.maxHp;
        if (ev) ev.push({ e: 'turret', o: pi, p: c.p });
        break;
      case 'u':
        if (c.p === 0 || c.p === 1) {
          s = S.turretOf(st, pi, c.p);
          p.minerals -= D.TURRET.upCost; p.spent += D.TURRET.upCost;
          var add = D.TURRET.levels[s.lvl].hp - s.maxHp;
          s.lvl++; s.maxHp += add; s.hp += add;
          if (ev) ev.push({ e: 'upgrade', o: pi, x: s.x, y: s.y });
        } else {
          idx = D.cellIndex(c.c | 0, c.r | 0);
          b = p.grid[idx];
          cost = D.REACTOR.upCosts[b.lvl - 1];
          p.minerals -= cost; p.spent += cost;
          b.lvl++;
          recalc(p);
          var cc = D.cellCenter(pi, c.c | 0, c.r | 0);
          if (ev) ev.push({ e: 'upgrade', o: pi, x: cc.x, y: cc.y });
        }
        break;
      case 's':
        idx = D.cellIndex(c.c | 0, c.r | 0);
        b = p.grid[idx];
        var val = S.buildingValue(b);
        var refund = b.build > 0 ? val : Math.floor(val * D.SELL_REFUND);
        p.minerals += refund;
        p.grid[idx] = null;
        recalc(p);
        if (ev) ev.push({ e: 'sell', o: pi, c: c.c | 0, r: c.r | 0, n: refund });
        break;
      case 'r':
        var R = D.RESEARCH[c.k];
        var lvl = c.k === 't' ? p.tier - 1 : p[c.k];
        cost = R.costs[lvl];
        p.minerals -= cost; p.spent += cost;
        if (c.k === 't') p.tier++; else p[c.k]++;
        if (ev) ev.push({ e: 'research', o: pi, k: c.k });
        break;
      case 'n':
        p.nukes--;
        st.nukes.push({ o: pi, x: c.x, y: c.y, t: D.NUKE.delayTicks });
        if (ev) ev.push({ e: 'nukeCall', o: pi, x: c.x, y: c.y });
        break;
    }
    return true;
  };

  // ----------------------------------------------------------------- combat
  S.overtimeMult = function (tick) {
    var ot = D.OVERTIME;
    if (tick < ot.startTick) return 1;
    return 1 + ot.perStep * (1 + Math.floor((tick - ot.startTick) / ot.stepTicks));
  };

  function getEnt(st, id) {
    if (id <= STRUCT_ID_MAX) return st.structs[id - 1];
    return byId.get(id) || null;
  }

  function structAlive(s) { return s.lvl > 0 && s.hp > 0; }

  function weaponOf(k, lvl) {
    if (k === 'nexus') return D.NEXUS;
    if (k === 'turret') return D.TURRET.levels[lvl - 1];
    return U[k];
  }

  var siege = 1;   // overtime multiplier for the hit being resolved (units vs structures only)
  // Damage one entity. `wd` is the attacker's weapon definition.
  function hurt(st, target, isStruct, wd, mult) {
    var raw = wd.dmg, flat, cls, air;
    if (isStruct) { flat = target.kind === 'nexus' ? D.NEXUS.armor : D.TURRET.armor; cls = 'armored'; air = false; }
    else { var td = U[target.k]; flat = td.armor; cls = td.cls; air = td.air; }
    if (wd.bonus) {
      var vs = wd.bonus.vs;
      if (vs === cls || (vs === 'air' && air) || (vs === 'struct' && isStruct)) raw += wd.bonus.amt;
    }
    var v = raw * mult - flat;
    if (v < 1) v = 1;
    if (!isStruct) v *= 1 - D.ARMOR_STEP * st.players[target.o].a;
    else if (siege > 1) v *= siege;
    target.hp -= v;
  }

  function resolveHit(st, h, ev) {
    var wd = weaponOf(h.k, h.l);
    var isUnitWeapon = h.k !== 'nexus' && h.k !== 'turret';
    var mult = isUnitWeapon ? 1 + D.WEAPON_STEP * st.players[h.o].w : 1;
    siege = isUnitWeapon ? S.overtimeMult(st.tick) : 1;
    var t = h.tid ? getEnt(st, h.tid) : null;
    var tIsStruct = h.tid > 0 && h.tid <= STRUCT_ID_MAX;
    if (t && (t.hp <= 0 || (tIsStruct && t.lvl === 0))) t = null;

    if (!wd.splash) {
      if (t) hurt(st, t, tIsStruct, wd, mult);
      return;
    }
    var cx = h.x, cy = h.y;
    if (t && !wd.groundShot) { cx = t.x; cy = t.y; }
    var rad = wd.splash;
    var units = st.units;
    var x0 = Math.max(0, Math.floor((cx - rad - 24) / CELL)), x1 = Math.min(GC - 1, Math.floor((cx + rad + 24) / CELL));
    var y0 = Math.max(0, Math.floor((cy - rad - 24) / CELL)), y1 = Math.min(GR - 1, Math.floor((cy + rad + 24) / CELL));
    for (var gy = y0; gy <= y1; gy++) {
      for (var gx = x0; gx <= x1; gx++) {
        var cell = cells[gy * GC + gx];
        for (var n = 0; n < cell.length; n++) {
          var e = units[cell[n]];
          if (e.o === h.o || e.hp <= 0) continue;
          var ed = U[e.k];
          if (ed.air ? !wd.hitsAir : !wd.hitsGround) continue;
          var dx = e.x - cx, dy = e.y - cy, rr = rad + ed.r;
          if (dx * dx + dy * dy <= rr * rr) hurt(st, e, false, wd, mult);
        }
      }
    }
    if (wd.hitsGround) {
      for (var i = 0; i < st.structs.length; i++) {
        var s = st.structs[i];
        if (s.o === h.o || !structAlive(s)) continue;
        var sx = s.x - cx, sy = s.y - cy, sr = rad + s.r;
        if (sx * sx + sy * sy <= sr * sr) hurt(st, s, true, wd, mult);
      }
    }
    if (ev) ev.push({ e: 'splash', x: cx, y: cy, r: rad, k: h.k, o: h.o });
  }

  // Nearest enemy this weapon can hit, within `acq` of the unit.
  var tooClose = false;   // set by acquire(): an enemy stood inside the weapon's minimum range
  function acquire(st, u, def, acq, unitsOnly) {
    var units = st.units;
    var best = null, bestD = 1e9;
    var minR = def.minRange || 0;
    tooClose = false;
    var x0 = Math.max(0, Math.floor((u.x - acq - 24) / CELL)), x1 = Math.min(GC - 1, Math.floor((u.x + acq + 24) / CELL));
    var y0 = Math.max(0, Math.floor((u.y - acq - 24) / CELL)), y1 = Math.min(GR - 1, Math.floor((u.y + acq + 24) / CELL));
    for (var gy = y0; gy <= y1; gy++) {
      for (var gx = x0; gx <= x1; gx++) {
        var cell = cells[gy * GC + gx];
        for (var n = 0; n < cell.length; n++) {
          var e = units[cell[n]];
          if (e.o === u.o || e.hp <= 0) continue;
          var ed = U[e.k];
          if (ed.air ? !def.hitsAir : !def.hitsGround) continue;
          var dx = e.x - u.x, dy = e.y - u.y;
          var d = Math.sqrt(dx * dx + dy * dy) - ed.r;
          if (d < minR) { tooClose = true; continue; }
          if (d < bestD || (d === bestD && best && e.id < best.id)) { bestD = d; best = e; }
        }
      }
    }
    if (!unitsOnly && def.hitsGround) {
      for (var i = 0; i < st.structs.length; i++) {
        var s = st.structs[i];
        if (s.o === u.o || !structAlive(s)) continue;
        var sx = s.x - u.x, sy = s.y - u.y;
        var sd = Math.sqrt(sx * sx + sy * sy) - s.r;
        if (sd < minR) { tooClose = true; continue; }
        if (sd < bestD) { bestD = sd; best = s; }
      }
    }
    return bestD <= acq ? best : null;
  }

  function nearestDamagedAlly(st, u, reach) {
    var units = st.units;
    var best = null, bestD = 1e9;
    var x0 = Math.max(0, Math.floor((u.x - reach) / CELL)), x1 = Math.min(GC - 1, Math.floor((u.x + reach) / CELL));
    var y0 = Math.max(0, Math.floor((u.y - reach) / CELL)), y1 = Math.min(GR - 1, Math.floor((u.y + reach) / CELL));
    for (var gy = y0; gy <= y1; gy++) {
      for (var gx = x0; gx <= x1; gx++) {
        var cell = cells[gy * GC + gx];
        for (var n = 0; n < cell.length; n++) {
          var e = units[cell[n]];
          if (e.o !== u.o || e.hp <= 0 || e.id === u.id) continue;
          var ed = U[e.k];
          if (ed.heal || e.hp >= ed.hp) continue;
          var dx = e.x - u.x, dy = e.y - u.y;
          var d = Math.sqrt(dx * dx + dy * dy);
          if (d < bestD || (d === bestD && best && e.id < best.id)) { bestD = d; best = e; }
        }
      }
    }
    return bestD <= reach ? best : null;
  }

  function moveToward(u, tx, ty, step) {
    var dx = tx - u.x, dy = ty - u.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d <= step || d === 0) { u.x = tx; u.y = ty; return; }
    u.x += dx / d * step;
    u.y += dy / d * step;
  }

  function advance(st, u, def) {
    var nx = st.structs[1 - u.o];
    var dx = nx.x - u.x;
    var adx = dx < 0 ? -dx : dx;
    if (adx < 620) { moveToward(u, nx.x, nx.y, def.stepDist); return; }
    u.x += dx > 0 ? def.stepDist : -def.stepDist;
    // drift back inside the lane if something shoved the unit out
    if (u.y < D.LANE_TOP + 30) u.y += 0.5;
    else if (u.y > D.LANE_BOTTOM - 30) u.y -= 0.5;
  }

  // ------------------------------------------------------------------- step
  S.step = function (st, ev) {
    if (st.winner >= 0) return;
    st.tick++;
    var tick = st.tick;
    var units = st.units;
    var i, j, n, pi, p, u, def, e;

    // income
    if (tick % D.CYCLE_TICKS === 0) {
      for (pi = 0; pi < 2; pi++) {
        p = st.players[pi];
        p.minerals += p.income; p.earned += p.income;
        if (ev) ev.push({ e: 'income', o: pi, n: p.income });
      }
    }

    unitCount[0] = 0; unitCount[1] = 0;
    for (i = 0; i < units.length; i++) unitCount[units[i].o]++;

    // construction and waves
    for (pi = 0; pi < 2; pi++) {
      p = st.players[pi];
      for (i = 0; i < p.grid.length; i++) {
        var b = p.grid[i];
        if (!b) continue;
        if (b.build > 0) {
          b.build--;
          if (b.build === 0) { recalc(p); if (ev) ev.push({ e: 'built', o: pi, i: i }); }
          continue;
        }
        if (b.u === 'reactor') continue;
        def = U[b.u];
        if (tick % def.periodTicks !== 0) continue;
        var col = i % D.GRID.cols, row = (i - col) / D.GRID.cols;
        var cc = D.cellCenter(pi, col, row);
        for (j = 0; j < def.count; j++) {
          if (unitCount[pi] >= D.UNIT_CAP) break;
          var jy = (rnd(st) - 0.5) * 24 + (def.count > 1 ? (j - (def.count - 1) / 2) * 22 : 0);
          units.push({ id: st.nextId++, o: pi, k: b.u, x: cc.x, y: cc.y + jy, hp: def.hp, cd: 0, tg: 0, hold: 0 });
          unitCount[pi]++; p.spawned++;
        }
        if (ev) ev.push({ e: 'wave', o: pi, i: i });
      }
    }
    for (i = 2; i < st.structs.length; i++) {
      var ts = st.structs[i];
      if (ts.lvl > 0 && ts.build > 0) ts.build--;
    }

    // spatial index
    for (i = 0; i < cells.length; i++) cells[i].length = 0;
    byId.clear();
    n = units.length;
    for (i = 0; i < n; i++) {
      u = units[i];
      var cx = Math.floor(u.x / CELL), cy = Math.floor(u.y / CELL);
      if (cx < 0) cx = 0; else if (cx >= GC) cx = GC - 1;
      if (cy < 0) cy = 0; else if (cy >= GR) cy = GR - 1;
      cells[cy * GC + cx].push(i);
      byId.set(u.id, u);
    }

    // unit brains
    for (i = 0; i < n; i++) {
      u = units[i];
      if (u.hp <= 0) continue;
      def = U[u.k];
      if (u.cd > 0) u.cd--;
      var phase = (tick + u.id) % 10;
      var t = null, dx, dy, dist;

      if (def.heal) {
        if (u.tg) {
          t = byId.get(u.tg) || null;
          if (!t || t.hp <= 0 || t.hp >= U[t.k].hp) { t = null; u.tg = 0; }
        }
        if (!t && phase % 5 === 0) {
          t = nearestDamagedAlly(st, u, def.range + 170);
          u.tg = t ? t.id : 0;
        }
        if (phase === 0) u.hold = acquire(st, u, D.NEXUS, 250, false) ? 1 : 0;
        if (t) {
          dx = t.x - u.x; dy = t.y - u.y;
          dist = Math.sqrt(dx * dx + dy * dy) - def.r - U[t.k].r;
          if (dist <= def.range) {
            t.hp += def.healTick;
            if (t.hp > U[t.k].hp) t.hp = U[t.k].hp;
            if (ev && tick % 4 === 0) ev.push({ e: 'heal', x: u.x, y: u.y, tx: t.x, ty: t.y, o: u.o });
          } else if (!u.hold) {
            moveToward(u, t.x, t.y, def.stepDist);
          }
        } else if (!u.hold) {
          advance(st, u, def);
        }
        continue;
      }

      var tStruct = false;
      if (u.tg) {
        t = getEnt(st, u.tg);
        tStruct = u.tg <= STRUCT_ID_MAX;
        if (!t || t.hp <= 0 || (tStruct && t.lvl === 0)) { t = null; u.tg = 0; }
      }
      if (!t ? phase % 3 === 0 : phase === 0) {
        var nt = acquire(st, u, def, def.acq, false);
        if (def.minRange) u.hold = tooClose ? 1 : 0;
        if (nt) { t = nt; u.tg = nt.id; tStruct = nt.id <= STRUCT_ID_MAX; }
        else if (def.minRange) { t = null; u.tg = 0; }
        else if (t) {
          // keep the old target only while it is still roughly in reach
          dx = t.x - u.x; dy = t.y - u.y;
          if (dx * dx + dy * dy > (def.acq + 160) * (def.acq + 160)) { t = null; u.tg = 0; }
        }
      }

      if (!t) { if (!u.hold) advance(st, u, def); continue; }

      dx = t.x - u.x; dy = t.y - u.y;
      dist = Math.sqrt(dx * dx + dy * dy) - def.r - (tStruct ? t.r : U[t.k].r);
      if (dist > def.range) {
        if (!u.hold) moveToward(u, t.x, t.y, def.stepDist);
      } else if (def.minRange && dist < def.minRange - 20) {
        u.tg = 0;                       // target walked inside minimum range: pick another
      } else if (u.cd <= 0) {
        u.cd = def.cdTicks;
        if (def.suicide) {
          u.hp = 0; u.boom = 1;
          st.hits.push({ t: 0, o: u.o, k: u.k, l: 0, tid: 0, x: u.x, y: u.y });
        } else {
          st.hits.push({ t: def.delayTicks, o: u.o, k: u.k, l: 0, tid: t.id, x: t.x, y: t.y });
          if (ev) ev.push({ e: 'shot', id: u.id, k: u.k, o: u.o, x: u.x, y: u.y, tx: t.x, ty: t.y, d: def.delayTicks, air: def.air ? 1 : 0, tair: (!tStruct && U[t.k].air) ? 1 : 0 });
        }
      }
    }

    // soft collisions (ground with ground, air with air)
    for (i = 0; i < n; i++) {
      u = units[i];
      if (u.hp <= 0) continue;
      def = U[u.k];
      var gx0 = Math.floor((u.x - 44) / CELL), gx1 = Math.floor((u.x + 44) / CELL);
      var gy0 = Math.floor((u.y - 44) / CELL), gy1 = Math.floor((u.y + 44) / CELL);
      if (gx0 < 0) gx0 = 0; if (gx1 >= GC) gx1 = GC - 1;
      if (gy0 < 0) gy0 = 0; if (gy1 >= GR) gy1 = GR - 1;
      for (var gy = gy0; gy <= gy1; gy++) {
        for (var gx = gx0; gx <= gx1; gx++) {
          var cell = cells[gy * GC + gx];
          for (var m = 0; m < cell.length; m++) {
            j = cell[m];
            if (j <= i) continue;
            e = units[j];
            if (e.hp <= 0) continue;
            var ed = U[e.k];
            if (ed.air !== def.air) continue;
            var ddx = e.x - u.x, ddy = e.y - u.y;
            var rr = def.r + ed.r;
            var d2 = ddx * ddx + ddy * ddy;
            if (d2 >= rr * rr) continue;
            var dd = Math.sqrt(d2);
            if (dd < 0.001) {
              // stacked exactly: nudge apart along a direction derived from ids
              ddx = ((u.id * 7 + e.id * 13) % 11) - 5 + 0.5; ddy = ((u.id * 5 + e.id * 3) % 7) - 3 + 0.5;
              dd = Math.sqrt(ddx * ddx + ddy * ddy);
            }
            var push = (rr - dd) * 0.5;
            var wu = ed.r * ed.r, we = def.r * def.r, ws = wu + we;
            var ux = ddx / dd, uy = ddy / dd;
            u.x -= ux * push * wu / ws; u.y -= uy * push * wu / ws;
            e.x += ux * push * we / ws; e.y += uy * push * we / ws;
          }
        }
      }
      if (u.x < 20) u.x = 20; else if (u.x > W - 20) u.x = W - 20;
      if (u.y < D.LANE_TOP) u.y = D.LANE_TOP; else if (u.y > D.LANE_BOTTOM) u.y = D.LANE_BOTTOM;
    }

    // structures shoot
    for (i = 0; i < st.structs.length; i++) {
      var s = st.structs[i];
      if (!structAlive(s) || s.build > 0) continue;
      if (s.cd > 0) { s.cd--; continue; }
      var wd = s.kind === 'nexus' ? D.NEXUS : D.TURRET.levels[s.lvl - 1];
      var best = null, bestD = 1e9;
      for (j = 0; j < n; j++) {
        e = units[j];
        if (e.o === s.o || e.hp <= 0) continue;
        var ex = e.x - s.x, ey = e.y - s.y;
        var edist = Math.sqrt(ex * ex + ey * ey) - U[e.k].r - s.r;
        if (edist < bestD) { bestD = edist; best = e; }
      }
      if (best && bestD <= wd.range) {
        s.cd = wd.cdTicks;
        st.hits.push({ t: 2, o: s.o, k: s.kind, l: s.lvl, tid: best.id, x: best.x, y: best.y });
        if (ev) ev.push({ e: 'shot', k: s.kind, o: s.o, x: s.x, y: s.y, tx: best.x, ty: best.y, d: 2, air: 0, tair: U[best.k].air ? 1 : 0 });
      }
    }

    // land hits (all damage in a tick resolves together, so neither side shoots "first")
    var hits = st.hits, keep = 0;
    for (i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (h.t > 0) { h.t--; hits[keep++] = h; continue; }
      resolveHit(st, h, ev);
    }
    hits.length = keep;

    // orbital strikes
    keep = 0;
    for (i = 0; i < st.nukes.length; i++) {
      var nk = st.nukes[i];
      nk.t--;
      if (nk.t > 0) { st.nukes[keep++] = nk; continue; }
      for (j = 0; j < n; j++) {
        e = units[j];
        if (e.o === nk.o || e.hp <= 0) continue;
        var nx = e.x - nk.x, ny = e.y - nk.y, nr = D.NUKE.radius + U[e.k].r;
        if (nx * nx + ny * ny <= nr * nr) e.hp -= D.NUKE.dmg;
      }
      if (ev) ev.push({ e: 'nuke', o: nk.o, x: nk.x, y: nk.y });
    }
    st.nukes.length = keep;

    // deaths and bounties
    keep = 0;
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.hp > 0) { units[keep++] = u; continue; }
      def = U[u.k];
      if (u.boom) {
        if (ev) ev.push({ e: 'boom', x: u.x, y: u.y, o: u.o });
      } else {
        var killer = st.players[1 - u.o];
        killer.minerals += def.bounty; killer.earned += def.bounty; killer.kills++;
        if (ev) ev.push({ e: 'die', id: u.id, x: u.x, y: u.y, k: u.k, o: u.o, n: def.bounty });
      }
      st.players[u.o].lost++;
    }
    units.length = keep;

    for (i = 2; i < st.structs.length; i++) {
      var tr = st.structs[i];
      if (tr.lvl > 0 && tr.hp <= 0) {
        tr.lvl = 0; tr.hp = 0; tr.build = 0;
        if (ev) ev.push({ e: 'turretDown', o: tr.o, x: tr.x, y: tr.y });
      }
    }

    var dead0 = st.structs[0].hp <= 0, dead1 = st.structs[1].hp <= 0;
    if (dead0 || dead1) {
      st.winner = dead0 && dead1 ? 2 : (dead0 ? 1 : 0);
      if (ev) ev.push({ e: 'end', w: st.winner });
    }
  };

  // ------------------------------------------------------------------- hash
  var f64 = new Float64Array(1);
  var u32 = new Uint32Array(f64.buffer);
  function mixF(h, v) {
    f64[0] = v;
    h = Math.imul(h ^ u32[0], 16777619);
    return Math.imul(h ^ u32[1], 16777619);
  }
  S.hash = function (st) {
    var h = 2166136261 | 0, i;
    h = mixF(h, st.tick); h = mixF(h, st.rng); h = mixF(h, st.nextId);
    for (i = 0; i < 2; i++) {
      var p = st.players[i];
      h = mixF(h, p.minerals); h = mixF(h, p.income); h = mixF(h, p.supply);
      h = mixF(h, p.tier * 100 + p.w * 10 + p.a); h = mixF(h, p.nukes);
    }
    for (i = 0; i < st.structs.length; i++) { h = mixF(h, st.structs[i].hp); h = mixF(h, st.structs[i].lvl); }
    for (i = 0; i < st.units.length; i++) {
      var u = st.units[i];
      h = mixF(h, u.id); h = mixF(h, u.x); h = mixF(h, u.y); h = mixF(h, u.hp);
    }
    h = mixF(h, st.hits.length);
    return h >>> 0;
  };

  S.serialize = function (st) { return JSON.stringify(st); };
  S.deserialize = function (str) { return JSON.parse(str); };

  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.NXSim = S;
})(typeof self !== 'undefined' ? self : this);
