// Server-side player ratings, built only from server-validated online matches.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LeaderboardRow } from '../shared/protocol';

interface PlayerRec { name: string; avatar: string; rating: number; wins: number; losses: number }
interface MatchRec { a: string; b: string; winner: string; ts: number }
interface Store { players: Record<string, PlayerRec>; matches: MatchRec[] }

const K = 32;

export class Leaderboard {
  private store: Store = { players: {}, matches: [] };
  private dirty = false;

  constructor(private file: string) {
    try {
      if (existsSync(file)) this.store = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      console.warn('[leaderboard] could not read store, starting fresh', err);
    }
    setInterval(() => this.flush(), 5000).unref();
  }

  touch(id: string, name: string, avatar: string): PlayerRec {
    let p = this.store.players[id];
    if (!p) p = this.store.players[id] = { name, avatar, rating: 1000, wins: 0, losses: 0 };
    p.name = name; p.avatar = avatar;
    this.dirty = true;
    return p;
  }

  rating(id: string) {
    return this.store.players[id]?.rating ?? 1000;
  }

  /** Elo update. Returns the new ratings [winner, loser]. */
  record(winnerId: string, loserId: string): [number, number] {
    const w = this.store.players[winnerId];
    const l = this.store.players[loserId];
    if (!w || !l) return [1000, 1000];
    const ew = 1 / (1 + 10 ** ((l.rating - w.rating) / 400));
    const delta = Math.round(K * (1 - ew));
    w.rating += delta; l.rating -= delta;
    w.wins++; l.losses++;
    this.store.matches.push({ a: winnerId, b: loserId, winner: winnerId, ts: Date.now() });
    if (this.store.matches.length > 20000) this.store.matches.splice(0, 5000);
    this.dirty = true;
    return [w.rating, l.rating];
  }

  query(period: 'all' | 'week' | 'month', sort: 'rating' | 'winrate', ids?: string[]): LeaderboardRow[] {
    const since = period === 'week' ? Date.now() - 7 * 864e5 : period === 'month' ? Date.now() - 30 * 864e5 : 0;
    const tally: Record<string, { w: number; l: number }> = {};
    if (since) {
      for (const m of this.store.matches) {
        if (m.ts < since) continue;
        (tally[m.a] ??= { w: 0, l: 0 }).w++;
        (tally[m.b] ??= { w: 0, l: 0 }).l++;
      }
    }
    let rows: LeaderboardRow[] = Object.entries(this.store.players).map(([id, p]) => {
      const t = since ? tally[id] ?? { w: 0, l: 0 } : { w: p.wins, l: p.losses };
      const games = t.w + t.l;
      return { id, name: p.name, avatar: p.avatar, rating: p.rating, wins: t.w, losses: t.l, winRate: games ? t.w / games : 0 };
    });
    rows = rows.filter((r) => r.wins + r.losses > 0);
    if (ids) rows = rows.filter((r) => ids.includes(r.id));
    if (sort === 'winrate') {
      rows = rows.filter((r) => r.wins + r.losses >= 3);
      rows.sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);
    } else if (since) {
      rows.sort((a, b) => b.wins - a.wins || b.rating - a.rating);
    } else {
      rows.sort((a, b) => b.rating - a.rating);
    }
    return rows.slice(0, 100);
  }

  flush() {
    if (!this.dirty) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify(this.store));
      this.dirty = false;
    } catch (err) {
      console.warn('[leaderboard] write failed', err);
    }
  }
}
