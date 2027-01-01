// Seeded physics fingerprint: a fixed sequence of mallet moves over many steps,
// hashed. A normal match (no power-ups, no mutators) must keep the same value
// after any shared/physics.ts change.
// Run: npx tsx scripts/fingerprint.ts
import { createWorld, step, resetPuck } from '../shared/physics';
import { PHYS_DT, TABLE_W, TABLE_H } from '../shared/constants';
import type { PhysEvent } from '../shared/types';

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function fingerprint(seed = 42, steps = 60000) {
  const r = rng(seed);
  const w = createWorld();
  resetPuck(w); w.puckActive = true;
  let h = 2166136261, goals = 0, hits = 0;
  const mix = (n: number) => { h = Math.imul(h ^ (Math.round(n * 1000) | 0), 16777619) >>> 0; };
  for (let i = 0; i < steps; i++) {
    if (i % 7 === 0) {
      w.mallets[0].tx = r() * TABLE_W; w.mallets[0].ty = TABLE_H / 2 + r() * TABLE_H / 2;
      w.mallets[1].tx = r() * TABLE_W; w.mallets[1].ty = r() * TABLE_H / 2;
    }
    const ev: PhysEvent[] = [];
    step(w, PHYS_DT, ev);
    for (const e of ev) { if (e.type === 'goal') { goals++; resetPuck(w, e.side === 0 ? 1 : 0); w.puckActive = true; } if (e.type === 'mallet') hits++; }
    mix(w.puck.x); mix(w.puck.y); mix(w.puck.vx); mix(w.mallets[0].x); mix(w.mallets[1].y);
  }
  return { hash: h.toString(16), goals, hits };
}
if (process.argv[1]?.endsWith("fingerprint.ts")) {
const fp = fingerprint();
console.log(JSON.stringify(fp));
}
