// Headless physics checks: tunnelling, containment, goal detection, pinning.
// Run with `npm test`.
import { createWorld, step, resetPuck } from '../shared/physics';
import { PHYS_DT, TABLE_W, TABLE_H, PUCK_R, MALLET_R, GOAL_X0, GOAL_X1 } from '../shared/constants';
import type { PhysEvent } from '../shared/types';

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
}

// 1. Fast mallet flick never passes through a stationary puck.
{
  let passes = 0;
  for (let k = 0; k < 200; k++) {
    const w = createWorld();
    w.puckActive = true;
    w.puck.x = 200 + Math.random() * 600; w.puck.y = 1100; w.puck.vx = w.puck.vy = 0;
    const m = w.mallets[0];
    m.x = w.puck.x + (Math.random() - 0.5) * 60; m.y = 1500;
    m.tx = m.x; m.ty = 830; // huge single-frame flick upward
    const ev: PhysEvent[] = [];
    for (let i = 0; i < 6; i++) step(w, PHYS_DT, ev);
    const hit = ev.some((e) => e.type === 'mallet');
    const behind = w.puck.y > m.y; // puck ended up behind the mallet = tunnelled
    if (!hit || behind) passes++;
  }
  check('no mallet tunnelling (200 random flicks)', passes === 0, `bad=${passes}`);
}

// 2. Puck stays on the table except through goals (random chaos).
{
  let escapes = 0, goals = 0;
  for (let k = 0; k < 300; k++) {
    const w = createWorld();
    w.puckActive = true;
    resetPuck(w);
    const a = Math.random() * Math.PI * 2;
    w.puck.vx = Math.cos(a) * 3400; w.puck.vy = Math.sin(a) * 3400; w.puck.spin = (Math.random() - 0.5) * 80;
    for (let i = 0; i < 1200 && w.puckActive; i++) {
      // jittery mallets
      w.mallets.forEach((m) => { m.tx = Math.random() * TABLE_W; m.ty = Math.random() * TABLE_H; });
      const ev: PhysEvent[] = [];
      step(w, PHYS_DT, ev);
      const p = w.puck;
      if (ev.some((e) => e.type === 'goal')) { goals++; break; }
      const inMouth = p.x > GOAL_X0 && p.x < GOAL_X1;
      if (p.x < PUCK_R - 0.5 || p.x > TABLE_W - PUCK_R + 0.5) escapes++;
      if (!inMouth && (p.y < PUCK_R - 0.5 || p.y > TABLE_H - PUCK_R + 0.5)) escapes++;
      for (const m of w.mallets) if (Math.hypot(m.x - p.x, m.y - p.y) < PUCK_R + MALLET_R - 1) escapes++;
    }
  }
  check('puck contained & never overlaps mallets (300 chaotic rallies)', escapes === 0, `violations=${escapes} goals=${goals}`);
}

// 3. Straight shot into the top goal scores for side 0.
{
  const w = createWorld();
  w.puckActive = true;
  w.puck.x = TABLE_W / 2; w.puck.y = 600; w.puck.vx = 0; w.puck.vy = -2000;
  w.mallets[1].x = w.mallets[1].tx = 100; // keep keeper out of the way
  const ev: PhysEvent[] = [];
  for (let i = 0; i < 120 && w.puckActive; i++) step(w, PHYS_DT, ev);
  const g = ev.find((e) => e.type === 'goal');
  check('goal detected for bottom player', !!g && g.side === 0);
}

// 4. Shot at the post bounces back instead of scoring.
{
  const w = createWorld();
  w.puckActive = true;
  w.puck.x = GOAL_X0 - PUCK_R - 5; w.puck.y = 600; w.puck.vx = 0; w.puck.vy = -2000;
  w.mallets[1].x = w.mallets[1].tx = 900;
  const ev: PhysEvent[] = [];
  for (let i = 0; i < 90 && w.puckActive; i++) step(w, PHYS_DT, ev);
  check('wide shot rebounds (no goal)', !ev.some((e) => e.type === 'goal') && w.puck.vy > 0);
}

// 5. Mallet pinning puck into the wall does not trap or eject it.
{
  const w = createWorld();
  w.puckActive = true;
  w.puck.x = PUCK_R + 2; w.puck.y = 1200;
  const m = w.mallets[0];
  m.x = 200; m.y = 1200;
  const ev: PhysEvent[] = [];
  let bad = 0;
  for (let i = 0; i < 240; i++) {
    m.tx = 0; m.ty = 1200; // keep shoving into the wall
    step(w, PHYS_DT, ev);
    if (w.puck.x < PUCK_R - 0.5 || Math.hypot(m.x - w.puck.x, m.y - w.puck.y) < PUCK_R + MALLET_R - 1) bad++;
  }
  check('pinning against wall stays stable', bad === 0, `bad=${bad}`);
}

process.exit(failures ? 1 : 0);
