// Firebase-backed features outside online matches: the Daily Shot board and
// big-screen Party rooms. The Firebase SDK is loaded lazily on first use.
//
// Database layout (under neonStrike/):
//   daily/{day}/{uid}   one entry per player per day (write-once)
//   party/{code}        host uid, orientation, phase, score, names
//   party/{code}/players/{slot}  phone controllers (slot s0..s3)
//   party/{code}/in/{slot}       latest mallet target [x, y] from each phone
import { usingFirebase } from './client';
import type { Side } from '../../shared/types';

const ROOT = 'neonStrike';
export const socialEnabled = usingFirebase;

async function fb() {
  const [{ fbReady }, rtdb] = await Promise.all([import('./fbnet'), import('firebase/database')]);
  const { db, uid } = await fbReady();
  return { db, uid, ...rtdb };
}

// ---------------------------------------------------------------- daily board
export interface DailyEntry {
  uid?: string;
  name: string;
  avatar: string;
  score: number;
  tries: string; // e.g. "⬛🟩"
  solved: number; // try number 1..3, 0 = not solved
  banks: number;
  kmh: number;
  r: string; // replay frames of the best try ('' if unsolved)
  ts?: number;
}

export async function submitDaily(day: number, e: DailyEntry) {
  if (!socialEnabled) return false;
  const { db, uid, ref, runTransaction, serverTimestamp } = await fb();
  const res = await runTransaction(ref(db, `${ROOT}/daily/${day}/${uid}`), (cur) => (cur ? undefined : { ...e, ts: serverTimestamp() }));
  return res.committed;
}

export async function fetchDaily(day: number, limit = 50): Promise<{ rows: DailyEntry[]; me: string }> {
  if (!socialEnabled) return { rows: [], me: '' };
  const { db, uid, ref, get, query, orderByChild, limitToLast } = await fb();
  const snap = await get(query(ref(db, `${ROOT}/daily/${day}`), orderByChild('score'), limitToLast(limit)));
  const rows: DailyEntry[] = [];
  snap.forEach((c) => { rows.push({ ...(c.val() as DailyEntry), uid: c.key ?? '' }); });
  rows.sort((a, b) => b.score - a.score || (a.ts ?? 0) - (b.ts ?? 0));
  return { rows, me: uid };
}

// ---------------------------------------------------------------- party (host)
export type Orient = 'land' | 'port';
export interface PartyPlayer { slot: number; uid: string; name: string; avatar: string }
export const SLOTS = 4;
/** Slot -> team side: s0,s2 blue (bottom); s1,s3 pink (top). */
export const slotSide = (slot: number): Side => (slot % 2) as Side;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

export class PartyHost {
  private subs: (() => void)[] = [];
  private inputFns = new Set<(slot: number, x: number, y: number) => void>();
  players: PartyPlayer[] = [];

  private constructor(public code: string, private api: Awaited<ReturnType<typeof fb>>) {}

  static async create(orient: Orient): Promise<PartyHost> {
    const api = await fb();
    const { db, uid, ref, runTransaction, onDisconnect } = api;
    for (let i = 0; i < 6; i++) {
      const code = newCode();
      const r = ref(db, `${ROOT}/party/${code}`);
      const res = await runTransaction(r, (cur) => (cur ? undefined : { host: uid, orient, phase: 'lobby', score: [0, 0], created: Date.now() }));
      if (res.committed) {
        onDisconnect(r).remove();
        const host = new PartyHost(code, api);
        host.listen();
        return host;
      }
    }
    throw new Error('Could not create a party room');
  }

  private listen() {
    const { db, ref, onValue } = this.api;
    this.subs.push(onValue(ref(db, `${ROOT}/party/${this.code}/in`), (s) => {
      const v = (s.val() ?? {}) as Record<string, [number, number]>;
      for (const [k, xy] of Object.entries(v)) {
        const slot = Number(k.slice(1));
        if (Array.isArray(xy)) this.inputFns.forEach((f) => f(slot, xy[0], xy[1]));
      }
    }));
  }

  onPlayers(fn: (p: PartyPlayer[]) => void) {
    const { db, ref, onValue } = this.api;
    const un = onValue(ref(db, `${ROOT}/party/${this.code}/players`), (s) => {
      const v = (s.val() ?? {}) as Record<string, Omit<PartyPlayer, 'slot'>>;
      this.players = Object.entries(v).map(([k, p]) => ({ ...p, slot: Number(k.slice(1)) })).sort((a, b) => a.slot - b.slot);
      fn(this.players);
    });
    this.subs.push(un);
    return un;
  }

  onInput(fn: (slot: number, x: number, y: number) => void) {
    this.inputFns.add(fn);
    return () => { this.inputFns.delete(fn); };
  }

  setOrient(orient: Orient) {
    const { db, ref, update } = this.api;
    update(ref(db, `${ROOT}/party/${this.code}`), { orient }).catch(() => {});
  }

  setPhase(phase: 'lobby' | 'playing' | 'over', score: [number, number] = [0, 0]) {
    const { db, ref, update } = this.api;
    update(ref(db, `${ROOT}/party/${this.code}`), { phase, score }).catch(() => {});
  }

  setScore(score: [number, number]) {
    const { db, ref, update } = this.api;
    update(ref(db, `${ROOT}/party/${this.code}`), { score }).catch(() => {});
  }

  kick(slot: number) {
    const { db, ref, remove } = this.api;
    remove(ref(db, `${ROOT}/party/${this.code}/players/s${slot}`)).catch(() => {});
  }

  close() {
    this.subs.forEach((u) => u());
    this.subs = [];
    const { db, ref, remove } = this.api;
    remove(ref(db, `${ROOT}/party/${this.code}`)).catch(() => {});
  }
}

// ---------------------------------------------------------------- party (phone)
export interface PartyState { phase: 'lobby' | 'playing' | 'over'; score: [number, number]; orient: Orient }

export class PartyPad {
  private subs: (() => void)[] = [];
  private pending: [number, number] | null = null;
  private timer = 0;

  private constructor(public code: string, public slot: number, private api: Awaited<ReturnType<typeof fb>>) {}

  get side(): Side { return slotSide(this.slot); }

  static async join(code: string, me: { name: string; avatar: string }): Promise<PartyPad> {
    const api = await fb();
    const { db, uid, ref, get, runTransaction, onDisconnect } = api;
    const room = await get(ref(db, `${ROOT}/party/${code}`));
    if (!room.exists()) throw new Error('No party with that code');
    const players = (room.child('players').val() ?? {}) as Record<string, { uid: string }>;
    // Rejoin our old slot, else take the lowest free one.
    let slots = Object.entries(players).filter(([, p]) => p.uid === uid).map(([k]) => Number(k.slice(1)));
    if (!slots.length) slots = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !players[`s${i}`]);
    for (const slot of slots) {
      const r = ref(db, `${ROOT}/party/${code}/players/s${slot}`);
      const res = await runTransaction(r, (cur: { uid: string } | null) =>
        !cur || cur.uid === uid ? { uid, name: me.name.slice(0, 16), avatar: me.avatar } : undefined);
      if (res.committed) {
        onDisconnect(r).remove();
        return new PartyPad(code, slot, api);
      }
    }
    throw new Error('That party is full (4 players)');
  }

  onState(fn: (s: PartyState | null) => void) {
    const { db, ref, onValue } = this.api;
    this.subs.push(onValue(ref(db, `${ROOT}/party/${this.code}`), (s) => {
      if (!s.exists()) { fn(null); return; }
      const v = s.val();
      fn({ phase: v.phase ?? 'lobby', score: v.score ?? [0, 0], orient: v.orient ?? 'land' });
    }));
    this.subs.push(onValue(ref(db, `${ROOT}/party/${this.code}/players/s${this.slot}`), (s) => {
      if (!s.exists()) fn(null); // kicked or room closed
    }));
  }

  /** Send a mallet target in table units (throttled to ~40 Hz). */
  send(x: number, y: number) {
    this.pending = [Math.round(x), Math.round(y)];
    if (this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (!this.pending) return;
      const { db, ref, set } = this.api;
      set(ref(db, `${ROOT}/party/${this.code}/in/s${this.slot}`), this.pending).catch(() => {});
      this.pending = null;
    }, 25);
  }

  leave() {
    this.subs.forEach((u) => u());
    this.subs = [];
    const { db, ref, remove } = this.api;
    remove(ref(db, `${ROOT}/party/${this.code}/players/s${this.slot}`)).catch(() => {});
    remove(ref(db, `${ROOT}/party/${this.code}/in/s${this.slot}`)).catch(() => {});
  }
}

/** Map a touch on the phone pad (u, v in 0..1) to table units. */
export function padToTable(side: Side, orient: Orient, u: number, v: number) {
  u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1, v));
  if (orient === 'land') {
    // TV shows the table sideways: blue goal on the left, pink on the right.
    return side === 0 ? { x: v * 1000, y: 1600 - u * 800 } : { x: v * 1000, y: 800 - u * 800 };
  }
  return side === 0 ? { x: u * 1000, y: 800 + v * 800 } : { x: u * 1000, y: v * 800 };
}

/** Aspect (w/h) of the half-table as it appears on the host screen. */
export const padAspect = (orient: Orient) => (orient === 'land' ? 800 / 1000 : 1000 / 800);
