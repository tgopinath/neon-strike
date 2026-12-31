// Computer opponent for the TOP mallet (side 1). It perceives the puck only at
// decision ticks (reaction time), predicts the trajectory with wall bounces,
// defends, and attacks with straight or bank shots. Lower levels see later,
// move slower, mis-predict and occasionally whiff.
import { TABLE_W, TABLE_H, CENTER_Y, PUCK_R, MALLET_R } from '../../shared/constants';
import { clampToZone } from '../../shared/physics';
import type { World } from '../../shared/types';

export interface AiLevel {
  name: string;
  reaction: number; // seconds between perception updates
  speed: number; // hand speed TU/s
  error: number; // prediction noise TU
  aggression: number; // 0..1 how far it steps up to attack
  miss: number; // chance an attack is mistimed
  bank: number; // chance to try a bank shot
  /** Personality overrides (rivals / shadow). */
  defY?: number; // defensive line distance from own goal
  homeY?: number; // where it waits while the puck is in the other half
  homeX?: number; // preferred lateral offset from centre while waiting
}

export const DIFFICULTIES: AiLevel[] = [
  { name: 'Beginner', reaction: 0.34, speed: 850, error: 150, aggression: 0.2, miss: 0.4, bank: 0 },
  { name: 'Easy', reaction: 0.25, speed: 1250, error: 100, aggression: 0.35, miss: 0.25, bank: 0.05 },
  { name: 'Medium', reaction: 0.16, speed: 1850, error: 60, aggression: 0.55, miss: 0.12, bank: 0.15 },
  { name: 'Hard', reaction: 0.1, speed: 2700, error: 30, aggression: 0.7, miss: 0.06, bank: 0.25 },
  { name: 'Expert', reaction: 0.06, speed: 3700, error: 12, aggression: 0.85, miss: 0.02, bank: 0.35 },
  { name: 'Impossible', reaction: 0.016, speed: 6000, error: 0, aggression: 1, miss: 0, bank: 0.4 },
];

const HIT = PUCK_R + MALLET_R;
const DEF_Y = 150;

export class AiController {
  private hand = { x: TABLE_W / 2, y: 170 };
  private desired = { x: TABLE_W / 2, y: 170 };
  private timer = 0;
  private aim = { x: TABLE_W / 2, y: TABLE_H };
  private aimTimer = 0;
  private whiff = 0;
  stationary = false;

  constructor(public level: AiLevel) {}

  reset() {
    this.hand = { x: TABLE_W / 2, y: 170 };
    this.desired = { ...this.hand };
    this.timer = 0;
  }

  update(world: World, dt: number) {
    const m = world.mallets[1];
    if (this.stationary) {
      m.tx = TABLE_W / 2; m.ty = 120;
      return;
    }
    this.timer -= dt;
    this.aimTimer -= dt;
    if (this.timer <= 0) {
      this.timer = this.level.reaction * (0.75 + Math.random() * 0.5);
      this.decide(world);
    }
    // Hand chases the decision at limited speed.
    const dx = this.desired.x - this.hand.x, dy = this.desired.y - this.hand.y;
    const d = Math.hypot(dx, dy);
    const step = this.level.speed * dt;
    if (d > step) { this.hand.x += (dx / d) * step; this.hand.y += (dy / d) * step; }
    else { this.hand.x = this.desired.x; this.hand.y = this.desired.y; }
    m.tx = this.hand.x; m.ty = this.hand.y;
  }

  private decide(world: World) {
    const p = world.puck;
    const m = world.mallets[1];
    const L = this.level;
    const active = world.puckActive;

    if (!active) {
      this.set(TABLE_W / 2, 170);
      return;
    }

    if (this.aimTimer <= 0) {
      this.aimTimer = 0.8;
      const spread = 110;
      let ax = TABLE_W / 2 + (Math.random() - 0.5) * spread * 2;
      if (Math.random() < L.bank) ax = Math.random() < 0.5 ? -ax : 2 * TABLE_W - ax; // mirror => bank shot
      this.aim = { x: ax, y: TABLE_H + 40 };
    }

    const inOwnHalf = p.y < CENTER_Y + PUCK_R;
    const incoming = p.vy < -120;

    if (incoming && !(inOwnHalf && Math.hypot(p.vx, p.vy) < 500 && Math.random() < L.aggression)) {
      // Defend: predict where the puck crosses our defence line.
      const defY = L.defY ?? DEF_Y;
      const t = (p.y - defY) / -p.vy;
      const x = foldX(p.x + p.vx * t) + (Math.random() - 0.5) * 2 * L.error;
      const blockX = TABLE_W / 2 + (x - TABLE_W / 2) * 0.92;
      // Step up to meet slow balls if aggressive.
      const meetY = inOwnHalf && t < 0.35 ? Math.min(p.y - HIT * 0.6, defY + 140 * L.aggression) : defY;
      this.set(blockX, Math.max(defY - 40, meetY));
      return;
    }

    if (inOwnHalf) {
      // Attack: approach from behind the puck along the aim line, then drive through.
      const ax = this.aim.x - p.x, ay = this.aim.y - p.y;
      const al = Math.hypot(ax, ay) || 1;
      const dx = ax / al, dy = ay / al;
      const rx = m.x - p.x, ry = m.y - p.y;
      const along = rx * dx + ry * dy; // <0 means mallet is behind the puck
      const side = rx * -dy + ry * dx;
      if (along < -HIT * 0.55 && Math.abs(side) < HIT * 0.6) {
        if (Math.random() < L.miss) this.whiff = (Math.random() - 0.5) * 90;
        const push = 150 + 120 * L.aggression;
        this.set(p.x + dx * push + this.whiff * -dy, p.y + dy * push + this.whiff * dx);
        this.whiff = 0;
      } else {
        const bx = p.x - dx * (HIT + 22), by = p.y - dy * (HIT + 22);
        if (along > -HIT * 0.2) {
          // We're in front of/level with the puck: swing around it.
          const sgn = side >= 0 ? 1 : -1;
          this.set(bx + -dy * sgn * HIT * 1.1, Math.min(by, p.y - HIT * 1.2));
        } else this.set(bx, by);
      }
      return;
    }

    // Puck in opponent's half: shadow it from a home position.
    const tx = TABLE_W / 2 + (L.homeX ?? 0) + (foldX(p.x + p.vx * 0.3) - TABLE_W / 2) * 0.45;
    this.set(tx, L.homeY ?? 190 + 60 * L.aggression);
  }

  private set(x: number, y: number) {
    const c = clampToZone(1, x, y);
    this.desired = c;
  }
}

/** Reflect an x coordinate into the playable band (wall bounces). */
function foldX(x: number) {
  const lo = PUCK_R, hi = TABLE_W - PUCK_R, w = hi - lo;
  let t = (x - lo) % (2 * w);
  if (t < 0) t += 2 * w;
  return lo + (t > w ? 2 * w - t : t);
}
