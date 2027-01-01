// Deterministic air-hockey physics. Pure functions over plain objects so the
// exact same code runs in the browser (offline modes, prediction) and on the
// authoritative WebSocket server.
//
// Highlights
// - fixed timestep (PHYS_DT) — callers accumulate real time and step N times
// - swept circle-vs-circle test between puck and each moving mallet, solved in
//   the mallet's frame, so a fast flick can never tunnel through the puck
// - wall/post/goal-jamb collisions as closest-point tests against segments;
//   per-step travel is capped below PUCK_R so walls cannot be tunnelled either
// - mallets are kinematic (infinite mass): impact = reflected relative velocity,
//   so the angle depends on contact point and mallet velocity
// - final de-penetration pushes the MALLET out, so the puck never gets pinned
//   inside a wall by a mallet

import {
  TABLE_W, TABLE_H, CENTER_Y, PUCK_R, MALLET_R, GOAL_X0, GOAL_X1,
  MAX_PUCK_SPEED, MALLET_MAX_SPEED, FRICTION, WALL_RESTITUTION,
  MALLET_RESTITUTION, HIT_BOOST, SPIN_DECAY, SPIN_CURVE, MAX_SPIN, PHYS_DT,
} from './constants';
import type { World, Mallet, Puck, PhysEvent, Side, Obstacle } from './types';

const HIT_R = PUCK_R + MALLET_R;
/** Contact distance for a mallet (power-ups can grow one; absent = classic size). */
const hitR = (m: Mallet) => (m.r === undefined ? HIT_R : PUCK_R + m.r);
const JAMB_DEPTH = 220;

export function createWorld(): World {
  return {
    puck: { x: TABLE_W / 2, y: CENTER_Y, vx: 0, vy: 0, spin: 0 },
    mallets: [
      makeMallet(TABLE_W / 2, TABLE_H - 170),
      makeMallet(TABLE_W / 2, 170),
    ],
    puckActive: false,
    speedScale: 1,
  };
}

function makeMallet(x: number, y: number): Mallet {
  return { x, y, vx: 0, vy: 0, tx: x, ty: y };
}

/** Zone a mallet is allowed to occupy (its own half, inside the walls). */
export function malletBounds(side: Side) {
  const minX = MALLET_R;
  const maxX = TABLE_W - MALLET_R;
  return side === 0
    ? { minX, maxX, minY: CENTER_Y + MALLET_R * 0.6, maxY: TABLE_H - MALLET_R }
    : { minX, maxX, minY: MALLET_R, maxY: CENTER_Y - MALLET_R * 0.6 };
}

export function clampToZone(side: Side, x: number, y: number) {
  const b = malletBounds(side);
  return {
    x: Math.min(b.maxX, Math.max(b.minX, x)),
    y: Math.min(b.maxY, Math.max(b.minY, y)),
  };
}

export function resetPuck(world: World, servingTo?: Side) {
  const p = world.puck;
  p.x = TABLE_W / 2;
  // Centre spot by default; optionally nudged into the conceding player's half.
  p.y = servingTo === undefined ? CENTER_Y : servingTo === 0 ? CENTER_Y + 150 : CENTER_Y - 150;
  p.vx = p.vy = p.spin = 0;
  p.portalCd = 0; p.gates = 0;
  world.extraPucks?.forEach((e, i) => {
    e.x = TABLE_W / 2 + (i % 2 ? 1 : -1) * 240 * (1 + Math.floor(i / 2) * 0.6);
    e.y = p.y;
    e.vx = e.vy = e.spin = 0;
    e.portalCd = 0; e.gates = 0;
  });
}

export function resetMallets(world: World) {
  const [a, b] = world.mallets;
  Object.assign(a, makeMallet(TABLE_W / 2, TABLE_H - 170));
  Object.assign(b, makeMallet(TABLE_W / 2, 170));
}

interface MalletRef { m: Mallet; side: Side; who: number }

/** Every mallet in play with its side and index (0,1 main; 2.. = world.more). */
export function allMallets(world: World): MalletRef[] {
  const list: MalletRef[] = world.mods?.solo
    ? [{ m: world.mallets[0], side: 0, who: 0 }]
    : [{ m: world.mallets[0], side: 0, who: 0 }, { m: world.mallets[1], side: 1, who: 1 }];
  world.more?.forEach((t, i) => list.push({ m: t.m, side: t.side, who: i + 2 }));
  return list;
}

/** Main puck followed by any extra pucks. */
export function allPucks(world: World): Puck[] {
  return world.extraPucks?.length ? [world.puck, ...world.extraPucks] : [world.puck];
}

/** Goal mouth [x0, x1] for the top (1) or bottom (0) goal. */
export function goalBounds(world: World | undefined, goal: Side): [number, number] {
  const w = world?.mods?.goalW?.[goal];
  if (w === undefined) return [GOAL_X0, GOAL_X1];
  return [(TABLE_W - w) / 2, (TABLE_W + w) / 2];
}

/** Advance the world by exactly `dt` seconds. Events are appended to `out`. */
export function step(world: World, dt: number, out: PhysEvent[]): void {
  world.time = (world.time ?? 0) + dt;
  // 1. Kinematic mallets chase their targets with a speed cap.
  const all = allMallets(world);
  const m0 = all.map((a) => ({ x: a.m.x, y: a.m.y }));
  all.forEach((a) => moveMallet(a.m, a.side, dt));
  if (world.more?.length) separateTeammates(all);
  moveObstacles(world);

  if (!world.puckActive) {
    separate(world, all);
    return;
  }

  const pucks = allPucks(world);
  for (let k = 0; k < pucks.length; k++) {
    const scored = stepPuck(world, pucks[k], k, dt, all, m0, out);
    if (scored !== null) {
      const p = pucks[k];
      out.push({ type: 'goal', side: scored, intensity: 1, x: p.x, y: p.y, puck: k });
      world.puckActive = false;
      return;
    }
  }
  if (pucks.length > 1) puckPuck(pucks, out);

  // 5. Never leave the puck overlapping a mallet.
  separate(world, all);
}

/** Integrate one puck for `dt`. Returns the side that scored, or null. */
function stepPuck(world: World, p: Puck, k: number, dt: number, all: MalletRef[], m0: { x: number; y: number }[], out: PhysEvent[]): Side | null {
  const mods = world.mods;
  // 2. Integrate puck: damping, spin curve.
  const damp = Math.exp(-FRICTION * (mods?.friction ?? 1) * dt);
  p.vx *= damp;
  p.vy *= damp;
  if (p.spin !== 0) {
    const a = p.spin * SPIN_CURVE * dt;
    const c = Math.cos(a), s = Math.sin(a);
    const vx = p.vx * c - p.vy * s;
    p.vy = p.vx * s + p.vy * c;
    p.vx = vx;
    p.spin *= Math.exp(-SPIN_DECAY * dt);
    if (Math.abs(p.spin) < 0.05) p.spin = 0;
  }
  if (mods?.wells) {
    for (const w of mods.wells) {
      const dx = w.x - p.x, dy = w.y - p.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < w.r && d > 1) {
        const f = w.strength * (1 - d / w.r);
        p.vx += (dx / d) * f * dt;
        p.vy += (dy / d) * f * dt;
      }
    }
  }
  const px0 = p.x, py0 = p.y;
  let px1 = p.x + p.vx * dt;
  let py1 = p.y + p.vy * dt;

  // 3. Continuous puck-vs-mallet collision (earliest mallet).
  let hit: { t: number; i: number } | null = null;
  for (let i = 0; i < all.length; i++) {
    const m = all[i].m;
    const t = sweep(px0, py0, px1, py1, m0[i].x, m0[i].y, m.x, m.y, hitR(m));
    if (t !== null && (!hit || t < hit.t)) hit = { t, i };
  }
  if (hit) {
    const { t, i } = hit;
    const { m, side } = all[i];
    const mcx = m0[i].x + (m.x - m0[i].x) * t;
    const mcy = m0[i].y + (m.y - m0[i].y) * t;
    let pcx = px0 + (px1 - px0) * t;
    let pcy = py0 + (py1 - py0) * t;
    let nx = pcx - mcx, ny = pcy - mcy;
    let len = Math.hypot(nx, ny);
    if (len < 1e-6) { nx = 0; ny = side === 0 ? -1 : 1; len = 1; }
    nx /= len; ny /= len;
    const mvx = (m.x - m0[i].x) / dt;
    const mvy = (m.y - m0[i].y) / dt;
    const rvx = p.vx - mvx, rvy = p.vy - mvy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const e = MALLET_RESTITUTION;
      p.vx -= (1 + e) * vn * nx;
      p.vy -= (1 + e) * vn * ny;
      // Tangential slip becomes spin (and a little drag).
      const tx = -ny, ty = nx;
      const vt = rvx * tx + rvy * ty;
      p.spin = clamp(p.spin + (vt / PUCK_R) * 0.22, -MAX_SPIN, MAX_SPIN);
      p.vx -= vt * tx * 0.06;
      p.vy -= vt * ty * 0.06;
      // Driven hits (mallet moving into the puck) gain a little extra pace.
      const drive = -(mvx * nx + mvy * ny);
      if (drive < -200) { p.vx *= HIT_BOOST; p.vy *= HIT_BOOST; }
      if (world.speedScale !== 1) { p.vx *= world.speedScale; p.vy *= world.speedScale; }
      out.push({ type: 'mallet', side, intensity: clamp(-vn / 3000, 0.05, 1), x: pcx, y: pcy, puck: k, who: all[i].who });
    }
    // Place the puck on the contact surface and spend the remaining time.
    pcx = mcx + nx * (hitR(m) + 0.5);
    pcy = mcy + ny * (hitR(m) + 0.5);
    const rest = (1 - t) * dt;
    px1 = pcx + p.vx * rest;
    py1 = pcy + p.vy * rest;
  }
  p.x = px1;
  p.y = py1;

  limitSpeed(p, MAX_PUCK_SPEED * world.speedScale);

  if (mods) props(world, p, k, out);

  // 4. Walls, goal jambs, goals.
  return walls(p, out, world, k);
}

/** Obstacles, gates and portals. */
function props(world: World, p: Puck, k: number, out: PhysEvent[]) {
  const mods = world.mods!;
  mods.obstacles?.forEach((o, gi) => {
    const dx = p.x - o.x, dy = p.y - o.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const R = o.r + PUCK_R;
    if (o.kind === 'gate') {
      const inside = d < o.r;
      const bit = 1 << gi;
      const was = ((p.gates ?? 0) & bit) !== 0;
      if (inside && !was) out.push({ type: 'gate', intensity: 0.5, x: o.x, y: o.y, puck: k, gate: gi });
      p.gates = inside ? (p.gates ?? 0) | bit : (p.gates ?? 0) & ~bit;
      return;
    }
    if (d >= R) return;
    const nx = d < 1e-6 ? 0 : dx / d, ny = d < 1e-6 ? 1 : dy / d;
    p.x = o.x + nx * R; p.y = o.y + ny * R;
    // Moving blockers push with their own velocity.
    const ovx = obstacleVx(o, world.time ?? 0);
    const rvx = p.vx - ovx, rvy = p.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      p.vx -= (1 + WALL_RESTITUTION) * vn * nx;
      p.vy -= (1 + WALL_RESTITUTION) * vn * ny;
      p.spin *= 0.6;
      out.push({ type: 'wall', intensity: clamp(-vn / 2600, 0.03, 1), x: p.x - nx * PUCK_R, y: p.y - ny * PUCK_R, puck: k });
    }
  });
  const pt = mods.portals;
  if (pt) {
    p.portalCd = Math.max(0, (p.portalCd ?? 0) - PHYS_DT);
    if (p.portalCd === 0) {
      for (let i = 0; i < 2; i++) {
        const a = pt[i], b = pt[1 - i];
        const dx = p.x - a.x, dy = p.y - a.y;
        if (dx * dx + dy * dy < a.r * a.r) {
          const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1;
          const off = b.r * 0.2;
          p.x = b.x + (p.vx / sp) * off;
          p.y = b.y + (p.vy / sp) * off;
          p.portalCd = 0.5;
          out.push({ type: 'portal', intensity: 0.8, x: b.x, y: b.y, puck: k, gate: i });
          break;
        }
      }
    }
  }
}

export function obstacleX(o: Obstacle, time: number) {
  return o.amp ? (o.cx ?? o.x) + o.amp * Math.sin(time * (o.freq ?? 1) + (o.phase ?? 0)) : o.x;
}
function obstacleVx(o: Obstacle, time: number) {
  return o.amp ? o.amp * (o.freq ?? 1) * Math.cos(time * (o.freq ?? 1) + (o.phase ?? 0)) : 0;
}
function moveObstacles(world: World) {
  world.mods?.obstacles?.forEach((o) => { if (o.amp) o.x = obstacleX(o, world.time ?? 0); });
}

/** Elastic collisions between pucks (equal mass). */
function puckPuck(pucks: Puck[], out: PhysEvent[]) {
  const D = PUCK_R * 2;
  for (let i = 0; i < pucks.length; i++) {
    for (let j = i + 1; j < pucks.length; j++) {
      const a = pucks[i], b = pucks[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= D || d < 1e-6) continue;
      const nx = dx / d, ny = dy / d;
      const push = (D - d) / 2 + 0.25;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      // Never shove a puck through a side rail.
      a.x = clamp(a.x, PUCK_R, TABLE_W - PUCK_R);
      b.x = clamp(b.x, PUCK_R, TABLE_W - PUCK_R);
      const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (vn < 0) {
        const j2 = -(1 + 0.95) * vn / 2;
        a.vx -= j2 * nx; a.vy -= j2 * ny;
        b.vx += j2 * nx; b.vy += j2 * ny;
        out.push({ type: 'wall', intensity: clamp(-vn / 2600, 0.03, 1), x: a.x + nx * PUCK_R, y: a.y + ny * PUCK_R, puck: i });
      }
    }
  }
}

/** Keep two mallets on the same team from overlapping. */
function separateTeammates(all: MalletRef[]) {
  const D = MALLET_R * 2;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (all[i].side !== all[j].side) continue;
      const a = all[i].m, b = all[j].m;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= D) continue;
      const nx = d < 1e-6 ? 1 : dx / d, ny = d < 1e-6 ? 0 : dy / d;
      const k = (D - d) / 2;
      const ca = clampToZone(all[i].side, a.x - nx * k, a.y - ny * k);
      const cb = clampToZone(all[j].side, b.x + nx * k, b.y + ny * k);
      a.x = ca.x; a.y = ca.y; b.x = cb.x; b.y = cb.y;
    }
  }
}

function moveMallet(m: Mallet, side: Side, dt: number) {
  const t = clampToZone(side, m.tx, m.ty);
  let dx = t.x - m.x, dy = t.y - m.y;
  const d = Math.hypot(dx, dy);
  const maxStep = MALLET_MAX_SPEED * dt;
  if (d > maxStep) { dx *= maxStep / d; dy *= maxStep / d; }
  const nx = m.x + dx, ny = m.y + dy;
  // Light smoothing on the *reported* velocity keeps impacts consistent even
  // when touch events arrive unevenly; position itself is exact.
  m.vx = m.vx * 0.35 + (dx / dt) * 0.65;
  m.vy = m.vy * 0.35 + (dy / dt) * 0.65;
  m.x = nx; m.y = ny;
}

/**
 * Earliest normalised time t∈[0,1] at which the moving puck touches the moving
 * mallet, or null. Solved as a ray (relative motion) against a circle.
 */
function sweep(
  px0: number, py0: number, px1: number, py1: number,
  mx0: number, my0: number, mx1: number, my1: number, R: number = HIT_R,
): number | null {
  const rx = px0 - mx0, ry = py0 - my0;
  const dx = (px1 - px0) - (mx1 - mx0);
  const dy = (py1 - py0) - (my1 - my0);
  const c = rx * rx + ry * ry - R * R;
  if (c < 0) return 0; // already touching at the start of the step
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return null;
  const b = 2 * (rx * dx + ry * dy);
  if (b >= 0) return null; // moving apart
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** Returns the side that scored, or null. */
function walls(p: Puck, out: PhysEvent[], world?: World, k = 0): Side | null {
  const R = PUCK_R;
  const custom = !!world?.mods?.goalW;
  const [tx0, tx1] = custom ? goalBounds(world, 1) : [GOAL_X0, GOAL_X1];
  const [bx0, bx1] = custom ? goalBounds(world, 0) : [GOAL_X0, GOAL_X1];
  const inTop = p.x > tx0 && p.x < tx1;
  const inBot = p.x > bx0 && p.x < bx1;

  // Side walls (only matter while the puck is on the table proper).
  if (p.x < R) {
    p.x = R + (R - p.x);
    bounceWall(p, 1, 0, out, k);
  } else if (p.x > TABLE_W - R) {
    p.x = TABLE_W - R - (p.x - (TABLE_W - R));
    bounceWall(p, -1, 0, out, k);
  }

  // End walls outside the goal mouth.
  if (p.y < R && !inTop) {
    p.y = R + (R - p.y);
    bounceWall(p, 0, 1, out, k);
  } else if (p.y > TABLE_H - R && !inBot) {
    p.y = TABLE_H - R - (p.y - (TABLE_H - R));
    bounceWall(p, 0, -1, out, k);
  }

  // Goal posts + jambs: vertical segments going out of the table at each post.
  if (p.y < R || p.y > TABLE_H - R) {
    const top = p.y < CENTER_Y;
    for (const jx of top ? [tx0, tx1] : [bx0, bx1]) {
      const y0 = top ? -JAMB_DEPTH : TABLE_H;
      const y1 = top ? 0 : TABLE_H + JAMB_DEPTH;
      const cy = clamp(p.y, y0, y1);
      let nx = p.x - jx, ny = p.y - cy;
      const d = Math.hypot(nx, ny);
      if (d < R) {
        if (d < 1e-6) { nx = jx < TABLE_W / 2 ? 1 : -1; ny = 0; } else { nx /= d; ny /= d; }
        p.x = jx + nx * R;
        p.y = cy + ny * R;
        bounceWall(p, nx, ny, out, k);
      }
    }
  }

  if (p.y < -R) return 0; // bottom player scored in the top goal
  if (p.y > TABLE_H + R) return 1;
  return null;
}

function bounceWall(p: Puck, nx: number, ny: number, out: PhysEvent[], k = 0) {
  const vn = p.vx * nx + p.vy * ny;
  if (vn >= 0) return;
  p.vx -= (1 + WALL_RESTITUTION) * vn * nx;
  p.vy -= (1 + WALL_RESTITUTION) * vn * ny;
  // Spin grips the rail: converts to tangential velocity and bleeds off.
  const tx = -ny, ty = nx;
  const grip = p.spin * PUCK_R * 0.12;
  p.vx += tx * grip;
  p.vy += ty * grip;
  p.spin *= 0.55;
  out.push({ type: 'wall', intensity: clamp(-vn / 2600, 0.03, 1), x: p.x, y: p.y, puck: k });
}

/** De-penetrate puck/mallet by moving the mallet (keeps puck free). */
function separate(world: World, all: MalletRef[] = allMallets(world)) {
  for (const p of allPucks(world)) {
    all.forEach(({ m, side }) => {
      const HIT_R = hitR(m);
      const dx = m.x - p.x, dy = m.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d >= HIT_R) return;
      const nx = d < 1e-6 ? 0 : dx / d;
      const ny = d < 1e-6 ? (side === 0 ? 1 : -1) : dy / d;
      const want = clampToZone(side, p.x + nx * HIT_R, p.y + ny * HIT_R);
      m.x = want.x; m.y = want.y;
      // If the zone stopped the mallet from moving out, nudge the puck instead.
      const d2 = Math.hypot(m.x - p.x, m.y - p.y);
      if (d2 < HIT_R && world.puckActive) {
        const k = HIT_R - d2 + 0.5;
        p.x -= nx * k; p.y -= ny * k;
        p.x = clamp(p.x, PUCK_R, TABLE_W - PUCK_R);
      }
    });
  }
}

function limitSpeed(p: Puck, max: number) {
  const s = Math.hypot(p.vx, p.vy);
  if (s > max) { p.vx *= max / s; p.vy *= max / s; }
}

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

export function puckSpeed(p: Puck) {
  return Math.hypot(p.vx, p.vy);
}
