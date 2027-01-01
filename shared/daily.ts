// Daily Shot: one trick-shot puzzle per day, the same for everyone.
//
// Determinism: a shot is a list of mallet targets sampled at 30 Hz (one every
// CTRL_STEPS physics steps), rounded to whole table units. Replaying the same
// list through the same physics reproduces the shot exactly, so a result can
// be shared as a short link and re-checked by anyone.
//
// Puzzles are generated offline by scripts/gen-daily.ts (which runs the solver
// below to guarantee each one is solvable and tuned to the weekday's
// difficulty) and shipped as public/daily/puzzles.json.
import { createWorld, step, resetPuck, puckSpeed, obstacleX } from './physics';
import { PHYS_DT, TABLE_W, TABLE_H, PUCK_R, MALLET_R, GOAL_W } from './constants';
import type { Mods, Obstacle, PhysEvent, World } from './types';

export type ShotKind = 'score' | 'banks' | 'gate' | 'speed' | 'portal';

export interface Puzzle {
  d: number; // day number (1 = 2026-12-15)
  kind: ShotKind;
  need: number; // banks / km/h / gate count
  puck: [number, number];
  mods: Mods;
  rate: number; // share of solver shots that succeed (difficulty)
  sol: string; // one known solution (encoded frames)
}

export interface ShotResult {
  ok: boolean;
  reason: string;
  banks: number;
  kmh: number;
  steps: number;
}

export const MALLET_START: [number, number] = [TABLE_W / 2, TABLE_H - 170];
export const CTRL_STEPS = 4; // physics steps per control frame (30 Hz)
export const SHOT_FRAMES = 120; // 4 s shot clock
export const MAX_STEPS = 1080; // 9 s hard cap
export const EPOCH = Date.UTC(2026, 11, 15);

export const kmhOf = (speed: number) => Math.round(speed * 0.024);

/** Today's puzzle number (rolls over at local midnight). */
export function dayNumber(d = new Date()) {
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH) / 864e5) + 1;
}

export function objectiveText(p: Pick<Puzzle, 'kind' | 'need' | 'mods'>) {
  switch (p.kind) {
    case 'banks': return p.need === 1 ? 'Score off a wall' : `Score off ${p.need} walls`;
    case 'gate': return p.need === 1 ? 'Thread the gate, then score' : `Thread all ${p.need} gates, then score`;
    case 'speed': return `Score at ${p.need}+ km/h`;
    case 'portal': return 'Warp through the portal and score';
    default: return 'Score past the blockers';
  }
}

// ---------------------------------------------------------------- simulation
export class ShotSim {
  world: World;
  steps = 0;
  frames: [number, number][] = [];
  private target: [number, number] = MALLET_START;
  hit = false;
  banks = 0; // walls since the last touch
  portal = false;
  gates = 0; // bitmask of gates passed
  private still = 0;
  result: ShotResult | null = null;
  events: PhysEvent[] = [];

  constructor(public puzzle: Puzzle, private replay?: [number, number][]) {
    this.world = createWorld();
    const w = this.world;
    w.mods = JSON.parse(JSON.stringify(puzzle.mods)) as Mods;
    w.mods.solo = true;
    w.time = 0;
    w.mods.obstacles?.forEach((o) => { if (o.amp) o.x = obstacleX(o, 0); });
    resetPuck(w);
    w.puck.x = puzzle.puck[0];
    w.puck.y = puzzle.puck[1];
    const m = w.mallets[0];
    m.x = m.tx = MALLET_START[0];
    m.y = m.ty = MALLET_START[1];
    w.mallets[1].x = w.mallets[1].tx = -5000;
    w.puckActive = true;
  }

  get frame() { return Math.floor(this.steps / CTRL_STEPS); }
  get clockLeft() { return Math.max(0, SHOT_FRAMES - this.frame) / 30; }
  get gateCount() { return this.puzzle.mods.obstacles?.filter((o) => o.kind === 'gate').length ?? 0; }

  /** One physics step. `input` is the live finger target (ignored in replays). */
  tick(input?: [number, number]): PhysEvent[] {
    if (this.result) return [];
    if (this.steps % CTRL_STEPS === 0) {
      const f = this.frame;
      if (f < SHOT_FRAMES) {
        if (this.replay) {
          if (f < this.replay.length) this.target = this.replay[f];
        } else if (input) {
          this.target = [Math.round(input[0]), Math.round(input[1])];
        }
        this.frames.push(this.target);
      }
      const m = this.world.mallets[0];
      m.tx = this.target[0]; m.ty = this.target[1];
    }
    const ev: PhysEvent[] = [];
    step(this.world, PHYS_DT, ev);
    this.steps++;
    const p = this.world.puck;
    for (const e of ev) {
      if (e.type === 'mallet') { this.hit = true; this.banks = 0; this.portal = false; }
      else if (e.type === 'wall') { if (this.hit) this.banks++; }
      else if (e.type === 'portal') { if (this.hit) this.portal = true; }
      else if (e.type === 'gate') { if (this.hit) this.gates |= 1 << (e.gate ?? 0); }
      else if (e.type === 'goal') {
        const speed = puckSpeed(p);
        if (e.side === 1) this.finish(false, 'Own goal!', speed);
        else this.judge(speed);
      }
    }
    if (!this.result) {
      if (this.hit && puckSpeed(p) < 25) this.still++; else this.still = 0;
      if (this.still > 60) this.finish(false, 'The puck stopped', 0);
      else if (!this.hit && this.frame >= SHOT_FRAMES) this.finish(false, 'Out of time', 0);
      else if (this.steps >= MAX_STEPS) this.finish(false, 'Out of time', puckSpeed(p));
    }
    this.events = ev;
    return ev;
  }

  private judge(speed: number) {
    const pz = this.puzzle;
    const k = kmhOf(speed);
    const allGates = (1 << this.gateCount) - 1;
    switch (pz.kind) {
      case 'banks':
        return this.banks >= pz.need ? this.finish(true, 'Bank shot!', speed)
          : this.finish(false, this.banks > 1 ? `Only ${this.banks} walls` : this.banks ? 'Only 1 wall' : 'No bank', speed);
      case 'gate':
        return (this.gates & allGates) === allGates ? this.finish(true, 'Threaded!', speed) : this.finish(false, 'Missed a gate', speed);
      case 'speed':
        return k >= pz.need ? this.finish(true, `${k} km/h!`, speed) : this.finish(false, `Too slow: ${k} km/h`, speed);
      case 'portal':
        return this.portal ? this.finish(true, 'Warp shot!', speed) : this.finish(false, 'Use the portal', speed);
      default:
        return this.finish(true, 'Goal!', speed);
    }
  }

  private finish(ok: boolean, reason: string, speed: number) {
    this.result = { ok, reason, banks: this.banks, kmh: kmhOf(speed), steps: this.steps };
  }

  /** Run to the end (replays / verification). */
  runToEnd() {
    while (!this.result) this.tick();
    return this.result;
  }
}

export function verify(puzzle: Puzzle, frames: [number, number][]) {
  return new ShotSim(puzzle, frames).runToEnd();
}

// ---------------------------------------------------------------- scoring
export function shotScore(tryNo: number, r: ShotResult) {
  if (!r.ok) return 0;
  return (4 - tryNo) * 1000 + r.banks * 100 + r.kmh * 5;
}

// ---------------------------------------------------------------- encoding
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeFrames(frames: [number, number][]): string {
  // Drop trailing frames that repeat the last change (replay holds the last).
  let n = frames.length;
  while (n > 1 && frames[n - 1][0] === frames[n - 2][0] && frames[n - 1][1] === frames[n - 2][1]) n--;
  const bytes: number[] = [];
  const put = (v: number) => {
    let z = v >= 0 ? v * 2 : -v * 2 - 1; // zigzag
    do { let b = z & 0x7f; z = Math.floor(z / 128); if (z) b |= 0x80; bytes.push(b); } while (z);
  };
  let px = MALLET_START[0], py = MALLET_START[1];
  for (let i = 0; i < n; i++) {
    put(frames[i][0] - px); put(frames[i][1] - py);
    px = frames[i][0]; py = frames[i][1];
  }
  // 6-bit packing
  let out = '', acc = 0, bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 6) { bits -= 6; out += B64[(acc >> bits) & 63]; }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += B64[(acc << (6 - bits)) & 63];
  return out;
}

export function decodeFrames(s: string): [number, number][] | null {
  try {
    const bytes: number[] = [];
    let acc = 0, bits = 0;
    for (const ch of s) {
      const v = B64.indexOf(ch);
      if (v < 0) return null;
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
    }
    const nums: number[] = [];
    let z = 0, mul = 1;
    for (const b of bytes) {
      z += (b & 0x7f) * mul;
      if (b & 0x80) { mul *= 128; continue; }
      nums.push(z % 2 ? -(z + 1) / 2 : z / 2);
      z = 0; mul = 1;
    }
    const frames: [number, number][] = [];
    let px = MALLET_START[0], py = MALLET_START[1];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      px += nums[i]; py += nums[i + 1];
      if (Math.abs(px) > 5000 || Math.abs(py) > 5000) return null;
      frames.push([px, py]);
    }
    return frames.length && frames.length <= SHOT_FRAMES ? frames : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- generator
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS: ShotKind[] = ['score', 'banks', 'gate', 'speed', 'portal'];

/** A random puzzle layout (not yet checked for solvability). */
export function candidate(day: number, attempt: number): Omit<Puzzle, 'rate' | 'sol'> {
  const r = mulberry32(day * 7919 + attempt * 104729 + 17);
  const R = (a: number, b: number) => a + (b - a) * r();
  const kind = KINDS[(day * 3 + Math.floor(day / 5)) % KINDS.length];
  const puck: [number, number] = [Math.round(R(230, 770)), Math.round(R(1030, 1230))];
  const obstacles: Obstacle[] = [];
  const mods: Mods = { obstacles };
  const free = (x: number, y: number, rad: number) =>
    obstacles.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + rad + 2 * PUCK_R + 10)
    && Math.hypot(puck[0] - x, puck[1] - y) > rad + MALLET_R * 2.5;
  const addBlock = (x: number, y: number, rad: number, extra: Partial<Obstacle> = {}) => {
    if (free(x, y, rad)) obstacles.push({ x: Math.round(x), y: Math.round(y), r: Math.round(rad), ...extra });
  };
  if (r() < 0.35) mods.goalW = [GOAL_W, Math.round(R(240, 300))];
  let need = 0;
  switch (kind) {
    case 'score': {
      const n = 2 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) addBlock(R(150, 850), R(260, 680), R(55, 85));
      if (r() < 0.6) obstacles.push({ x: 500, y: 140, r: 52, cx: 500, amp: Math.round(R(110, 170)), freq: +R(1.4, 2.2).toFixed(2), phase: +R(0, 6.28).toFixed(2) });
      break;
    }
    case 'banks': {
      need = r() < 0.7 ? 1 : 2;
      // A big blocker on the straight line to goal forces the bank.
      const t = R(0.35, 0.6);
      addBlock(puck[0] + (500 - puck[0]) * t, puck[1] * (1 - t) + 40 * t, R(95, 125));
      if (r() < 0.5) addBlock(R(200, 800), R(250, 450), R(50, 70));
      break;
    }
    case 'gate': {
      need = r() < 0.7 ? 1 : 2;
      for (let i = 0; i < need; i++) {
        const gx = R(150, 850), gy = R(360, 760), gr = R(72, 95);
        if (free(gx, gy, gr)) obstacles.push({ x: Math.round(gx), y: Math.round(gy), r: Math.round(gr), kind: 'gate' });
      }
      need = obstacles.filter((o) => o.kind === 'gate').length || 1;
      if (!obstacles.length) obstacles.push({ x: 500, y: 560, r: 85, kind: 'gate' });
      if (r() < 0.5) addBlock(R(200, 800), R(250, 420), R(50, 70));
      break;
    }
    case 'speed': {
      need = Math.round(R(52, 66));
      if (r() < 0.7) addBlock(R(200, 800), R(300, 650), R(55, 80));
      if (r() < 0.5) obstacles.push({ x: 500, y: 150, r: 50, cx: 500, amp: Math.round(R(120, 180)), freq: +R(2, 2.8).toFixed(2), phase: +R(0, 6.28).toFixed(2) });
      break;
    }
    case 'portal': {
      const left = r() < 0.5;
      mods.portals = [
        { x: left ? 170 : 830, y: Math.round(R(860, 980)), r: 70 },
        { x: Math.round(R(320, 680)), y: Math.round(R(250, 380)), r: 70 },
      ];
      // A wall of blockers across the middle makes the warp the way through.
      for (const x of [230, 500, 770]) addBlock(x + R(-30, 30), R(560, 640), R(95, 115));
      break;
    }
  }
  return { d: day, kind, need, puck, mods };
}

/** Synthetic shot used by the solver: wind up behind the puck, then strike. */
export function solverFrames(puck: [number, number], angleDeg: number, power: number, offset: number): [number, number][] {
  const a = (angleDeg * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const px = -dy, py = dx; // perpendicular
  const back = PUCK_R + MALLET_R + 150;
  const wx = puck[0] - dx * back + px * offset, wy = puck[1] - dy * back + py * offset;
  const frames: [number, number][] = [];
  for (let i = 0; i < 14; i++) frames.push([Math.round(wx), Math.round(wy)]);
  const v = 1500 + power * 4800; // TU/s strike speed
  for (let i = 1; i <= 30; i++) {
    const d = Math.min(back + 260, (v / 30) * i);
    frames.push([Math.round(wx + dx * d), Math.round(wy + dy * d)]);
  }
  return frames;
}

export function solve(p: Omit<Puzzle, 'rate' | 'sol'>) {
  const pz = { ...p, rate: 0, sol: '' } as Puzzle;
  let ok = 0, total = 0, sol = '';
  for (let ang = -72; ang <= 72; ang += 3) {
    for (const power of [0.35, 0.7, 1]) {
      for (const off of [0, 22, -22]) {
        total++;
        const frames = solverFrames(p.puck, ang, power, off);
        const res = verify(pz, frames);
        if (res.ok) { ok++; if (!sol || (ok % 3 === 0)) sol = encodeFrames(frames); }
      }
    }
  }
  return { rate: ok / total, sol };
}

/** Target success-rate window by weekday (Mon easy → Sun hard). */
export function difficultyWindow(day: number): [number, number] {
  const dow = (new Date(EPOCH + (day - 1) * 864e5).getUTCDay() + 6) % 7; // 0 = Monday
  const w: [number, number][] = [[0.08, 0.32], [0.06, 0.26], [0.05, 0.2], [0.04, 0.16], [0.03, 0.13], [0.02, 0.1], [0.012, 0.075]];
  return w[dow];
}

export function generate(day: number): Puzzle {
  const [lo, hi] = difficultyWindow(day);
  let best: Puzzle | null = null;
  let bestDist = Infinity;
  for (let attempt = 0; attempt < 60; attempt++) {
    const c = candidate(day, attempt);
    const { rate, sol } = solve(c);
    if (rate <= 0) continue;
    const pz: Puzzle = { ...c, rate: +rate.toFixed(4), sol };
    if (rate >= lo && rate <= hi) return pz;
    const dist = rate < lo ? lo - rate : rate - hi;
    if (dist < bestDist) { bestDist = dist; best = pz; }
  }
  if (!best) throw new Error(`No solvable puzzle for day ${day}`);
  return best;
}
