// Arena mutators: rule/physics twists layered on a normal match. Each one only
// changes world.mods / extra pucks / how the table is drawn, so no new art is
// needed. A weekly playlist features three of them.
import { TABLE_W, CENTER_Y, GOAL_W } from '../../shared/constants';
import type { World, Mods, Side } from '../../shared/types';
import type { IconName } from '../ui/dom';

export type MutatorId = 'portals' | 'gravity' | 'blocker' | 'shrink' | 'multi' | 'ice' | 'fog';

export interface Mutator {
  id: MutatorId;
  name: string;
  desc: string;
  icon: IconName;
  color: string;
  apply(world: World): void;
  /** Called after every goal with the new score (bottom, top). */
  onScore?(world: World, score: [number, number]): void;
  /** Render-only: hide the puck away from the player's mallet. */
  fog?: boolean;
}

const mods = (w: World): Mods => (w.mods ??= {});

export const MUTATORS: Mutator[] = [
  {
    id: 'portals', name: 'Warp Gates', icon: 'portal', color: '#A020F0',
    desc: 'Two linked portals. The puck goes in one and comes out the other.',
    apply: (w) => { mods(w).portals = [{ x: 175, y: CENTER_Y - 300, r: 72 }, { x: TABLE_W - 175, y: CENTER_Y + 300, r: 72 }]; },
  },
  {
    id: 'gravity', name: 'Gravity Well', icon: 'orbit', color: '#39FF88',
    desc: 'A black hole at centre ice bends every shot.',
    apply: (w) => { mods(w).wells = [{ x: TABLE_W / 2, y: CENTER_Y, r: 430, strength: 2600 }]; },
  },
  {
    id: 'blocker', name: 'Centre Blocker', icon: 'shield', color: '#FFC83D',
    desc: 'A wall sweeps across the centre line. Time your shots.',
    apply: (w) => { mods(w).obstacles = [{ x: TABLE_W / 2, y: CENTER_Y, r: 62, cx: TABLE_W / 2, amp: 310, freq: 1.25, phase: 0 }]; },
  },
  {
    id: 'shrink', name: 'Shrinking Goals', icon: 'shrink', color: '#FF6B2B',
    desc: 'Lead and the goal you attack shrinks. Fall behind and it grows.',
    apply: (w) => { mods(w).goalW = [GOAL_W, GOAL_W]; },
    onScore: (w, [b, t]) => {
      // The leader attacks a smaller goal; the trailing side a bigger one.
      const lead = b - t;
      const top = clampW(GOAL_W - lead * 34);
      const bottom = clampW(GOAL_W + lead * 34);
      mods(w).goalW = [bottom, top];
    },
  },
  {
    id: 'multi', name: '3-Puck Chaos', icon: 'triple', color: '#FF2BD6',
    desc: 'Three pucks at once. Any goal counts.',
    apply: (w) => {
      w.extraPucks = [0, 1].map(() => ({ x: w.puck.x, y: w.puck.y, vx: 0, vy: 0, spin: 0 }));
    },
  },
  {
    id: 'ice', name: 'Ice Table', icon: 'snow', color: '#BDF4FF',
    desc: 'Zero friction. The puck never slows down.',
    apply: (w) => { mods(w).friction = 0; },
  },
  {
    id: 'fog', name: 'Fog of War', icon: 'eyeOff', color: '#8C9BC4',
    desc: 'You only see the puck when it is near your mallet.',
    apply: () => {}, fog: true,
  },
];

function clampW(w: number) { return Math.max(170, Math.min(470, w)); }

export const mutator = (id: string) => MUTATORS.find((m) => m.id === id);

export function applyMutators(world: World, ids: string[]) {
  ids.forEach((id) => mutator(id)?.apply(world));
}

export function onScoreMutators(world: World, ids: string[], score: [number, number]) {
  ids.forEach((id) => mutator(id)?.onScore?.(world, score));
}

/** ISO-ish week number since 2026-12-14 (a Monday), in UTC. */
export function weekIndex(d = new Date()) {
  const base = Date.UTC(2026, 11, 14);
  return Math.floor((d.getTime() - base) / (7 * 864e5));
}

/** This week's three featured mutators (same for everyone). */
export function weeklyPlaylist(week = weekIndex()): MutatorId[] {
  let s = (week * 2654435761 + 97) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const ids = MUTATORS.map((m) => m.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, 3);
}

/** Days and hours until the playlist rotates (Monday 00:00 UTC). */
export function nextRotation(d = new Date()) {
  const base = Date.UTC(2026, 11, 14);
  const next = base + (weekIndex(d) + 1) * 7 * 864e5;
  const ms = next - d.getTime();
  return { days: Math.floor(ms / 864e5), hours: Math.floor((ms % 864e5) / 36e5) };
}

/** Pick the puck the AI should care about most (multi-puck). */
export function threatPuck(world: World, side: Side = 1) {
  const all = [world.puck, ...(world.extraPucks ?? [])];
  if (all.length === 1) return world.puck;
  let best = all[0], bestScore = Infinity;
  for (const p of all) {
    const dist = side === 1 ? p.y : 1600 - p.y;
    const toward = side === 1 ? -p.vy : p.vy;
    const score = dist - Math.max(0, toward) * 0.35;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  return best;
}
