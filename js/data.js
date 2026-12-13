/* Nexus Clash — game data: constants, unit roster, structures, research.
   Shared by the simulation, the AI, the renderer and the HUD.
   Everything here is plain data so both players compute identical results. */
(function (root) {
  'use strict';

  var D = {};

  D.VERSION = 6;            // bump when sim rules change (peers must match)
  D.TICK_RATE = 20;         // simulation ticks per second
  D.WORLD_W = 3200;        // the bases keep their size; widening the world only lengthens the lanes
  D.WORLD_H = 1000;

  D.CYCLE_TICKS = 10 * D.TICK_RATE;   // income is paid every 10 s
  D.BUILD_TICKS = 5 * D.TICK_RATE;    // structures take 5 s to finish
  D.START_MINERALS = 150;
  D.BASE_INCOME = 20;
  D.INCOME_PER_COST = 0.04;           // +1 income per 25 minerals spent on production
  D.SUPPLY_CAP = 70;
  D.UNIT_CAP = 220;                   // live units per player (safety valve)
  D.SELL_REFUND = 0.4;

  /* Two lanes run between the bases. A divider keeps them apart: a spine wall from
     each base's gate, then a water channel across the open field. The build grid is
     two blocks of four rows, one in line with each lane, so a building's row decides
     which lane its waves march down. */
  D.GRID = { cols: 5, rows: 8, cell: 72, x0: 298, y0: 120, gap: 184 };   // gap: between the two blocks
  D.LANE_TOP = 80;
  D.LANE_BOTTOM = 920;
  D.MID_Y = 500;
  D.LANES = [
    { name: 'Top', top: 80, bottom: 400, y: 240 },
    { name: 'Bottom', top: 600, bottom: 920, y: 760 }
  ];
  // Divider half-width by distance from the nearer end of the map: nothing inside x0,
  // a wall of half-width `wall` from x1 to x2, then it opens out to `half` by x3.
  D.DIVIDER = { x0: 760, x1: 800, x2: 1070, x3: 1170, wall: 20, half: 100 };

  D.NUKE = { count: 2, delayTicks: 50, radius: 230, dmg: 600 };

  // Overtime breaks stalemates: from 12:00 units hit the Nexus and turrets harder and harder.
  D.OVERTIME = { startTick: 12 * 60 * D.TICK_RATE, stepTicks: 20 * D.TICK_RATE, perStep: 0.15 };

  D.WEAPON_STEP = 0.10;     // +10 % damage per Weapons level
  D.ARMOR_STEP = 0.08;      // -8 % damage taken per Plating level
  D.RESEARCH = {
    w: { name: 'Weapons', costs: [150, 250, 400, 600, 900], desc: 'All your units deal +10% damage per level.' },
    a: { name: 'Plating', costs: [150, 250, 400, 600, 900], desc: 'All your units take 8% less damage per level.' },
    t: { name: 'Tech tier', costs: [150, 300], desc: 'Unlocks the next row of units.' }
  };

  // Reactor: income only, no units. Up to four, each upgradable three times.
  D.REACTOR = {
    key: 'reactor', name: 'Reactor', max: 4, cost: 175, supply: 0,
    income: [16, 32, 64, 128],       // total income at level 1..4
    upCosts: [250, 450, 900],
    desc: 'Pays more income than a production building, but spawns nothing.'
  };

  D.NEXUS = {
    key: 'nexus', name: 'Nexus', hp: 5000, armor: 2, r: 70, x: 150, y: 500,
    dmg: 24, cd: 0.6, range: 300, splash: 0, hitsGround: true, hitsAir: true, delayTicks: 2
  };

  // Two turret pads in front of each base, one guarding each lane.
  D.TURRET = {
    key: 'turret', name: 'Turret', cost: 150, upCost: 300, r: 24, armor: 2,
    pads: [{ x: 800, y: 240 }, { x: 800, y: 760 }],     // one per lane
    levels: [
      { hp: 1100, dmg: 20, cd: 0.5, range: 280, splash: 0 },
      { hp: 2200, dmg: 34, cd: 0.5, range: 300, splash: 34 }
    ],
    hitsGround: true, hitsAir: true, delayTicks: 2,
    desc: 'Defends your base. Hits ground and air.',
    // The forward turret stands ahead of the two pads, on the end of the spine wall, so
    // it covers both lanes. Each base starts with one; once it falls it is gone for good.
    front: {
      name: 'Forward turret', x: 1000, y: 500, r: 30,
      hp: 1600, dmg: 24, cd: 0.5, range: 340, splash: 0, hitsGround: true, hitsAir: true
    }
  };

  /* Unit roster.
     cls: 'light' | 'armored'      air: flies (only hit by weapons with hitsAir)
     period: seconds between waves, count: units per wave
     bonus: extra damage against a class ('light' | 'armored' | 'air' | 'struct') */
  var U = {
    trooper: {
      name: 'Trooper', tier: 1, hotkey: 'Q', cost: 50, supply: 1, period: 20, count: 1,
      hp: 70, armor: 0, speed: 62, r: 8, cls: 'light', air: false,
      dmg: 7, cd: 0.6, range: 150, splash: 0, hitsGround: true, hitsAir: true, bounty: 1,
      role: 'Cheap rifle infantry. Shoots ground and air.',
      good: 'Lancers, Wasps in numbers', bad: 'Scorchers, Mortars, Bursters'
    },
    brawler: {
      name: 'Brawler', tier: 1, hotkey: 'W', cost: 75, supply: 1, period: 20, count: 1,
      hp: 190, armor: 1, speed: 80, r: 10, cls: 'light', air: false,
      dmg: 14, cd: 0.8, range: 10, splash: 0, hitsGround: true, hitsAir: false, bounty: 2,
      role: 'Fast melee bruiser that soaks fire for the units behind it.',
      good: 'Troopers, Mortars, Railguns', bad: 'Scorchers, anything that flies'
    },
    scorcher: {
      name: 'Scorcher', tier: 1, hotkey: 'E', cost: 100, supply: 2, period: 20, count: 1,
      hp: 150, armor: 0, speed: 70, r: 10, cls: 'armored', air: false,
      dmg: 7, bonus: { vs: 'light', amt: 8 }, cd: 0.9, range: 62, splash: 42,
      hitsGround: true, hitsAir: false, bounty: 3,
      role: 'Short-range flamer. Burns groups of light units.',
      good: 'Troopers, Brawlers, Bursters, Menders', bad: 'Lancers, Juggernauts, air'
    },
    lancer: {
      name: 'Lancer', tier: 1, hotkey: 'R', cost: 100, supply: 2, period: 20, count: 1,
      hp: 140, armor: 1, speed: 60, r: 10, cls: 'armored', air: false,
      dmg: 11, bonus: { vs: 'armored', amt: 14 }, cd: 1.1, range: 170, splash: 0,
      hitsGround: true, hitsAir: false, bounty: 3,
      role: 'Ranged armor-piercer. Also good against turrets.',
      good: 'Scorchers, Skewers, Juggernauts, turrets', bad: 'Trooper swarms, Brawlers, air'
    },
    burster: {
      name: 'Burster', tier: 2, hotkey: 'A', cost: 100, supply: 2, period: 20, count: 2,
      hp: 50, armor: 0, speed: 128, r: 7, cls: 'light', air: false,
      dmg: 30, bonus: { vs: 'light', amt: 50 }, cd: 0.1, range: 4, splash: 60, suicide: true,
      hitsGround: true, hitsAir: false, bounty: 1,
      role: 'Runs in and explodes. Two per wave.',
      good: 'Troopers, Brawlers, Mortars, Railguns', bad: 'Scorchers, Juggernauts, air'
    },
    skewer: {
      name: 'Skewer', tier: 2, hotkey: 'S', cost: 125, supply: 2, period: 20, count: 1,
      hp: 150, armor: 1, speed: 60, r: 11, cls: 'armored', air: false,
      dmg: 7, bonus: { vs: 'air', amt: 17 }, cd: 0.8, range: 240, splash: 0,
      hitsGround: true, hitsAir: true, bounty: 3,
      role: 'Anti-air walker. Weak against ground.',
      good: 'Wasps, Dreadnoughts', bad: 'Lancers, Brawlers'
    },
    wasp: {
      name: 'Wasp', tier: 2, hotkey: 'D', cost: 150, supply: 2, period: 20, count: 1,
      hp: 120, armor: 0, speed: 115, r: 9, cls: 'light', air: true,
      dmg: 10, cd: 0.7, range: 100, splash: 0, hitsGround: true, hitsAir: true, bounty: 4,
      role: 'Fast flyer. Most ground units cannot shoot it.',
      good: 'Brawlers, Scorchers, Lancers, Mortars', bad: 'Skewers, Troopers, turrets'
    },
    mortar: {
      name: 'Mortar', tier: 2, hotkey: 'F', cost: 175, supply: 3, period: 30, count: 1,
      hp: 130, armor: 1, speed: 46, r: 12, cls: 'armored', air: false,
      dmg: 34, cd: 2.6, range: 400, minRange: 110, splash: 50, groundShot: true, delayTicks: 12,
      hitsGround: true, hitsAir: false, bounty: 5,
      role: 'Siege gun. Outranges turrets, but cannot fire at anything right next to it.',
      good: 'Troopers, slow clumps, turrets', bad: 'Brawlers, Bursters, air'
    },
    mender: {
      name: 'Mender', tier: 2, hotkey: 'G', cost: 100, supply: 2, period: 30, count: 1,
      hp: 100, armor: 0, speed: 66, r: 8, cls: 'light', air: false,
      dmg: 0, cd: 1, range: 150, splash: 0, heal: 14, hitsGround: false, hitsAir: false, bounty: 3,
      role: 'Repairs nearby allies. Cannot attack.',
      good: 'Keeping Brawlers and Juggernauts alive', bad: 'Scorchers, splash damage'
    },
    juggernaut: {
      name: 'Juggernaut', tier: 3, hotkey: 'Z', cost: 300, supply: 5, period: 40, count: 1,
      hp: 950, armor: 3, speed: 50, r: 18, cls: 'armored', air: false,
      dmg: 46, cd: 1.5, range: 70, splash: 30, hitsGround: true, hitsAir: false, bounty: 12,
      role: 'Heavy assault tank. Shrugs off small-arms fire.',
      good: 'Troopers, Brawlers, Scorchers', bad: 'Railguns, Lancers, air'
    },
    railgun: {
      name: 'Railgun', tier: 3, hotkey: 'X', cost: 200, supply: 3, period: 30, count: 1,
      hp: 150, armor: 0, speed: 55, r: 10, cls: 'light', air: false,
      dmg: 55, bonus: { vs: 'armored', amt: 85 }, cd: 2.8, range: 350, splash: 0,
      hitsGround: true, hitsAir: true, bounty: 6,
      role: 'Long-range tank and capital-ship killer. Slow to reload.',
      good: 'Juggernauts, Dreadnoughts, Mortars', bad: 'Swarms, Brawlers, Bursters'
    },
    dreadnought: {
      name: 'Dreadnought', tier: 3, hotkey: 'C', cost: 400, supply: 6, period: 40, count: 1,
      hp: 800, armor: 2, speed: 48, r: 20, cls: 'armored', air: true,
      dmg: 11, cd: 0.25, range: 210, splash: 0, hitsGround: true, hitsAir: true, bounty: 16,
      role: 'Flying gun platform with a rapid-fire battery.',
      good: 'Most ground armies, Wasps', bad: 'Railguns, Skewers'
    }
  };

  D.UNIT_KEYS = ['trooper', 'brawler', 'scorcher', 'lancer',
    'burster', 'skewer', 'wasp', 'mortar', 'mender',
    'juggernaut', 'railgun', 'dreadnought'];

  /* Unit upgrades. Every unit type has two paths of two steps each. A step is bought
     once and applies to all of that player's units of the type, living ones included.
     With `exclusive` on, the first step of one path locks the other path for the match.
     add: numbers added to the unit's stats    set: values that replace a stat or switch on an ability
     Abilities: pierce (ignores armor), regen (health per second), leech (share of damage
     dealt that heals the attacker), burn + burnSecs (damage per second after a hit),
     slowSecs (hits slow the target), healSplash (repairs allies this close to the target
     too, at half rate), guard (units being repaired take less damage), and the bonuses
     vsLight / vsArmored / vsAir / vsStruct. */
  D.UPGRADE = {
    exclusive: true,
    costs: { 1: [125, 250], 2: [150, 300], 3: [200, 400] }      // by the unit's tech tier: first step, second step
  };
  D.SLOW = 0.6;             // a slowed unit moves at 60 % speed
  D.GUARD = 0.25;           // a guarded unit takes 25 % less damage
  D.UPGRADES = {
    trooper: [
      { name: 'Marksman', steps: [
        { name: 'Long barrels', add: { range: 35 } },
        { name: 'Piercing rounds', add: { dmg: 2 }, set: { pierce: true } }] },
      { name: 'Assault', steps: [
        { name: 'Combat armor', add: { hp: 30, armor: 1 } },
        { name: 'Stimulants', add: { speed: 10 }, set: { cd: 0.45 } }] }
    ],
    brawler: [
      { name: 'Bulwark', steps: [
        { name: 'Tower shield', add: { hp: 70, armor: 1 } },
        { name: 'Nanite weave', add: { armor: 1 }, set: { regen: 8 } }] },
      { name: 'Berserker', steps: [
        { name: 'Power fists', add: { dmg: 6 } },
        { name: 'Bloodrush', add: { speed: 15 }, set: { cd: 0.65, leech: 0.4 } }] }
    ],
    scorcher: [
      { name: 'Napalm', steps: [
        { name: 'Wide nozzle', add: { splash: 14, range: 12 } },
        { name: 'Sticky napalm', set: { burn: 6, burnSecs: 3 } }] },
      { name: 'Demolisher', steps: [
        { name: 'Heat shielding', add: { hp: 60, armor: 1 } },
        { name: 'Thermite mix', add: { dmg: 5 } }] }
    ],
    lancer: [
      { name: 'Siege', steps: [
        { name: 'Extended rails', add: { range: 40 } },
        { name: 'Breach charges', add: { vsStruct: 20, vsArmored: 6 } }] },
      { name: 'Sky lance', steps: [
        { name: 'Tracking optics', set: { hitsAir: true } },
        { name: 'Flak tips', add: { vsAir: 12 }, set: { cd: 0.9 } }] }
    ],
    burster: [
      { name: 'Swarm', steps: [
        { name: 'Hardened shell', add: { hp: 35 } },
        { name: 'Triple clutch', add: { count: 1 } }] },
      { name: 'Payload', steps: [
        { name: 'Bigger charge', add: { splash: 20, dmg: 10 } },
        { name: 'Breaching charge', add: { dmg: 15, vsStruct: 70 } }] }
    ],
    skewer: [
      { name: 'Flak', steps: [
        { name: 'Long reach', add: { range: 50 } },
        { name: 'Flak bursts', set: { splash: 36 } }] },
      { name: 'Harpoon', steps: [
        { name: 'Heavy bolts', add: { dmg: 6 } },
        { name: 'Tether', add: { hp: 60 }, set: { slowSecs: 2 } }] }
    ],
    wasp: [
      { name: 'Raider', steps: [
        { name: 'Twin cannons', set: { cd: 0.55 } },
        { name: 'Rocket pods', add: { vsArmored: 9 } }] },
      { name: 'Interceptor', steps: [
        { name: 'Ablative hull', add: { hp: 50 } },
        { name: 'Dogfighter', add: { vsAir: 14, range: 30 } }] }
    ],
    mortar: [
      { name: 'Bombardment', steps: [
        { name: 'Bigger shells', add: { splash: 14 } },
        { name: 'Incendiary shells', set: { burn: 8, burnSecs: 3 } }] },
      { name: 'Siege', steps: [
        { name: 'Auto-loader', set: { cd: 2.1 } },
        { name: 'Bunker busters', add: { vsStruct: 45, range: 40 } }] }
    ],
    mender: [
      { name: 'Surgeon', steps: [
        { name: 'Rapid repair', add: { heal: 6 } },
        { name: 'Repair field', set: { healSplash: 70 } }] },
      { name: 'Guardian', steps: [
        { name: 'Reinforced frame', add: { hp: 60, armor: 2 } },
        { name: 'Aegis link', set: { guard: true } }] }
    ],
    juggernaut: [
      { name: 'Fortress', steps: [
        { name: 'Composite plating', add: { hp: 250 } },
        { name: 'Reactive armor', add: { armor: 2 }, set: { regen: 10 } }] },
      { name: 'Shock', steps: [
        { name: 'Siege cannon', add: { range: 40, splash: 10 } },
        { name: 'Shockwave shells', add: { dmg: 12 }, set: { slowSecs: 2 } }] }
    ],
    railgun: [
      { name: 'Sniper', steps: [
        { name: 'Capacitors', set: { cd: 2.3 } },
        { name: 'Arc discharge', set: { splash: 34 } }] },
      { name: 'Vanguard', steps: [
        { name: 'Reinforced chassis', add: { hp: 70, armor: 1 } },
        { name: 'Deep-strike optics', add: { range: 80 } }] }
    ],
    dreadnought: [
      { name: 'Battleship', steps: [
        { name: 'Heavy battery', add: { dmg: 3 } },
        { name: 'Explosive shells', set: { splash: 20 } }] },
      { name: 'Citadel', steps: [
        { name: 'Shield plating', add: { hp: 250 } },
        { name: 'Repair bay', add: { armor: 1 }, set: { regen: 12 } }] }
    ]
  };

  // Numbers the simulation reads every tick, worked out once from the stats above.
  function derive(u) {
    u.periodTicks = u.period * D.TICK_RATE;
    u.cdTicks = Math.max(1, Math.round(u.cd * D.TICK_RATE));
    u.stepDist = u.speed / D.TICK_RATE;
    u.acq = Math.max(u.range + 130, 280);
    u.delayTicks = u.delayTicks || (u.range > 40 ? 2 : 0);
    u.healTick = u.heal ? u.heal / D.TICK_RATE : 0;
    u.regenTick = u.regen ? u.regen / D.TICK_RATE : 0;
    u.burnTick = u.burn ? u.burn / D.TICK_RATE : 0;
    u.burnTicks = u.burn ? Math.round(u.burnSecs * D.TICK_RATE) : 0;
    u.slowTicks = u.slowSecs ? Math.round(u.slowSecs * D.TICK_RATE) : 0;
    u.income = Math.round(u.cost * D.INCOME_PER_COST);
    return u;
  }

  var RAW = {};             // each unit's stats as written above, before derive()
  D.UNIT_KEYS.forEach(function (k, i) {
    var u = U[k], f;
    u.key = k;
    u.index = i;
    u.vsLight = 0; u.vsArmored = 0; u.vsAir = 0; u.vsStruct = 0;
    if (u.bonus) u['vs' + u.bonus.vs.charAt(0).toUpperCase() + u.bonus.vs.slice(1)] = u.bonus.amt;
    RAW[k] = {};
    for (f in u) RAW[k][f] = u[f];
    derive(u);
  });

  /* A player's upgrades for one unit type are a code: steps bought in the first path
     + 3 * steps bought in the second. VARIANTS[key][code] is the unit with them applied;
     code 0 is the plain unit. */
  D.upCode = function (a, b) { return a + 3 * b; };
  D.upLevel = function (code, path) { return path === 0 ? code % 3 : (code - code % 3) / 3; };
  D.upCost = function (key, level) { return D.UPGRADE.costs[U[key].tier][level]; };
  D.VARIANTS = {};
  D.UNIT_KEYS.forEach(function (k) {
    var list = [U[k]];
    for (var code = 1; code < 9; code++) {
      var v = {}, f, path, n, step;
      for (f in RAW[k]) v[f] = RAW[k][f];
      for (path = 0; path < 2; path++) {
        for (n = 0; n < D.upLevel(code, path); n++) {
          step = D.UPGRADES[k][path].steps[n];
          for (f in step.add || {}) v[f] = (v[f] || 0) + step.add[f];
          for (f in step.set || {}) v[f] = step.set[f];
        }
      }
      v.code = code;
      list.push(derive(v));
    }
    U[k].code = 0;
    D.VARIANTS[k] = list;
  });
  // the unit type `key` as player `p` currently fields it
  D.unitOf = function (p, key) { return D.VARIANTS[key][p.up[U[key].index]]; };

  D.UNITS = U;

  D.NEXUS.cdTicks = Math.round(D.NEXUS.cd * D.TICK_RATE);
  D.TURRET.levels.concat(D.TURRET.front).forEach(function (l) { l.cdTicks = Math.round(l.cd * D.TICK_RATE); });

  // ---- geometry helpers (player 1 is the mirror image of player 0) ----
  D.mirrorX = function (owner, x) { return owner === 0 ? x : D.WORLD_W - x; };
  D.cellIndex = function (c, r) { return r * D.GRID.cols + c; };
  D.rowTop = function (r) {
    var g = D.GRID;
    return g.y0 + r * g.cell + (r >= g.rows / 2 ? g.gap : 0);
  };
  D.cellCenter = function (owner, c, r) {
    var g = D.GRID;
    return { x: D.mirrorX(owner, g.x0 + (c + 0.5) * g.cell), y: D.rowTop(r) + g.cell / 2 };
  };
  // which of the owner's plots is under a point, or null
  D.cellAt = function (owner, x, y) {
    var g = D.GRID;
    var c = Math.floor((D.mirrorX(owner, x) - g.x0) / g.cell);
    if (c < 0 || c >= g.cols) return null;
    for (var r = 0; r < g.rows; r++) {
      var t = D.rowTop(r);
      if (y >= t && y < t + g.cell) return { c: c, r: r };
    }
    return null;
  };
  D.GRID_CELLS = D.GRID.cols * D.GRID.rows;

  // ---- lanes ----
  D.laneOf = function (y) { return y < D.MID_Y ? 0 : 1; };
  D.laneOfRow = function (r) { return r < D.GRID.rows / 2 ? 0 : 1; };
  // Half-width of the divider at x (0 where the lanes are still open to each other).
  D.dividerHalf = function (x) {
    var v = D.DIVIDER;
    var d = x < D.WORLD_W / 2 ? x : D.WORLD_W - x;
    if (d <= v.x0) return 0;
    if (d < v.x1) return v.wall * (d - v.x0) / (v.x1 - v.x0);
    if (d <= v.x2) return v.wall;
    if (d < v.x3) return v.wall + (v.half - v.wall) * (d - v.x2) / (v.x3 - v.x2);
    return v.half;
  };
  // True when the divider stands between two points: both alongside it, on opposite sides.
  D.split = function (ax, ay, bx, by) {
    var x0 = D.DIVIDER.x0, x1 = D.WORLD_W - x0;
    return (ay < D.MID_Y) !== (by < D.MID_Y) && ax > x0 && ax < x1 && bx > x0 && bx < x1;
  };

  D.fmtTime = function (ticks) {
    var s = Math.floor(ticks / D.TICK_RATE);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = D;
  else root.NXData = D;
})(typeof self !== 'undefined' ? self : this);
