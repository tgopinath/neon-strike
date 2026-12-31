// Post-match stats: shots, saves, shot speeds over time, where you hit from
// (heatmap of your half), plus the style sample that trains your Shadow rival.
import { TABLE_W, TABLE_H, CENTER_Y, MALLET_R } from '../../shared/constants';
import type { PhysEvent, Side } from '../../shared/types';
import type { RenderState } from './renderer';
import { kmh } from './renderer';
import type { MatchStyleSample } from './rivals';

export const HEAT_COLS = 10;
export const HEAT_ROWS = 8;

export interface SideStats {
  shots: number;
  saves: number;
  goals: number;
  topSpeed: number; // TU/s
  speeds: { t: number; v: number }[]; // shot speed timeline
}

export interface MatchStats {
  duration: number;
  sides: [SideStats, SideStats];
  heat: number[]; // side 0 hit locations, HEAT_COLS x HEAT_ROWS over own half
}

const emptySide = (): SideStats => ({ shots: 0, saves: 0, goals: 0, topSpeed: 0, speeds: [] });

export class StatsCollector {
  stats: MatchStats = { duration: 0, sides: [emptySide(), emptySide()], heat: new Array(HEAT_COLS * HEAT_ROWS).fill(0) };
  private pending: { side: Side; t: number; hand: number }[] = [];
  private last: { x: number; y: number } | null = null;
  // shadow sample (side 0)
  private frames = 0; private depthSum = 0; private fwd = 0; private latSum = 0;
  private handSum = 0; private handN = 0; private shotSum = 0; private shotN = 0;
  private bankGoals = 0;
  private handSpeed = 0;

  reset() { Object.assign(this, new StatsCollector()); }

  /** Per rendered frame while the puck is live. */
  frame(s: RenderState, t: number, dt: number, live: boolean) {
    this.stats.duration = t;
    const me = s.mallets[0];
    if (this.last && dt > 0) {
      const v = Math.hypot(me.x - this.last.x, me.y - this.last.y) / dt;
      this.handSpeed = this.handSpeed * 0.5 + v * 0.5;
    }
    this.last = { x: me.x, y: me.y };
    if (live) {
      this.frames++;
      const depth = TABLE_H - me.y;
      this.depthSum += depth;
      if (me.y < CENTER_Y + (TABLE_H - CENTER_Y) * 0.5) this.fwd++;
      this.latSum += Math.abs(me.x - TABLE_W / 2);
    }
    // Shot speed = puck speed a moment after the hit.
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (t - p.t < 0.05) continue;
      this.pending.splice(i, 1);
      const sd = this.stats.sides[p.side];
      sd.speeds.push({ t: p.t, v: s.speed });
      sd.topSpeed = Math.max(sd.topSpeed, s.speed);
      if (p.side === 0) { this.shotSum += s.speed; this.shotN++; this.handSum += p.hand; this.handN++; }
    }
  }

  event(e: PhysEvent, t: number) {
    if (e.type !== 'mallet' || e.side === undefined) return;
    const sd = this.stats.sides[e.side];
    sd.shots++;
    if ((e.puck ?? 0) === 0) this.pending.push({ side: e.side, t, hand: this.handSpeed });
    if (e.side === 0) {
      const cx = Math.min(HEAT_COLS - 1, Math.max(0, Math.floor((e.x / TABLE_W) * HEAT_COLS)));
      const cy = Math.min(HEAT_ROWS - 1, Math.max(0, Math.floor(((e.y - CENTER_Y) / (TABLE_H - CENTER_Y)) * HEAT_ROWS)));
      if (e.y >= CENTER_Y - MALLET_R) this.stats.heat[cy * HEAT_COLS + cx]++;
    }
  }

  save(side: Side) { this.stats.sides[side].saves++; }
  goal(scorer: Side) { this.stats.sides[scorer].goals++; }
  markBank() { this.bankGoals++; }

  shadowSample(): MatchStyleSample | null {
    if (this.frames < 300) return null; // too short to learn from
    return {
      depth: this.depthSum / this.frames,
      forward: this.fwd / this.frames,
      lateral: this.latSum / this.frames,
      handSpeed: this.handN ? this.handSum / this.handN : 0,
      shotSpeed: this.shotN ? this.shotSum / this.shotN : 0,
      goals: this.stats.sides[0].goals,
      bankGoals: this.bankGoals,
      goalsAgainst: this.stats.sides[1].goals,
    };
  }
}

export function summary(st: MatchStats, side: Side) {
  const s = st.sides[side], o = st.sides[1 - side];
  const avg = s.speeds.length ? s.speeds.reduce((a, b) => a + b.v, 0) / s.speeds.length : 0;
  const faced = s.saves + o.goals;
  return {
    shots: s.shots,
    saves: s.saves,
    savePct: faced ? `${Math.round((s.saves / faced) * 100)}%` : '—',
    top: kmh(s.topSpeed),
    avg: kmh(avg),
    goals: s.goals,
  };
}
