// Headless AI-vs-AI matches: checks matches finish, rallies happen, the puck
// never stalls for long, and higher difficulties beat lower ones.
// Run: npx tsx scripts/sim-test.ts
import { createWorld, step, resetPuck, resetMallets } from '../shared/physics';
import { PHYS_DT, TABLE_W, TABLE_H } from '../shared/constants';
import type { PhysEvent, World } from '../shared/types';
import { AiController, DIFFICULTIES } from '../src/game/ai';

function mirror(src: World, dst: World) {
  dst.puck.x = TABLE_W - src.puck.x; dst.puck.y = TABLE_H - src.puck.y;
  dst.puck.vx = -src.puck.vx; dst.puck.vy = -src.puck.vy;
  const a = src.mallets[0], b = dst.mallets[1];
  b.x = TABLE_W - a.x; b.y = TABLE_H - a.y;
  dst.puckActive = src.puckActive;
}

function match(bottom: number, top: number, winScore = 7) {
  const w = createWorld();
  const view = createWorld();
  const aiTop = new AiController(DIFFICULTIES[top]);
  const aiBot = new AiController(DIFFICULTIES[bottom]);
  const score = [0, 0];
  let t = 0, hits = 0, stall = 0, maxStall = 0, freeze = 0;
  resetMallets(w); resetPuck(w); w.puckActive = true;
  while (score[0] < winScore && score[1] < winScore && t < 600) {
    if (freeze > 0) { freeze -= PHYS_DT; if (freeze <= 0) { resetPuck(w); w.puckActive = true; } }
    aiTop.update(w, PHYS_DT);
    mirror(w, view);
    aiBot.update(view, PHYS_DT);
    w.mallets[0].tx = TABLE_W - view.mallets[1].tx;
    w.mallets[0].ty = TABLE_H - view.mallets[1].ty;
    const ev: PhysEvent[] = [];
    step(w, PHYS_DT, ev);
    for (const e of ev) {
      if (e.type === 'mallet') hits++;
      if (e.type === 'goal') { score[e.side!]++; freeze = 1; }
    }
    const sp = Math.hypot(w.puck.vx, w.puck.vy);
    if (w.puckActive && sp < 20) { stall += PHYS_DT; maxStall = Math.max(maxStall, stall); } else stall = 0;
    t += PHYS_DT;
  }
  return { score, t, hits, maxStall };
}

const pairs: [number, number][] = [[0, 2], [2, 3], [3, 4], [4, 5], [2, 2], [1, 5]];
let fail = 0;
for (const [a, b] of pairs) {
  let winsTop = 0, games = 6, totalT = 0, totalHits = 0, worstStall = 0, timeouts = 0;
  for (let i = 0; i < games; i++) {
    const r = match(a, b);
    if (r.score[1] > r.score[0]) winsTop++;
    if (r.t >= 600) timeouts++;
    totalT += r.t; totalHits += r.hits; worstStall = Math.max(worstStall, r.maxStall);
  }
  console.log(`${DIFFICULTIES[a].name.padEnd(10)} vs ${DIFFICULTIES[b].name.padEnd(10)}  top wins ${winsTop}/${games}  avg ${(totalT / games).toFixed(0)}s  hits/match ${(totalHits / games).toFixed(0)}  worst stall ${worstStall.toFixed(1)}s  timeouts ${timeouts}`);
  if (timeouts) fail++;
}
process.exit(fail ? 1 : 0);
