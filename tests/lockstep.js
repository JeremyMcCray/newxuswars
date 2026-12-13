// Two NetSessions joined by an in-memory link with latency and jitter.
// Checks: both sides stay identical, and a deliberately corrupted guest is repaired.
const D = require('../js/data.js'), S = require('../js/sim.js'), AI = require('../js/ai.js'), NET = require('../js/net.js');

function link(latency, jitter, rng) {
  const q = []; let now = 0, seq = 0;
  const mk = () => ({ onmessage: null, send(obj) { q.push({ at: now + latency + rng() * jitter, seq: seq++, to: this.peer, m: JSON.parse(JSON.stringify(obj)) }); } });
  const a = mk(), b = mk(); a.peer = b; b.peer = a;
  return {
    a, b,
    pump(t) {
      now = t;
      // reliable + ordered, like the data channel: deliver in send order once due
      while (q.length && q[0].at <= now) { const p = q.shift(); p.to.onmessage(p.m); }
    }
  };
}
function mulberry(s) { return () => { s = (s + 0x6D2B79F5) | 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function run(name, latency, jitter, minutes, corruptAt) {
  const rng = mulberry(99);
  const L = link(latency, jitter, rng);
  let now = 0;
  const host = new NET.NetSession(L.a, true, 4242, () => now);
  const guest = new NET.NetSession(L.b, false, 4242, () => now);
  L.a.onmessage = m => host.onMessage(m, now);
  L.b.onmessage = m => guest.onMessage(m, now);
  const ai0 = AI.create(0, 'hard', 5), ai1 = AI.create(1, 'normal', 6);
  let lastT0 = -1, lastT1 = -1, lastCheck = 0, corrupted = false, stalls = 0, checks = 0, mismatches = 0;
  const end = minutes * 60000;
  while (now < end && host.state.winner < 0) {
    // uneven frame pacing on both sides
    now += 8 + rng() * 30;
    L.pump(now);
    host.update(now + 0); guest.update(now + (rng() - 0.5) * 6);
    if (host.state.tick !== lastT0) { lastT0 = host.state.tick; const c = ai0.update(host.state); if (c) c.forEach(x => host.issue(x)); }
    if (guest.state.tick !== lastT1) { lastT1 = guest.state.tick; const c = ai1.update(guest.state); if (c) c.forEach(x => guest.issue(x)); }
    if (corruptAt && !corrupted && now > corruptAt) { guest.state.players[0].minerals += 5; guest.state.units.forEach(u => { u.x += 0.25; }); corrupted = true; }
    if (host.waiting || guest.waiting) stalls++;
    if (host.state.tick === guest.state.tick && host.state.tick % 200 === 0 && host.state.tick !== lastCheck) {
      lastCheck = host.state.tick; checks++;
      if (S.hash(host.state) !== S.hash(guest.state)) mismatches++;
    }
  }
  // let the slower side catch up to the same tick, then compare
  for (let i = 0; i < 200 && host.state.tick !== guest.state.tick; i++) { now += 20; L.pump(now); host.update(now); guest.update(now); }
  const same = host.state.tick === guest.state.tick && S.hash(host.state) === S.hash(guest.state);
  console.log(`${name}: tick ${host.state.tick}/${guest.state.tick} winner ${host.state.winner}/${guest.state.winner} identical=${same} desyncs h${host.desyncs}/g${guest.desyncs} checks ${checks} mismatched ${mismatches} stalled-frames ${stalls} units ${host.state.units.length}`);
  return { same, host, guest, mismatches };
}
let ok = true;
let r = run('lan 20ms', 20, 10, 6); ok = ok && r.same && r.host.desyncs === 0;
r = run('wan 120ms jitter 80', 120, 80, 6); ok = ok && r.same && r.host.desyncs === 0;
r = run('bad 350ms jitter 300', 350, 300, 4); ok = ok && r.same && r.host.desyncs === 0;
r = run('corrupted guest', 60, 30, 5, 90000); ok = ok && r.same && r.host.desyncs >= 1 && r.mismatches <= 2;
// serialization round trip must not change the hash or the future
const a = S.createState(5); const ai = [AI.create(0, 'hard', 1), AI.create(1, 'hard', 2)];
const stepAll = (st, n) => { for (let i = 0; i < n; i++) { for (let p = 0; p < 2; p++) { const c = ai[p].update(st); if (c) c.forEach(x => S.apply(st, p, x, null)); } S.step(st, null); } };
stepAll(a, 6000);
const b = S.deserialize(S.serialize(a));
const rt = S.hash(a) === S.hash(b);
for (let i = 0; i < 2000; i++) { S.step(a, null); S.step(b, null); }
const rt2 = S.hash(a) === S.hash(b);
console.log('snapshot round trip identical:', rt, 'and after 2000 more ticks:', rt2);
ok = ok && rt && rt2;
console.log(ok ? 'ALL LOCKSTEP TESTS PASSED' : 'FAILURES');
process.exit(ok ? 0 : 1);
