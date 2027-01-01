// Match controllers. Both expose the same surface to the game screen:
// - LocalMatch: fixed-timestep simulation on device (single, local 2P,
//   practice, tournament) with render interpolation and match rules.
// - OnlineMatch: renders the authoritative server state (snapshot
//   interpolation) with the local mallet drawn at the finger for zero latency.
import { createWorld, step, resetPuck, resetMallets, clampToZone, puckSpeed } from '../../shared/physics';
import { PHYS_DT, TABLE_W, TABLE_H, PUCK_R, MALLET_R } from '../../shared/constants';
import type { PhysEvent, Side, World, Mallet } from '../../shared/types';
import type { MatchState, ServerMsg, NetEvent } from '../../shared/protocol';
import { AiController, DIFFICULTIES, type AiLevel } from './ai';
import { applyMutators, onScoreMutators, threatPuck, mutator } from './mutators';
import type { RenderState } from './renderer';
import {
  createPowers, powersBefore, powersAfter, powersOnGoal, powersReset, powerView, viewFromSnap,
  POWER_KINDS, BIG_SCALE, type PowerState, type PowerKind, type PowerView,
} from '../../shared/powerups';
import { net } from '../net/client';

export type Phase = MatchState;

export interface MatchHooks {
  onEvent(e: PhysEvent): void;
  onGoal(scorer: Side, score: [number, number]): void;
  onCountdown(n: number): void;
  onPhase(p: Phase): void;
  onOver(winner: Side | -1, score: [number, number], duration: number, extra?: Record<string, unknown>): void;
  onOvertime?(): void;
  onTick?(secondsLeft: number): void;
  /** A power-up was collected (side in view terms: 0 = bottom / me). */
  onPower?(side: Side, kind: PowerKind, x: number, y: number): void;
}

export interface Controller {
  readonly score: [number, number];
  phase: Phase;
  /** seconds left on the clock, or null when untimed */
  clock(): number | null;
  overtime: boolean;
  update(dt: number): void;
  renderState(): RenderState;
  setTarget(side: Side, x: number, y: number): void;
  pause(): void;
  resume(): void;
  restart(): void;
  destroy(): void;
  /** practice helpers */
  resetPuck?(): void;
}

export interface LocalOptions {
  ai: number | null; // difficulty index, null = human (local 2P)
  winScore: number; // 0 = unlimited (practice)
  timer: number; // seconds, 0 = off
  suddenDeath: boolean;
  practice?: { opponent: 'stationary' | 'moving'; speed: number };
  /** Custom AI (rivals, shadow). Overrides the difficulty preset. */
  aiLevel?: AiLevel;
  /** Arena mutator ids. */
  mutators?: string[];
  /** Points awarded for a goal (beat mode multipliers). Default 1. */
  goalValue?: (scorer: Side) => number;
  /** Extra mallets for party play, by side. */
  team?: Side[];
  /** In-match power-ups (shared/powerups.ts). */
  powerups?: boolean;
  /** Seed for power-up spawns (tests). */
  seed?: number;
}

export class LocalMatch implements Controller {
  world: World = createWorld();
  score: [number, number] = [0, 0];
  phase: Phase = 'countdown';
  overtime = false;
  private acc = 0;
  private prev = { px: 0, py: 0, m: [[0, 0], [0, 0]] };
  private phaseT = 0;
  private count = 3;
  private timeLeft: number;
  private elapsed = 0;
  private lastTick = -1;
  private ai: AiController | null;
  private beforePause: Phase = 'playing';
  readonly pw: PowerState | null;

  constructor(private opt: LocalOptions, private hooks: MatchHooks) {
    this.timeLeft = opt.timer;
    this.pw = opt.powerups && !opt.mutators?.length ? createPowers(opt.seed) : null;
    this.ai = opt.ai !== null ? new AiController(opt.aiLevel ?? DIFFICULTIES[opt.ai]) : null;
    if (opt.practice) this.applyPractice(opt.practice);
    if (opt.team?.length) this.world.more = opt.team.map((side) => ({ side, m: makeM(side) }));
    this.applyMods();
    this.beginCountdown(true);
  }

  applyPractice(p: { opponent: 'stationary' | 'moving'; speed: number }) {
    this.opt.practice = p;
    this.world.speedScale = p.speed;
    if (this.ai) this.ai.stationary = p.opponent === 'stationary';
  }

  clock() { return this.opt.timer ? this.timeLeft : null; }

  private applyMods() {
    const w = this.world;
    w.mods = undefined;
    w.extraPucks = undefined;
    w.time = 0;
    if (this.opt.mutators?.length) applyMutators(w, this.opt.mutators);
  }

  get fog() { return !!this.opt.mutators?.some((id) => mutator(id)?.fog); }

  /** Steer any mallet by index (0,1 main; 2.. party extras). */
  setWho(who: number, x: number, y: number) {
    const m: Mallet | undefined = who < 2 ? this.world.mallets[who] : this.world.more?.[who - 2]?.m;
    if (!m) return;
    m.tx = x; m.ty = y;
  }

  private beginCountdown(fresh: boolean) {
    if (fresh) {
      resetMallets(this.world);
      this.world.more?.forEach((t, i) => Object.assign(t.m, makeM(t.side, i)));
      if (this.world.more?.length) {
        // Spread the two main mallets to make room for teammates.
        for (const side of [0, 1] as Side[]) {
          if (!this.world.more.some((t) => t.side === side)) continue;
          const m = this.world.mallets[side];
          m.x = m.tx = TABLE_W / 2 - 170;
        }
      }
      this.ai?.reset();
      if (this.pw) powersReset(this.world, this.pw);
    }
    resetPuck(this.world);
    this.world.puckActive = false;
    this.phase = 'countdown';
    this.count = 3;
    this.phaseT = 0.85;
    this.hooks.onPhase('countdown');
    this.hooks.onCountdown(3);
    this.snapPrev();
  }

  setTarget(side: Side, x: number, y: number) {
    if (this.ai && side === 1) return;
    const m = this.world.mallets[side];
    m.tx = x; m.ty = y;
  }

  update(dt: number) {
    if (this.phase === 'paused' || this.phase === 'over') return;
    if (this.phase === 'countdown') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        this.count--;
        this.hooks.onCountdown(this.count);
        if (this.count > 0) this.phaseT = 0.85;
        else {
          this.phase = 'playing';
          this.world.puckActive = true;
          this.hooks.onPhase('playing');
        }
      }
    } else if (this.phase === 'goal') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.beginCountdown(false);
    } else if (this.phase === 'playing') {
      this.elapsed += dt;
      if (this.opt.timer && !this.overtime) {
        this.timeLeft -= dt;
        const s = Math.ceil(this.timeLeft);
        if (s <= 10 && s !== this.lastTick && s > 0) { this.lastTick = s; this.hooks.onTick?.(s); }
        if (this.timeLeft <= 0) { this.timeLeft = 0; this.timeUp(); return; }
      }
    }

    this.acc += Math.min(dt, 0.1);
    const ev: PhysEvent[] = [];
    while (this.acc >= PHYS_DT) {
      this.snapPrev();
      this.ai?.update(this.world.extraPucks ? { ...this.world, puck: threatPuck(this.world, 1) } : this.world, PHYS_DT);
      if (this.pw) {
        powersBefore(this.world, this.pw, PHYS_DT);
        const stepEv: PhysEvent[] = [];
        step(this.world, PHYS_DT, stepEv);
        for (const pe of powersAfter(this.world, this.pw, PHYS_DT, stepEv)) {
          if (pe.t === 'pick') this.hooks.onPower?.(pe.side, pe.kind, pe.x, pe.y);
        }
        ev.push(...stepEv);
      } else step(this.world, PHYS_DT, ev);
      this.acc -= PHYS_DT;
      if (ev.some((e) => e.type === 'goal')) { this.acc = 0; break; }
    }
    for (const e of ev) {
      this.hooks.onEvent(e);
      if (e.type === 'goal' && this.phase === 'playing') this.goal(e.side as Side);
    }
    if (this.phase === 'playing') this.unstick(dt);
  }

  private stillT: number[] = [];
  /** If a puck dies somewhere unreachable for a while, re-serve it. */
  private unstick(dt: number) {
    const pucks = [this.world.puck, ...(this.world.extraPucks ?? [])];
    pucks.forEach((p, i) => {
      if (puckSpeed(p) < 6) this.stillT[i] = (this.stillT[i] ?? 0) + dt; else this.stillT[i] = 0;
      const nearMallet = this.world.mallets.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < (PUCK_R + MALLET_R) * 2.2);
      if (this.stillT[i] > 6 && !nearMallet && (this.ai || i > 0)) {
        // AI side handles its own half; this only triggers in odd corners.
        this.stillT[i] = 0;
        if (i === 0 && pucks.length === 1) resetPuck(this.world, p.y < TABLE_H / 2 ? 1 : 0);
        else { p.x = TABLE_W / 2 + (i === 0 ? 0 : i % 2 ? 240 : -240); p.y = TABLE_H / 2 + (p.y < TABLE_H / 2 ? -150 : 150); p.vx = p.vy = p.spin = 0; }
      }
    });
  }

  private goal(scorer: Side) {
    if (this.pw) powersOnGoal(this.world, this.pw);
    this.score[scorer] += this.opt.goalValue?.(scorer) ?? 1;
    if (this.opt.mutators?.length) onScoreMutators(this.world, this.opt.mutators, this.score);
    this.hooks.onGoal(scorer, [...this.score] as [number, number]);
    const ws = this.opt.winScore;
    if ((ws && this.score[scorer] >= ws) || this.overtime) {
      this.finish(scorer);
      return;
    }
    this.phase = 'goal';
    this.phaseT = 1.5;
    this.hooks.onPhase('goal');
  }

  private timeUp() {
    const [a, b] = this.score;
    if (a !== b) this.finish(a > b ? 0 : 1);
    else if (this.opt.suddenDeath) {
      this.overtime = true;
      this.hooks.onOvertime?.();
    } else this.finish(-1);
  }

  private finish(w: Side | -1) {
    this.phase = 'over';
    this.world.puckActive = false;
    this.hooks.onPhase('over');
    this.hooks.onOver(w, [...this.score] as [number, number], Math.round(this.elapsed));
  }

  private prevExtra: number[] = [];
  private snapPrev() {
    const { puck, mallets } = this.world;
    this.prev.px = puck.x; this.prev.py = puck.y;
    const ex = this.world.extraPucks;
    if (ex) ex.forEach((p, i) => { this.prevExtra[i * 2] = p.x; this.prevExtra[i * 2 + 1] = p.y; });
    this.prev.m[0][0] = mallets[0].x; this.prev.m[0][1] = mallets[0].y;
    this.prev.m[1][0] = mallets[1].x; this.prev.m[1][1] = mallets[1].y;
  }

  renderState(): RenderState {
    const a = this.acc / PHYS_DT;
    const { puck, mallets } = this.world;
    const L = (p: number, c: number) => p + (c - p) * a;
    return {
      puck: { x: L(this.prev.px, puck.x), y: L(this.prev.py, puck.y) },
      puckVisible: this.phase !== 'goal' && this.phase !== 'over' || this.world.puckActive,
      mallets: [
        { x: L(this.prev.m[0][0], mallets[0].x), y: L(this.prev.m[0][1], mallets[0].y) },
        { x: L(this.prev.m[1][0], mallets[1].x), y: L(this.prev.m[1][1], mallets[1].y) },
      ],
      speed: this.world.puckActive ? puckSpeed(puck) : 0,
      spin: puck.spin,
      extra: this.world.extraPucks?.map((p, i) => ({ x: L(this.prevExtra[i * 2] ?? p.x, p.x), y: L(this.prevExtra[i * 2 + 1] ?? p.y, p.y), s: this.world.puckActive ? puckSpeed(p) : 0 })),
      more: this.world.more?.map((t) => ({ x: t.m.x, y: t.m.y, side: t.side })),
      mods: this.world.mods,
      time: this.world.time,
      fog: this.fog,
      power: this.pw ? powerView(this.pw) : undefined,
    };
  }

  pause() {
    if (this.phase === 'paused' || this.phase === 'over') return;
    this.beforePause = this.phase;
    this.phase = 'paused';
    this.hooks.onPhase('paused');
  }

  resume() {
    if (this.phase !== 'paused') return;
    // Always resume through a short countdown so nobody is caught off guard.
    this.phase = this.beforePause;
    if (this.beforePause === 'playing') {
      this.phase = 'countdown';
      this.world.puckActive = false;
      this.count = 3; this.phaseT = 0.6;
      this.hooks.onPhase('countdown');
      this.hooks.onCountdown(3);
    } else this.hooks.onPhase(this.phase);
  }

  restart() {
    this.applyMods();
    this.score = [0, 0];
    this.overtime = false;
    this.timeLeft = this.opt.timer;
    this.elapsed = 0;
    this.lastTick = -1;
    this.beginCountdown(true);
  }

  resetPuck() {
    resetPuck(this.world, 0);
    this.world.puckActive = this.phase === 'playing';
  }

  destroy() {}
}

function makeM(side: Side, _i = 0): Mallet {
  const x = TABLE_W / 2 + 170;
  const y = side === 0 ? TABLE_H - 170 : 170;
  return { x, y, vx: 0, vy: 0, tx: x, ty: y };
}

// ------------------------------------------------------------------ online

interface Snap {
  t: number;
  px: number; py: number; vx: number; vy: number;
  m: [number, number, number, number];
  pw?: number[]; xp?: number[];
}


export class OnlineMatch implements Controller {
  score: [number, number] = [0, 0];
  phase: Phase = 'countdown';
  overtime = false;
  private buf: Snap[] = [];
  private me: { x: number; y: number };
  private lastSent = 0;
  private dirty = false;
  private off: () => void;
  private startAt = performance.now();

  /** `you` is this client's side on the server. View is flipped for side 1. */
  constructor(private you: Side, private hooks: MatchHooks) {
    this.me = { x: TABLE_W / 2, y: TABLE_H - 170 };
    this.off = net.on((m) => this.onMsg(m));
  }

  clock() { return null; }

  private flipX(x: number) { return this.you === 1 ? TABLE_W - x : x; }
  private flipY(y: number) { return this.you === 1 ? TABLE_H - y : y; }
  /** server side -> view side (0 = me at bottom) */
  private view(s: number): Side { return (s === this.you ? 0 : 1) as Side; }

  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'snap': {
        this.buf.push({ t: performance.now(), px: m.p[0], py: m.p[1], vx: m.p[2], vy: m.p[3], m: m.m, pw: m.pw, xp: m.xp });
        if (this.buf.length > 30) this.buf.shift();
        this.score = this.you === 0 ? [m.s[0], m.s[1]] : [m.s[1], m.s[0]];
        if (m.st !== this.phase && m.st !== 'paused') this.setPhase(m.st);
        m.ev?.forEach((e) => this.event(e));
        break;
      }
      case 'countdown':
        if (this.phase !== 'countdown' && this.phase !== 'paused') this.setPhase('countdown');
        this.hooks.onCountdown(m.n);
        if (m.n === 3 && this.phase === 'countdown' && this.score[0] + this.score[1] === 0) this.startAt = performance.now();
        if (m.n === 0) this.setPhase('playing');
        break;
      case 'goal': {
        const sc: [number, number] = this.you === 0 ? [m.score[0], m.score[1]] : [m.score[1], m.score[0]];
        this.score = sc;
        this.hooks.onGoal(this.view(m.side), sc);
        this.setPhase('goal');
        break;
      }
      case 'paused': this.setPhase('paused'); break;
      case 'resumed': this.setPhase('countdown'); break;
      case 'over': {
        const sc: [number, number] = this.you === 0 ? m.score : [m.score[1], m.score[0]];
        this.score = sc;
        this.setPhase('over');
        this.hooks.onOver(m.winner === -1 ? -1 : this.view(m.winner), sc, m.duration, {
          reason: m.reason, rating: m.ratings[this.you], oppRating: m.ratings[1 - this.you],
        });
        break;
      }
      case 'room':
        if (m.state === 'countdown' && this.phase === 'over') { this.score = [0, 0]; }
        break;
    }
  }

  private setPhase(p: Phase) {
    if (this.phase === p) return;
    if (this.phase === 'over' && p === 'countdown') { this.score = [0, 0]; this.startAt = performance.now(); }
    this.phase = p;
    this.hooks.onPhase(p);
  }

  private event(e: NetEvent) {
    if (e[0] === 3) {
      const kind = POWER_KINDS[e[2]];
      if (kind) this.hooks.onPower?.(this.view(e[1]), kind, this.flipX(e[3]), this.flipY(e[4]));
      return;
    }
    const type = (['wall', 'mallet', 'goal'] as const)[e[0]];
    if (type === 'goal') return; // handled by 'goal' message
    this.hooks.onEvent({
      type, side: e[1] >= 0 ? this.view(e[1]) : undefined, intensity: e[2],
      x: this.flipX(e[3]), y: this.flipY(e[4]),
    });
  }

  /** My power-up state from the latest snapshot (view sides). */
  private pv: PowerView | null = null;

  setTarget(side: Side, x: number, y: number) {
    if (side !== 0) return;
    if (this.pv && this.pv.freeze[0] > 0) return; // frozen: the host holds my mallet still
    const c = clampToZone(0, x, y);
    this.me = c;
    this.dirty = true;
  }

  update() {
    const now = performance.now();
    if (this.dirty && now - this.lastSent > 15) {
      net.send({ t: 'input', x: Math.round(this.me.x * 10) / 10, y: Math.round(this.me.y * 10) / 10 });
      this.lastSent = now;
      this.dirty = false;
    }
  }

  renderState(): RenderState {
    const now = performance.now() - net.interpDelay;
    const b = this.buf;
    let s: Snap | null = null;
    let px = TABLE_W / 2, py = TABLE_H / 2, opp = { x: TABLE_W / 2, y: 170 }, speed = 0;
    if (b.length) {
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > now) i--;
      const a = b[Math.max(0, i - 1)], c = b[i];
      const k = c.t === a.t ? 1 : Math.max(0, Math.min(1.2, (now - a.t) / (c.t - a.t)));
      s = c;
      const L = (u: number, v: number) => u + (v - u) * k;
      px = L(a.px, c.px); py = L(a.py, c.py);
      const oi = this.you === 0 ? 2 : 0;
      opp = { x: L(a.m[oi], c.m[oi]), y: L(a.m[oi + 1], c.m[oi + 1]) };
      speed = Math.hypot(c.vx, c.vy);
    }
    let pv = { x: this.flipX(px), y: this.flipY(py) };
    const o = { x: this.flipX(opp.x), y: this.flipY(opp.y) };
    // Power-ups: convert server sides/coordinates to this player's view.
    let power: PowerView | undefined;
    if (s?.pw) {
      const v = viewFromSnap(s.pw);
      const sw = <T extends [number, number]>(a: T): T => (this.you === 0 ? a : [a[1], a[0]] as T);
      power = {
        orb: v.orb ? { ...v.orb, x: this.flipX(v.orb.x), y: this.flipY(v.orb.y) } : null,
        big: sw(v.big), freeze: sw(v.freeze), magnet: sw(v.magnet), split: sw(v.split),
      };
    }
    this.pv = power ?? null;
    const extra = s?.xp ? Array.from({ length: s.xp.length / 2 }, (_, i) => ({ x: this.flipX(s!.xp![i * 2]), y: this.flipY(s!.xp![i * 2 + 1]), s: speed })) : undefined;
    // Visual de-penetration against my locally-drawn mallet.
    const myR = power && power.big[0] > 0 ? MALLET_R * BIG_SCALE : MALLET_R;
    const dx = pv.x - this.me.x, dy = pv.y - this.me.y, d = Math.hypot(dx, dy), R = PUCK_R + myR;
    if (d < R && d > 0.01) pv = { x: this.me.x + (dx / d) * R, y: this.me.y + (dy / d) * R };
    return {
      puck: pv,
      puckVisible: !!s && this.phase !== 'goal' && this.phase !== 'over',
      mallets: [{ ...this.me }, o],
      speed: this.phase === 'playing' ? speed : 0,
      spin: 0,
      extra,
      power,
    };
  }

  elapsed() { return (performance.now() - this.startAt) / 1000; }

  pause() { /* online matches can't be paused; the menu just overlays */ }
  resume() {}
  restart() { net.send({ t: 'rematch' }); }
  destroy() { this.off(); }
}
