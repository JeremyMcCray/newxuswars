// AI-vs-AI matches and unit duels, to sanity-check balance and game length.
const D = require('../js/data.js'), S = require('../js/sim.js'), AI = require('../js/ai.js');
function match(l0, l1, seed, maxMin) {
  const st = S.createState(seed);
  const a = [AI.create(0, l0, seed + 1), AI.create(1, l1, seed + 2)];
  const maxT = (maxMin || 40) * 60 * D.TICK_RATE;
  while (st.winner < 0 && st.tick < maxT) {
    for (let i = 0; i < 2; i++) { const c = a[i].update(st); if (c) c.forEach(x => S.apply(st, i, x, null)); }
    S.step(st, null);
  }
  return st;
}
function comp(p) { const c = {}; p.grid.forEach(b => { if (b) c[b.u] = (c[b.u] || 0) + 1; }); return Object.entries(c).map(([k, v]) => k.slice(0, 4) + v).join(' '); }
function duel(ka, kb, budget) {
  // equal-cost building sets fight for 4 minutes; returns nexus damage dealt by A minus by B
  const st = S.createState(7);
  [ka, kb].forEach((k, pi) => {
    const p = st.players[pi]; p.minerals = 1e6; p.tier = 3;
    const n = Math.max(1, Math.round(budget / D.UNITS[k].cost));
    for (let i = 0; i < n; i++) S.apply(st, pi, { t: 'b', u: k, c: 3 + (i % 3), r: Math.floor(i / 3) % 7 }, null);
  });
  let t = 0; while (st.winner < 0 && t++ < 5 * 60 * 20) S.step(st, null);
  const front = st.units.reduce((s, u) => s + u.x, 0) / Math.max(1, st.units.length);
  return { a: D.NEXUS.hp - st.structs[1].hp, b: D.NEXUS.hp - st.structs[0].hp, front: Math.round(front), ka: st.players[0].kills, kb: st.players[1].kills };
}
const mode = process.argv[2] || 'match';
if (mode === 'duel') {
  const keys = D.UNIT_KEYS.filter(k => !D.UNITS[k].heal);
  console.log('row unit vs column unit, 1200 minerals each: + means row pushes into column\'s base');
  console.log(''.padEnd(6) + keys.map(k => k.slice(0, 5).padStart(6)).join(''));
  const wins = {};
  keys.forEach(a => {
    let line = a.slice(0, 5).padEnd(6);
    keys.forEach(b => {
      if (a === b) { line += '     .'; return; }
      const r = duel(a, b, 1200);
      const v = r.a > r.b + 150 ? '+' : (r.b > r.a + 150 ? '-' : (r.front > 1650 ? '>' : (r.front < 1350 ? '<' : '=')));
      if (v === '+' || v === '>') wins[a] = (wins[a] || 0) + 1;
      line += v.padStart(6);
    });
    console.log(line + '   wins ' + (wins[a] || 0));
  });
} else {
  const pairs = [['hard', 'hard'], ['hard', 'normal'], ['normal', 'easy'], ['normal', 'normal'], ['easy', 'hard']];
  const t0 = Date.now();
  pairs.forEach(([l0, l1]) => {
    for (let s = 1; s <= 4; s++) {
      const st = match(l0, l1, s * 1000 + 17);
      const p = st.players;
      console.log(`${l0} vs ${l1} seed ${s}: winner ${st.winner} at ${D.fmtTime(st.tick)} | inc ${p[0].income}/${p[1].income} sup ${p[0].supply}/${p[1].supply} tier ${p[0].tier}/${p[1].tier} up ${p[0].w}${p[0].a}/${p[1].w}${p[1].a} nukes ${p[0].nukes}/${p[1].nukes} units ${st.units.length}`);
      if (s === 1) console.log('   P0: ' + comp(p[0]) + '\n   P1: ' + comp(p[1]));
    }
  });
  console.log('ms', Date.now() - t0);
}
