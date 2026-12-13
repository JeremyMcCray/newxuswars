const D = require('../js/data.js'), S = require('../js/sim.js'), AI = require('../js/ai.js');
function match(l0, l1, seed) {
  const st = S.createState(seed);
  const a = [AI.create(0, l0, seed + 1), AI.create(1, l1, seed + 2)];
  while (st.winner < 0 && st.tick < 40 * 1200) {
    for (let i = 0; i < 2; i++) { const c = a[i].update(st); if (c) c.forEach(x => S.apply(st, i, x, null)); }
    S.step(st, null);
  }
  return st;
}
const [A, B, N] = [process.argv[2], process.argv[3], +process.argv[4] || 6];
let wa = 0, wb = 0, dr = 0, tsum = 0;
for (let s = 0; s < N; s++) {
  const swap = s % 2 === 1;
  const st = match(swap ? B : A, swap ? A : B, 31 + s * 7919);
  const w = st.winner; tsum += st.tick;
  if (w === 0 || w === 1) { if ((w === 0) !== swap) wa++; else wb++; } else dr++;
}
console.log(`${A} ${wa} - ${wb} ${B} (draws ${dr}) avg length ${D.fmtTime(tsum / N)}`);
