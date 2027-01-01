// In-match power-ups. Shared by LocalMatch (device) and Room (online host /
// Node server / nearby host), so online play uses exactly the same rules.
//
// How it plays
// - An orb appears on the centre band every 7–11 s of live play (never during
//   a countdown or a goal celebration) and fades after 8 s.
// - The puck collects it. The power goes to whoever touched the puck last;
//   if nobody has touched it yet the puck just passes through.
// - Fairness: orbs spawn mirrored around the centre line with equal reach for
//   both players, kinds come from a shuffled bag (everyone sees each kind
//   equally often), a player holds at most one power at a time, and a frozen
//   player can't be frozen again for 3 s after thawing.
// - Every effect is timed and ends on a goal.
//
// Deterministic: a seeded RNG drives spawns, so the same seed and inputs give
// the same match (tests rely on this). Nothing here runs unless power-ups
// are switched on, so classic matches stay bit-identical.
import { TABLE_W, CENTER_Y, PUCK_R, MALLET_R } from './constants';
import type { PhysEvent, Puck, Side, World } from './types';

export const POWER_KINDS = ['big', 'split', 'freeze', 'magnet'] as const;
export type PowerKind = (typeof POWER_KINDS)[number];

/** Seconds each effect lasts. */
export const POWER_TIME: Record<PowerKind, number> = { big: 8, split: 10, freeze: 2.2, magnet: 6 };
export const ORB_R = 46;
export const BIG_SCALE = 1.45;
const ORB_TTL = 8;
const FREEZE_IMMUNITY = 3;
const MAGNET_RANGE = 460;
const MAGNET_PULL = 2600; // TU/s² at the mallet, fading to 0 at MAGNET_RANGE

export interface Orb { x: number; y: number; kind: PowerKind; ttl: number }
export interface Effect { kind: PowerKind; side: Side; left: number }

export interface PowerState {
  seed: number;
  /** Seconds of live play until the next orb. */
  nextSpawn: number;
  orb: Orb | null;
  effects: Effect[];
  /** Who touched each puck last (-1 = nobody yet). */
  lastHit: number[];
  bag: PowerKind[];
  immune: [number, number];
}

export type PowerEvent =
  | { t: 'pick'; side: Side; kind: PowerKind; x: number; y: number }
  | { t: 'end'; side: Side; kind: PowerKind }
  | { t: 'spawn'; kind: PowerKind; x: number; y: number };

function rand(ps: PowerState) {
  ps.seed = (ps.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(ps.seed ^ (ps.seed >>> 15), 1 | ps.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createPowers(seed = (Math.random() * 2 ** 31) | 0): PowerState {
  const ps: PowerState = { seed, nextSpawn: 0, orb: null, effects: [], lastHit: [-1], bag: [], immune: [0, 0] };
  ps.nextSpawn = 4 + rand(ps) * 3; // first orb a little sooner
  return ps;
}

function drawKind(ps: PowerState): PowerKind {
  if (!ps.bag.length) {
    const b = [...POWER_KINDS];
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand(ps) * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
    ps.bag = b;
  }
  return ps.bag.pop()!;
}

export const effectOf = (ps: PowerState | null | undefined, side: Side, kind: PowerKind) =>
  ps?.effects.find((e) => e.side === side && e.kind === kind) ?? null;

/** Before physics: apply freeze, magnet and mallet size for this step. */
export function powersBefore(world: World, ps: PowerState, dt: number) {
  for (const side of [0, 1] as Side[]) {
    const m = world.mallets[side];
    m.r = effectOf(ps, side, 'big') ? MALLET_R * BIG_SCALE : undefined;
    if (effectOf(ps, side, 'freeze')) { m.tx = m.x; m.ty = m.y; }
  }
  if (!world.puckActive) return;
  for (const e of ps.effects) {
    if (e.kind !== 'magnet') continue;
    const m = world.mallets[e.side];
    const p = world.puck;
    const ownHalf = e.side === 0 ? p.y > CENTER_Y : p.y < CENTER_Y;
    if (!ownHalf) continue;
    const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy);
    if (d < MAGNET_RANGE && d > MALLET_R + PUCK_R + 4) {
      const f = MAGNET_PULL * (1 - d / MAGNET_RANGE) * dt;
      p.vx += (dx / d) * f; p.vy += (dy / d) * f;
    }
  }
}

/** After physics: track touches, collect orbs, run timers. Returns what happened. */
export function powersAfter(world: World, ps: PowerState, dt: number, ev: PhysEvent[]): PowerEvent[] {
  const out: PowerEvent[] = [];
  for (const e of ev) if (e.type === 'mallet' && e.side !== undefined) ps.lastHit[e.puck ?? 0] = e.side;
  if (!world.puckActive) return out;

  ps.immune[0] = Math.max(0, ps.immune[0] - dt);
  ps.immune[1] = Math.max(0, ps.immune[1] - dt);
  for (const e of [...ps.effects]) {
    e.left -= dt;
    if (e.left <= 0) end(world, ps, e, out);
  }

  if (ps.orb) {
    const o = ps.orb;
    o.ttl -= dt;
    const pucks: Puck[] = [world.puck, ...(world.extraPucks ?? [])];
    for (let k = 0; k < pucks.length; k++) {
      const p = pucks[k];
      const owner = ps.lastHit[k] ?? -1;
      if (owner < 0 || Math.hypot(p.x - o.x, p.y - o.y) > ORB_R + PUCK_R) continue;
      if (ps.effects.some((x) => x.side === owner)) continue; // one power at a time
      ps.orb = null;
      grant(world, ps, owner as Side, o.kind, k, out, o);
      break;
    }
    if (ps.orb && ps.orb.ttl <= 0) ps.orb = null;
  } else {
    ps.nextSpawn -= dt;
    if (ps.nextSpawn <= 0) {
      ps.nextSpawn = 7 + rand(ps) * 4;
      const kind = drawKind(ps);
      // Mirror-fair band around the centre line, away from the side rails.
      const x = 200 + rand(ps) * (TABLE_W - 400);
      const y = CENTER_Y + (rand(ps) * 2 - 1) * 170;
      ps.orb = { x, y, kind, ttl: ORB_TTL };
      out.push({ t: 'spawn', kind, x, y });
    }
  }
  return out;
}

function grant(world: World, ps: PowerState, side: Side, kind: PowerKind, k: number, out: PowerEvent[], at: { x: number; y: number }) {
  const opp = (1 - side) as Side;
  if (kind === 'freeze' && (ps.immune[opp] > 0 || effectOf(ps, opp, 'freeze'))) kind = 'big';
  if (kind === 'split' && world.extraPucks?.length) kind = 'magnet';
  // Freeze lands on the opponent; every other power is the picker's own.
  ps.effects.push({ kind, side: kind === 'freeze' ? opp : side, left: POWER_TIME[kind] });
  if (kind === 'split') {
    const p = k === 0 ? world.puck : world.extraPucks![k - 1];
    const sp = Math.max(900, Math.hypot(p.vx, p.vy));
    const a = Math.atan2(p.vy, p.vx) + 0.5;
    const twin: Puck = {
      x: Math.min(TABLE_W - PUCK_R - 1, Math.max(PUCK_R + 1, p.x + Math.cos(a) * PUCK_R * 2.2)),
      y: p.y + Math.sin(a) * PUCK_R * 2.2,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, spin: 0,
    };
    world.extraPucks = [twin];
    ps.lastHit[1] = side;
  }
  out.push({ t: 'pick', side, kind, x: at.x, y: at.y });
}

function end(world: World, ps: PowerState, e: Effect, out: PowerEvent[]) {
  ps.effects.splice(ps.effects.indexOf(e), 1);
  if (e.kind === 'split') { world.extraPucks = undefined; ps.lastHit.length = 1; }
  // The frozen player's effect is the freeze itself: grant immunity on thaw.
  if (e.kind === 'freeze' && !ps.effects.some((x) => x.kind === 'freeze')) ps.immune[e.side] = FREEZE_IMMUNITY;
  world.mallets[e.side].r = effectOf(ps, e.side, 'big') ? MALLET_R * BIG_SCALE : undefined;
  out.push({ t: 'end', side: e.side, kind: e.kind });
}

/** A goal clears the table: every effect ends and any orb disappears. */
export function powersOnGoal(world: World, ps: PowerState) {
  for (const e of [...ps.effects]) end(world, ps, e, []);
  ps.orb = null;
  ps.lastHit = [-1];
  world.extraPucks = undefined;
  ps.nextSpawn = Math.max(ps.nextSpawn, 4);
}

export function powersReset(world: World, ps: PowerState) {
  powersOnGoal(world, ps);
  ps.immune = [0, 0];
  ps.nextSpawn = 4 + rand(ps) * 3;
  world.mallets.forEach((m) => { m.r = undefined; });
}

// ------------------------------------------------------------------ network
/**
 * Compact snapshot for online play (server sides):
 * [orbX, orbY, orbKind (-1 none), orbTtl,
 *  big0, big1, freeze0, freeze1, magnet0, magnet1, split0, split1]  (seconds left, 0 = off)
 */
export type PowerSnap = number[];
export function powerSnap(ps: PowerState): PowerSnap {
  const o = ps.orb;
  const left = (side: Side, k: PowerKind) => +(effectOf(ps, side, k)?.left ?? 0).toFixed(1);
  return [
    o ? Math.round(o.x) : 0, o ? Math.round(o.y) : 0, o ? POWER_KINDS.indexOf(o.kind) : -1, o ? +o.ttl.toFixed(1) : 0,
    left(0, 'big'), left(1, 'big'), left(0, 'freeze'), left(1, 'freeze'),
    left(0, 'magnet'), left(1, 'magnet'), left(0, 'split'), left(1, 'split'),
  ];
}

/** What the renderer and HUD need, in table coordinates (server sides). */
export interface PowerView {
  orb: Orb | null;
  /** seconds left per side */
  big: [number, number]; freeze: [number, number]; magnet: [number, number]; split: [number, number];
}
export function powerView(ps: PowerState): PowerView {
  const l = (side: Side, k: PowerKind) => effectOf(ps, side, k)?.left ?? 0;
  return {
    orb: ps.orb ? { ...ps.orb } : null,
    big: [l(0, 'big'), l(1, 'big')], freeze: [l(0, 'freeze'), l(1, 'freeze')],
    magnet: [l(0, 'magnet'), l(1, 'magnet')], split: [l(0, 'split'), l(1, 'split')],
  };
}
export function viewFromSnap(s: PowerSnap): PowerView {
  return {
    orb: s[2] >= 0 ? { x: s[0], y: s[1], kind: POWER_KINDS[s[2]], ttl: s[3] } : null,
    big: [s[4], s[5]], freeze: [s[6], s[7]], magnet: [s[8], s[9]], split: [s[10] ?? 0, s[11] ?? 0],
  };
}
