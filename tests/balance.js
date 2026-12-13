// Unit duels, to sanity-check balance: unit against unit, and upgrade path against upgrade path.
const D = require('../js/data.js'), S = require('../js/sim.js');
function duel(ka, kb, budget, codeA, codeB) {
  // equal-cost building sets fight for 4 minutes; returns nexus damage dealt by A minus by B.
  // codeA / codeB: upgrade codes (see D.upCode) the two sides start with.
  const st = S.createState(7);
  [ka, kb].forEach((k, pi) => {
    const p = st.players[pi]; p.minerals = 1e6; p.tier = 3;
    const n = Math.max(1, Math.round(budget / D.UNITS[k].cost));
    for (let i = 0; i < n; i++) S.apply(st, pi, { t: 'b', u: k, c: D.GRID.cols - 3 + (i % 3), r: Math.floor(i / 3) % D.GRID.rows }, null);
    p.up[D.UNITS[k].index] = (pi ? codeB : codeA) || 0;
  });
  let t = 0; while (st.winner < 0 && t++ < 5 * 60 * 20) S.step(st, null);
  const front = st.units.reduce((s, u) => s + u.x, 0) / Math.max(1, st.units.length);
  return { a: D.NEXUS.hp - st.structs[1].hp, b: D.NEXUS.hp - st.structs[0].hp, front: Math.round(front), ka: st.players[0].kills, kb: st.players[1].kills };
}
const mode = process.argv[2] || 'duel';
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
      const v = r.a > r.b + 150 ? '+' : (r.b > r.a + 150 ? '-' : (r.front > D.WORLD_W / 2 + 150 ? '>' : (r.front < D.WORLD_W / 2 - 150 ? '<' : '=')));
      if (v === '+' || v === '>') wins[a] = (wins[a] || 0) + 1;
      line += v.padStart(6);
    });
    console.log(line + '   wins ' + (wins[a] || 0));
  });
} else if (mode === 'paths') {
  // a finished path should beat the plain unit; the last column shows which path wins head to head
  const full = D.upCode(2, 0), other = D.upCode(0, 2);
  const verdict = r => r.a > r.b + 150 ? 'wins' : (r.b > r.a + 150 ? 'LOSES' : (r.ka > r.kb * 1.15 ? 'ahead' : (r.kb > r.ka * 1.15 ? 'behind' : 'even')));
  console.log('unit'.padEnd(13) + 'path'.padEnd(13) + 'vs plain'.padEnd(10) + 'kills'.padEnd(10) + '| path A vs path B');
  D.UNIT_KEYS.filter(k => !D.UNITS[k].heal).forEach(k => {
    const ab = duel(k, k, 1200, full, other);
    [full, other].forEach((code, i) => {
      const r = duel(k, k, 1200, code, 0);
      console.log((i ? '' : k).padEnd(13) + D.UPGRADES[k][i].name.padEnd(13) + verdict(r).padEnd(10) + (r.ka + '/' + r.kb).padEnd(10) + (i ? '' : '| A ' + verdict(ab) + ' (' + ab.ka + '/' + ab.kb + ')'));
    });
  });
} else {
  console.log('usage: node tests/balance.js duel | paths');
}
