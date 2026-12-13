/* Nexus Clash — game data: constants, unit roster, structures, research.
   Shared by the simulation, the AI, the renderer and the HUD.
   Everything here is plain data so both players compute identical results. */
(function (root) {
  'use strict';

  var D = {};

  D.VERSION = 3;            // bump when sim rules change (peers must match)
  D.TICK_RATE = 20;         // simulation ticks per second
  D.WORLD_W = 2600;
  D.WORLD_H = 1000;

  D.CYCLE_TICKS = 10 * D.TICK_RATE;   // income is paid every 10 s
  D.BUILD_TICKS = 5 * D.TICK_RATE;    // structures take 5 s to finish
  D.START_MINERALS = 150;
  D.BASE_INCOME = 20;
  D.INCOME_PER_COST = 0.04;           // +1 income per 25 minerals spent on production
  D.SUPPLY_CAP = 70;
  D.UNIT_CAP = 220;                   // live units per player (safety valve)
  D.SELL_REFUND = 0.4;

  D.GRID = { cols: 6, rows: 7, cell: 72, x0: 262, y0: 248 };
  D.LANE_TOP = 80;
  D.LANE_BOTTOM = 920;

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

  // Two turret pads in front of each base.
  D.TURRET = {
    key: 'turret', name: 'Turret', cost: 150, upCost: 300, r: 24, armor: 2,
    pads: [{ x: 800, y: 330 }, { x: 800, y: 670 }],
    levels: [
      { hp: 1100, dmg: 20, cd: 0.5, range: 280, splash: 0 },
      { hp: 2200, dmg: 34, cd: 0.5, range: 300, splash: 34 }
    ],
    hitsGround: true, hitsAir: true, delayTicks: 2,
    desc: 'Defends your base. Hits ground and air.'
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

  D.UNIT_KEYS.forEach(function (k, i) {
    var u = U[k];
    u.key = k;
    u.index = i;
    u.periodTicks = u.period * D.TICK_RATE;
    u.cdTicks = Math.max(1, Math.round(u.cd * D.TICK_RATE));
    u.stepDist = u.speed / D.TICK_RATE;
    u.acq = Math.max(u.range + 130, 280);
    u.delayTicks = u.delayTicks || (u.range > 40 ? 2 : 0);
    u.healTick = u.heal ? u.heal / D.TICK_RATE : 0;
    u.income = Math.round(u.cost * D.INCOME_PER_COST);
  });
  D.UNITS = U;

  D.NEXUS.cdTicks = Math.round(D.NEXUS.cd * D.TICK_RATE);
  D.TURRET.levels.forEach(function (l) { l.cdTicks = Math.round(l.cd * D.TICK_RATE); });

  // ---- geometry helpers (player 1 is the mirror image of player 0) ----
  D.mirrorX = function (owner, x) { return owner === 0 ? x : D.WORLD_W - x; };
  D.cellIndex = function (c, r) { return r * D.GRID.cols + c; };
  D.cellCenter = function (owner, c, r) {
    var g = D.GRID;
    return { x: D.mirrorX(owner, g.x0 + (c + 0.5) * g.cell), y: g.y0 + (r + 0.5) * g.cell };
  };
  D.GRID_CELLS = D.GRID.cols * D.GRID.rows;

  D.fmtTime = function (ticks) {
    var s = Math.floor(ticks / D.TICK_RATE);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = D;
  else root.NXData = D;
})(typeof self !== 'undefined' ? self : this);
