// Global leaderboards through the shared Baniantree SDK
// (https://games.baniantreee.com/sdk/baniantree.js, loaded in index.html).
// Boards are defined centrally in tgopinath/baniantree-games src/data/boards.json;
// Neon Strike's boards are in deploy/baniantree-games-boards.patch until that
// patch is applied and the games site redeployed. Until then the SDK answers
// "unknown board" and this screen shows the player's local best only.
import type { Key } from '../core/i18n';

export type Period = 'all' | 'week' | 'day';
export interface BoardDef { id: string; title: Key; sub: Key; periods: Period[] }

export const BOARDS: BoardDef[] = [
  { id: 'neon-style', title: 'lbStyle', sub: 'lbStyleSub', periods: ['all', 'week', 'day'] },
  { id: 'neon-streak', title: 'lbStreak', sub: 'lbStreakSub', periods: ['all', 'week'] },
  { id: 'neon-rating', title: 'lbRating', sub: 'lbRatingSub', periods: ['all', 'week'] },
];

export interface Entry { rank: number; uid: string; name: string; photo?: string; value: number; mine?: boolean }
export interface TopResult { online: boolean; entries: Entry[]; me: { rank: number; value: number } | null; local: number | null; note: string | null }

interface Sdk {
  boards: Record<string, unknown>;
  submitScore(board: string, value: number, opts?: Record<string, unknown>): Promise<{ ok: boolean; online: boolean; best: boolean; reason?: string }>;
  topScores(board: string, opts?: { period?: Period; limit?: number }): Promise<TopResult>;
  localBest(board: string, opts?: { period?: Period }): number | null;
  formatScore(board: string, v: number): string;
}
const sdk = () => (window as unknown as { Baniantree?: Sdk }).Baniantree;

/** True once the games site knows this board (the patch has been deployed). */
export const boardLive = (id: string) => !!sdk()?.boards?.[id];

/** Post a score; never throws. Keeps a local best even before the board is live. */
export async function submit(id: string, value: number) {
  try {
    const s = sdk();
    if (!s || !(value > 0)) return null;
    if (!boardLive(id)) { rememberLocal(id, value); return null; }
    return await s.submitScore(id, Math.round(value));
  } catch { return null; }
}

export async function top(id: string, period: Period): Promise<TopResult> {
  const s = sdk();
  if (s && boardLive(id)) {
    try { return await s.topScores(id, { period, limit: 50 }); } catch { /* fall through */ }
  }
  return { online: false, entries: [], me: null, local: localBest(id), note: null };
}

// Before the board is live the SDK refuses unknown boards, so keep a plain local best.
const LS = 'ns-lb-local';
function rememberLocal(id: string, v: number) {
  try {
    const all = JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, number>;
    if (!(all[id] >= v)) { all[id] = Math.round(v); localStorage.setItem(LS, JSON.stringify(all)); }
  } catch { /* storage blocked */ }
}
function localBest(id: string): number | null {
  try {
    const s = sdk();
    const fromSdk = s && boardLive(id) ? s.localBest(id) : null;
    if (fromSdk !== null && fromSdk !== undefined) return fromSdk;
    const v = (JSON.parse(localStorage.getItem(LS) ?? '{}') as Record<string, number>)[id];
    return typeof v === 'number' ? v : null;
  } catch { return null; }
}
