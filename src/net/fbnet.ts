// Online play over Firebase Realtime Database (no server to run).
//
// The player who creates a room is the HOST: their device runs the exact
// same match engine the Node server uses (server/room.ts + shared physics) and
// is the single authority for physics, goals and results. The guest only
// sends mallet targets. The database relays:
//   rooms/{code}/snap      latest snapshot (host -> guest, ~30 Hz, overwritten)
//   rooms/{code}/toGuest   ordered messages: countdown, goal, over, room…
//   rooms/{code}/in        guest mallet target [x, y] (overwritten)
//   rooms/{code}/toHost    guest control messages: rematch, leave
//   rooms/{code}/host|guest  player info + live `connected` presence
// The emitted message stream is identical to the WebSocket server's, so the
// lobby and OnlineMatch code don't know which transport is in use.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  getDatabase, ref, set, get, push, update, remove, onValue, onChildAdded, onDisconnect,
  runTransaction, serverTimestamp, query, orderByKey, orderByChild, startAfter, startAt, limitToLast,
  type Database, type DatabaseReference, type Unsubscribe,
} from 'firebase/database';
import { Room, type Sock, type RatingBook } from '../../server/room';
import { WIN_SCORES, DEFAULT_WIN_SCORE } from '../../shared/constants';
import type { ClientMsg, ServerMsg, PlayerInfo, LeaderboardRow } from '../../shared/protocol';
import type { Side } from '../../shared/types';
import { profile } from '../progression/profile';
import type { NetStatus } from './client';
import { tr } from '../core/text';

const ROOT = 'neonStrike';
const GRACE_MS = 20000;
const QUEUE_TTL = 60000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function firebaseConfig(): Record<string, string> | null {
  const raw = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined;
  if (!raw) return null;
  try {
    const c = JSON.parse(raw);
    return c.databaseURL ? c : null;
  } catch {
    return null;
  }
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Database | null = null;
function fb() {
  if (!app) {
    app = initializeApp(firebaseConfig()!, 'neon-strike');
    auth = getAuth(app);
    db = getDatabase(app);
  }
  return { auth: auth!, db: db! };
}

/** Signed-in database handle for features outside matches (daily board, party). */
export async function fbReady() {
  const { auth, db } = fb();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  return { db, uid: user.uid };
}

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

interface Saved { code: string; role: 'host' | 'guest' }

export class FbNet {
  status: NetStatus = 'idle';
  rtt = 0;
  inRoom = false;
  readonly interpDelay: number = 140; // DB relay adds jitter; buffer a little more
  private handlers = new Set<(m: ServerMsg) => void>();
  private statusHandlers = new Set<(s: NetStatus) => void>();
  private uid = '';
  private me: PlayerInfo | null = null;
  private role: 'host' | 'guest' | null = null;
  private code = '';
  private roomRef: DatabaseReference | null = null;
  private room: Room | null = null;
  private subs: Unsubscribe[] = [];
  private connSub: Unsubscribe | null = null;
  private online = true;
  private opening: Promise<void> | null = null;
  private pendingInput: [number, number] | null = null;
  private inputTimer = 0;
  private hostGoneTimer = 0;
  private ratings = new Map<string, number>();
  private queuedCode = '';

  on(fn: (m: ServerMsg) => void) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  onStatus(fn: (s: NetStatus) => void) { this.statusHandlers.add(fn); return () => this.statusHandlers.delete(fn); }
  /** 'split' = Phone + Phone room. */
  variant: 'split' | '' = '';
  /** Power-ups on for the room this player creates. */
  private powerups = false;
  private emit(m: ServerMsg) {
    if (m.t === 'room') { this.inRoom = true; if (this.variant) m = { ...m, variant: this.variant }; }
    this.handlers.forEach((h) => h(m));
  }
  private setStatus(s: NetStatus) { this.status = s; this.statusHandlers.forEach((f) => f(s)); }

  connect(): Promise<void> {
    if (this.status === 'open') return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = (async () => {
      this.setStatus('connecting');
      try {
        const { auth, db } = fb();
        const cred = auth.currentUser ?? (await signInAnonymously(auth)).user;
        this.uid = cred.uid;
        const p = profile.value;
        const rec = (await get(ref(db, `${ROOT}/players/${this.uid}`))).val() as { rating?: number } | null;
        this.me = { id: this.uid, name: p.name, avatar: p.avatar, rating: rec?.rating ?? 1000, connected: true };
        this.ratings.set(this.uid, this.me.rating);
        this.connSub ??= onValue(ref(db, '.info/connected'), (s) => this.onConnection(!!s.val()));
        this.setStatus('open');
        this.emit({ t: 'welcome', resume: this.code });
        const saved = this.saved();
        if (saved) await this.rejoin(saved);
      } catch (e) {
        this.setStatus('closed');
        throw e;
      } finally {
        this.opening = null;
      }
    })();
    return this.opening;
  }

  private onConnection(up: boolean) {
    if (up === this.online) return;
    this.online = up;
    if (!this.role) return;
    if (!up) {
      this.setStatus('reconnecting');
      if (this.role === 'host' && this.room?.slots[1]?.ws) this.room.disconnect(this.guestSock);
    } else {
      this.setStatus('open');
      // Presence flags are cleared by onDisconnect while offline; restore them.
      if (this.roomRef) {
        const me = ref(db!, `${ROOT}/rooms/${this.code}/${this.role}/connected`);
        set(me, true);
        onDisconnect(me).set(false);
      }
    }
  }

  send(m: ClientMsg) {
    switch (m.t) {
      case 'create':
        this.variant = m.variant ?? '';
        this.powerups = m.powerups === true;
        this.createRoom(WIN_SCORES.includes(m.winScore as never) ? m.winScore : DEFAULT_WIN_SCORE, false); break;
      case 'join': this.joinRoom(m.code.toUpperCase().trim()); break;
      case 'quick': this.quick(); break;
      case 'cancelQuick': case 'leave': this.leave(); break;
      case 'input':
        if (this.role === 'host') this.room?.input(this.hostSock, m.x, m.y);
        else if (this.role === 'guest') this.queueInput(m.x, m.y);
        break;
      case 'rematch':
        if (this.role === 'host') this.room?.rematch(this.hostSock);
        else if (this.roomRef) push(ref(db!, `${ROOT}/rooms/${this.code}/toHost`), { t: 'rematch' });
        break;
    }
  }

  disconnect() { this.leave(); this.setStatus('idle'); }

  // ------------------------------------------------------------ host
  private hostSock: Sock = { readyState: 1, send: (d) => this.emit(JSON.parse(d)) };
  private guestSock: Sock = { readyState: 1, send: (d) => this.toGuest(d) };

  private async createRoom(winScore: number, isPublic: boolean): Promise<string> {
    this.leave();
    const { db } = fb();
    let code = '';
    for (let i = 0; i < 6; i++) {
      code = newCode();
      const res = await runTransaction(ref(db, `${ROOT}/rooms/${code}`), (cur) => (cur ? undefined : {
        host: { ...this.me!, uid: this.uid, connected: true }, winScore, public: isPublic, created: Date.now(),
        ...(this.variant ? { variant: this.variant } : {}),
        ...(this.powerups ? { powerups: true } : {}),
      }));
      if (res.committed) break;
      code = '';
    }
    if (!code) { this.emit({ t: 'error', code: 'bad-request', msg: tr('Could not create a room. Try again.') }); return ''; }
    this.becomeHost(code, winScore);
    return code;
  }

  private becomeHost(code: string, winScore: number, restoreScore?: [number, number], powerups = this.powerups) {
    const { db } = fb();
    this.role = 'host';
    this.code = code;
    this.roomRef = ref(db, `${ROOT}/rooms/${code}`);
    this.save({ code, role: 'host' });
    const hostConn = ref(db, `${ROOT}/rooms/${code}/host/connected`);
    onDisconnect(hostConn).set(false);
    const room = new Room(code, winScore, this.book, () => { if (this.room === room) this.room = null; }, false, powerups);
    this.room = room;
    room.add({ info: { ...this.me! }, ws: this.hostSock, resume: 'host', rematch: false });

    this.subs.push(onValue(ref(db, `${ROOT}/rooms/${code}/guest`), (s) => {
      const g = s.val() as (PlayerInfo & { uid?: string }) | null;
      const slot = room.slots[1];
      if (!g) {
        if (slot) room.leave(this.guestSock);
        return;
      }
      if (!slot) {
        this.ratings.set(g.id, g.rating ?? 1000);
        room.add({ info: { id: g.id, name: g.name, avatar: g.avatar, rating: g.rating ?? 1000, connected: true }, ws: this.guestSock, resume: 'guest', rematch: false });
        if (restoreScore) { room.score = restoreScore; restoreScore = undefined; }
        if (this.queuedCode === code) this.clearQueue(code);
      } else if (g.connected === false && slot.ws) room.disconnect(this.guestSock);
      else if (g.connected && !slot.ws && this.online) room.reattach(1, this.guestSock);
    }));
    this.subs.push(onValue(ref(db, `${ROOT}/rooms/${code}/in`), (s) => {
      const v = s.val() as [number, number] | null;
      if (v) room.input(this.guestSock, v[0], v[1]);
    }));
    this.listenAfterLast(`${ROOT}/rooms/${code}/toHost`, (m: { t: string }) => {
      if (m.t === 'rematch') room.rematch(this.guestSock);
      if (m.t === 'leave') room.leave(this.guestSock);
    });
  }

  private lastSnap = 0;
  private toGuest(data: string) {
    if (!this.roomRef) return;
    const msg = JSON.parse(data) as ServerMsg;
    if (msg.t === 'snap') {
      // Always forward snaps carrying events; otherwise cap at ~30 Hz.
      const now = performance.now();
      if (!msg.ev && now - this.lastSnap < 30) return;
      this.lastSnap = now;
      set(ref(db!, `${ROOT}/rooms/${this.code}/snap`), msg);
      return;
    }
    if (msg.t === 'goal') update(this.roomRef, { score: msg.score });
    push(ref(db!, `${ROOT}/rooms/${this.code}/toGuest`), { m: data, ts: serverTimestamp() });
  }

  /** Elo, computed by the host (the match authority) and written for both players. */
  private book: RatingBook = {
    record: (w, l) => {
      const rw = this.ratings.get(w) ?? 1000, rl = this.ratings.get(l) ?? 1000;
      const delta = Math.round(32 * (1 - 1 / (1 + 10 ** ((rl - rw) / 400))));
      const nw = rw + delta, nl = rl - delta;
      this.ratings.set(w, nw); this.ratings.set(l, nl);
      const info = (id: string) => this.room?.slots.find((s) => s?.info.id === id)?.info;
      const write = (id: string, rating: number, won: boolean) => {
        const i = info(id);
        runTransaction(ref(db!, `${ROOT}/players/${id}`), (cur: Record<string, number | string> | null) => ({
          name: i?.name ?? cur?.name ?? tr('Player'), avatar: i?.avatar ?? cur?.avatar ?? 'a1', rating,
          wins: Number(cur?.wins ?? 0) + (won ? 1 : 0), losses: Number(cur?.losses ?? 0) + (won ? 0 : 1),
        })).catch(() => {});
      };
      write(w, nw, true); write(l, nl, false);
      push(ref(db!, `${ROOT}/matches`), { w, l, ts: serverTimestamp() }).catch(() => {});
      return [nw, nl];
    },
  };

  // ------------------------------------------------------------ guest
  private async joinRoom(code: string, isRejoin = false) {
    if (!isRejoin) this.leave();
    const { db } = fb();
    const roomSnap = await get(ref(db, `${ROOT}/rooms/${code}`));
    if (!roomSnap.exists()) {
      this.clearSaved();
      if (!isRejoin) this.emit({ t: 'error', code: 'room-not-found', msg: tr('No room with that code.') });
      return;
    }
    if (roomSnap.child('nearby').val() === true) {
      this.emit({ t: 'error', code: 'bad-request', msg: tr('That’s a Nearby code. Open Multiplayer → Nearby to join it.') });
      return;
    }
    this.variant = roomSnap.child('variant').val() === 'split' ? 'split' : '';
    if (roomSnap.child('host/uid').val() === this.uid || roomSnap.child('host/id').val() === this.uid) {
      this.emit({ t: 'error', code: 'bad-request', msg: tr('That’s your own room code.') });
      return;
    }
    const res = await runTransaction(ref(db, `${ROOT}/rooms/${code}/guest`), (cur: PlayerInfo | null) =>
      !cur ? { ...this.me!, uid: this.uid, connected: true } : cur.id === this.uid ? { ...cur, connected: true } : undefined);
    if (!res.committed) { this.emit({ t: 'error', code: 'room-full', msg: tr('That room is already full.') }); return; }
    this.role = 'guest';
    this.code = code;
    this.roomRef = ref(db, `${ROOT}/rooms/${code}`);
    this.save({ code, role: 'guest' });
    onDisconnect(ref(db, `${ROOT}/rooms/${code}/guest/connected`)).set(false);

    this.subs.push(onValue(ref(db, `${ROOT}/rooms/${code}/snap`), (s) => {
      const v = s.val();
      if (v) this.emit(v as ServerMsg);
    }));
    this.listenAfterLast(`${ROOT}/rooms/${code}/toGuest`, (m: { m: string }) => this.emit(JSON.parse(m.m)));
    this.subs.push(onValue(ref(db, `${ROOT}/rooms/${code}/host/connected`), (s) => {
      const up = s.val() !== false;
      clearTimeout(this.hostGoneTimer);
      if (!up) {
        const until = Date.now() + GRACE_MS;
        this.emit({ t: 'paused', who: 0, until });
        this.hostGoneTimer = window.setTimeout(() => {
          // Host never came back: the guest wins by forfeit (not rated).
          this.emit({ t: 'over', winner: 1, score: [0, 0], duration: 0, ratings: [0, 0], reason: 'forfeit' });
          this.leave();
        }, GRACE_MS);
      }
    }));
    this.subs.push(onValue(this.roomRef, (s) => {
      if (!s.exists() && this.role === 'guest') this.emit({ t: 'left', side: 0 });
    }));
  }

  private queueInput(x: number, y: number) {
    this.pendingInput = [Math.round(x), Math.round(y)];
    if (this.inputTimer) return;
    this.inputTimer = window.setTimeout(() => {
      this.inputTimer = 0;
      if (this.pendingInput && this.code) set(ref(db!, `${ROOT}/rooms/${this.code}/in`), this.pendingInput);
      this.pendingInput = null;
    }, 25);
  }

  // ------------------------------------------------------------ matchmaking
  private async quick() {
    this.leave();
    this.variant = '';
    this.powerups = false; // quick match is always classic rules
    const { db } = fb();
    const myCode = await this.createRoom(DEFAULT_WIN_SCORE, true);
    if (!myCode) return;
    let claimed = '';
    const res = await runTransaction(ref(db, `${ROOT}/queue`), (cur: { code: string; uid: string; ts: number } | null) => {
      claimed = '';
      if (cur && cur.uid !== this.uid && Date.now() - cur.ts < QUEUE_TTL) { claimed = cur.code; return null; }
      return { code: myCode, uid: this.uid, ts: Date.now() };
    });
    if (!res.committed) return;
    if (claimed) {
      // Someone was waiting: drop my room and join theirs.
      await this.closeRoom();
      await this.joinRoom(claimed);
    } else {
      this.queuedCode = myCode;
      this.emit({ t: 'queued', size: 1 });
    }
  }

  private clearQueue(code: string) {
    this.queuedCode = '';
    runTransaction(ref(db!, `${ROOT}/queue`), (cur: { code: string } | null) => (cur?.code === code ? null : cur)).catch(() => {});
  }

  // ------------------------------------------------------------ lifecycle
  private async rejoin(s: Saved) {
    const { db } = fb();
    if (s.role === 'guest') return this.joinRoom(s.code, true);
    const snap = await get(ref(db, `${ROOT}/rooms/${s.code}`));
    const v = snap.val();
    if (!v || (v.host?.id !== this.uid)) { this.clearSaved(); return; }
    await set(ref(db, `${ROOT}/rooms/${s.code}/host/connected`), true);
    this.variant = v.variant === 'split' ? 'split' : '';
    this.becomeHost(s.code, v.winScore ?? DEFAULT_WIN_SCORE, v.score, v.powerups === true);
  }

  private leave() {
    clearTimeout(this.hostGoneTimer);
    if (this.queuedCode) this.clearQueue(this.queuedCode);
    if (this.role === 'host') {
      this.room?.leave(this.hostSock);
      this.room?.close();
      this.closeRoom();
    } else if (this.role === 'guest' && this.code) {
      const { db } = fb();
      const code = this.code;
      push(ref(db, `${ROOT}/rooms/${code}/toHost`), { t: 'leave' })
        .then(() => remove(ref(db, `${ROOT}/rooms/${code}/guest`))).catch(() => {});
      onDisconnect(ref(db, `${ROOT}/rooms/${code}/guest/connected`)).cancel();
    }
    this.subs.forEach((u) => u());
    this.subs = [];
    this.role = null;
    this.room = null;
    this.roomRef = null;
    this.code = '';
    this.inRoom = false;
    this.clearSaved();
  }

  private async closeRoom() {
    const code = this.code;
    if (!code) return;
    const { db } = fb();
    this.subs.forEach((u) => u());
    this.subs = [];
    this.room?.close();
    this.room = null;
    this.role = null;
    this.code = '';
    onDisconnect(ref(db, `${ROOT}/rooms/${code}/host/connected`)).cancel();
    // Give the guest a moment to receive the final messages before deleting.
    setTimeout(() => remove(ref(db, `${ROOT}/rooms/${code}`)).catch(() => {}), 2500);
  }

  /** Subscribe to new children only (ignores history from before we attached). */
  private listenAfterLast<T>(path: string, fn: (v: T) => void) {
    const r = ref(db!, path);
    let cancelled = false;
    get(query(r, orderByKey(), limitToLast(1))).then((last) => {
      if (cancelled) return;
      let lastKey: string | null = null;
      last.forEach((c) => { lastKey = c.key; });
      const q = lastKey ? query(r, orderByKey(), startAfter(lastKey)) : query(r, orderByKey());
      const un = onChildAdded(q, (c) => fn(c.val() as T));
      this.subs.push(un);
    });
    this.subs.push(() => { cancelled = true; });
  }

  private save(s: Saved) {
    sessionStorage.setItem('ns-fbroom', JSON.stringify(s));
    sessionStorage.setItem('ns-resume', s.code);
  }
  private saved(): Saved | null {
    try { return JSON.parse(sessionStorage.getItem('ns-fbroom') ?? 'null'); } catch { return null; }
  }
  private clearSaved() {
    sessionStorage.removeItem('ns-fbroom');
    sessionStorage.removeItem('ns-resume');
  }
}

export async function fbLeaderboard(period: 'all' | 'week' | 'month', sort: 'rating' | 'winrate', ids?: string[]): Promise<LeaderboardRow[]> {
  const { db } = fb();
  const players = (await get(query(ref(db, `${ROOT}/players`), orderByChild('rating'), limitToLast(300)))).val() as
    Record<string, { name: string; avatar: string; rating: number; wins?: number; losses?: number }> | null ?? {};
  const since = period === 'week' ? Date.now() - 7 * 864e5 : period === 'month' ? Date.now() - 30 * 864e5 : 0;
  const tally: Record<string, { w: number; l: number }> = {};
  if (since) {
    const ms = (await get(query(ref(db, `${ROOT}/matches`), orderByChild('ts'), startAt(since)))).val() as
      Record<string, { w: string; l: string }> | null ?? {};
    for (const m of Object.values(ms)) {
      (tally[m.w] ??= { w: 0, l: 0 }).w++;
      (tally[m.l] ??= { w: 0, l: 0 }).l++;
    }
  }
  let rows: LeaderboardRow[] = Object.entries(players).map(([id, p]) => {
    const t = since ? tally[id] ?? { w: 0, l: 0 } : { w: p.wins ?? 0, l: p.losses ?? 0 };
    const g = t.w + t.l;
    return { id, name: p.name, avatar: p.avatar, rating: p.rating, wins: t.w, losses: t.l, winRate: g ? t.w / g : 0 };
  }).filter((r) => r.wins + r.losses > 0);
  if (ids) rows = rows.filter((r) => ids.includes(r.id));
  if (sort === 'winrate') rows = rows.filter((r) => r.wins + r.losses >= 3).sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);
  else if (since) rows.sort((a, b) => b.wins - a.wins || b.rating - a.rating);
  else rows.sort((a, b) => b.rating - a.rating);
  return rows.slice(0, 100);
}

export const fbUid = () => (auth?.currentUser?.uid ?? '');
export type { Side };
