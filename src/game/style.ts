// Style points: reward skill, not just power. Watches physics events and
// awards bank shots, warp shots, rockets, long shots, saves and clutch saves.
// Consecutive style moves build a combo multiplier (x1..x5) that resets when
// you concede or go 10 seconds without one.
import { TABLE_H } from '../../shared/constants';
import type { PhysEvent, Side } from '../../shared/types';
import { kmh } from './renderer';

export interface StyleEvent {
  side: Side;
  label: string;
  base: number;
  points: number; // base x combo
  combo: number;
  x: number; y: number;
}

interface PuckTrack {
  hitter: Side | -1;
  prevHitter: Side | -1;
  hitT: number;
  hitY: number;
  walls: number;
  portal: boolean;
}

const COMBO_WINDOW = 10;

export class StyleTracker {
  points: [number, number] = [0, 0];
  combo: [number, number] = [0, 0];
  best: [number, number] = [0, 0];
  counts: [Record<string, number>, Record<string, number>] = [{}, {}];
  private lastT: [number, number] = [-99, -99];
  private pucks: PuckTrack[] = [];

  constructor(private emit: (e: StyleEvent) => void) {}

  private track(k = 0) {
    return (this.pucks[k] ??= { hitter: -1, prevHitter: -1, hitT: -99, hitY: 0, walls: 0, portal: false });
  }

  reset() {
    this.points = [0, 0]; this.combo = [0, 0]; this.best = [0, 0];
    this.counts = [{}, {}]; this.lastT = [-99, -99]; this.pucks = [];
  }

  /** Puck positions reset (after a goal): forget who touched what. */
  resetPucks() { this.pucks = []; }

  event(e: PhysEvent, t: number) {
    const tr = this.track(e.puck ?? 0);
    if (e.type === 'wall') { tr.walls++; return; }
    if (e.type === 'portal') { tr.portal = true; return; }
    if (e.type !== 'mallet' || e.side === undefined) return;
    const side = e.side;
    const fromOpp = tr.hitter === (1 - side) && t - tr.hitT < 1.6;
    if (fromOpp && e.intensity > 0.3) {
      const dist = side === 0 ? TABLE_H - e.y : e.y;
      if (dist < 210) this.award(side, 'CLUTCH SAVE', 200, e.x, e.y, t);
      else if (dist < 400) this.award(side, 'SAVE', 100, e.x, e.y, t);
    }
    tr.prevHitter = tr.hitter;
    tr.hitter = side;
    tr.hitT = t;
    tr.hitY = e.y;
    tr.walls = 0;
    tr.portal = false;
  }

  goal(scorer: Side, puck: number, speed: number, x: number, y: number, t: number) {
    const tr = this.track(puck);
    const conceder = (1 - scorer) as Side;
    this.combo[conceder] = 0;
    if (tr.hitter === scorer) {
      if (tr.portal) this.award(scorer, 'WARP SHOT', 200, x, y, t);
      if (tr.walls === 1) this.award(scorer, 'BANK SHOT', 150, x, y, t);
      else if (tr.walls >= 2) this.award(scorer, `${tr.walls}× BANK`, 150 * tr.walls, x, y, t);
      if (kmh(speed) >= 70) this.award(scorer, 'ROCKET', 120, x, y, t);
      const goalY = scorer === 0 ? 0 : TABLE_H;
      if (Math.abs(goalY - tr.hitY) > 1150) this.award(scorer, 'LONG SHOT', 100, x, y, t);
    } else if (tr.prevHitter === scorer) {
      this.award(scorer, 'DEFLECTED IN', 80, x, y, t);
    }
    this.pucks = [];
  }

  /** Expire combos. */
  update(t: number) {
    for (const s of [0, 1] as Side[]) if (this.combo[s] && t - this.lastT[s] > COMBO_WINDOW) this.combo[s] = 0;
  }

  /** Bonus multiplier events from other systems (e.g. beat mode). */
  award(side: Side, label: string, base: number, x: number, y: number, t: number) {
    this.combo[side] = t - this.lastT[side] <= COMBO_WINDOW ? Math.min(5, this.combo[side] + 1) : 1;
    this.lastT[side] = t;
    const pts = base * this.combo[side];
    this.points[side] += pts;
    this.best[side] = Math.max(this.best[side], this.combo[side]);
    const key = label.includes('BANK') && label !== 'BANK SHOT' ? 'MULTI BANK' : label;
    this.counts[side][key] = (this.counts[side][key] ?? 0) + 1;
    this.emit({ side, label, base, points: pts, combo: this.combo[side], x, y });
  }
}
