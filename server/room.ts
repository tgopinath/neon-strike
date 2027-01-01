// One authoritative match. The server runs the physics; clients only send
// mallet targets. Scores, goals and results are decided here.
import { createWorld, step, resetPuck, resetMallets } from '../shared/physics';
import { PHYS_DT, TABLE_W, TABLE_H } from '../shared/constants';
import type { PhysEvent, Side, World } from '../shared/types';
import { createPowers, powersBefore, powersAfter, powersOnGoal, powersReset, powerSnap, POWER_KINDS, type PowerState } from '../shared/powerups';
import {
  RECONNECT_GRACE_MS, SNAPSHOT_HZ,
  type MatchState, type NetEvent, type PlayerInfo, type ServerMsg,
} from '../shared/protocol';
/** Anything that can turn a result into new ratings (server file store or Firebase). */
export interface RatingBook {
  record(winnerId: string, loserId: string): [number, number];
}

/** Minimal socket surface Room needs, so a browser-hosted room can use fake sockets. */
export interface Sock { readyState: number; send(data: string): void }

export interface Slot {
  info: PlayerInfo;
  ws: Sock | null;
  resume: string;
  rematch: boolean;
}

const EV_CODE = { wall: 0, mallet: 1, goal: 2, portal: 0, gate: 0 } as const;

export class Room {
  slots: [Slot | null, Slot | null] = [null, null];
  world: World = createWorld();
  score: [number, number] = [0, 0];
  state: MatchState = 'waiting';
  tick = 0;
  private acc = 0;
  private last = performance.now();
  private snapAcc = 0;
  private events: NetEvent[] = [];
  private timer: ReturnType<typeof setInterval>;
  private phaseEnd = 0; // countdown / goal / pause deadline
  private countdownN = 0;
  private startedAt = 0;
  private pausedFor = 0;
  closed = false;
  /** In-match power-ups (null = classic rules). */
  readonly pw: PowerState | null;

  constructor(
    readonly code: string,
    readonly winScore: number,
    private lb: RatingBook,
    private onClose: (room: Room) => void,
    readonly isPublic = false,
    readonly powerups = false,
  ) {
    this.pw = powerups ? createPowers() : null;
    this.timer = setInterval(() => this.loop(), 1000 / 120);
  }

  // ---------- membership ----------
  add(slot: Slot): Side | null {
    const side = this.slots[0] === null ? 0 : this.slots[1] === null ? 1 : null;
    if (side === null) return null;
    this.slots[side] = slot;
    this.sendRoom();
    if (this.slots[0] && this.slots[1]) {
      this.broadcast({ t: 'joined', side, player: slot.info });
      this.startCountdown(true);
    }
    return side;
  }

  sideOf(ws: Sock): Side | null {
    if (this.slots[0]?.ws === ws) return 0;
    if (this.slots[1]?.ws === ws) return 1;
    return null;
  }

  reattach(side: Side, ws: Sock) {
    const slot = this.slots[side]!;
    slot.ws = ws;
    slot.info.connected = true;
    this.sendRoom();
    if (this.state === 'paused' && this.slots.every((s) => s?.ws)) {
      this.pausedFor += Date.now() - (this.phaseEnd - RECONNECT_GRACE_MS);
      this.broadcast({ t: 'resumed' });
      this.startCountdown(false);
    }
  }

  disconnect(ws: Sock) {
    const side = this.sideOf(ws);
    if (side === null) return;
    const slot = this.slots[side]!;
    slot.ws = null;
    slot.info.connected = false;
    if (this.state === 'waiting' || this.state === 'over') {
      // No match in progress: free the seat after the grace window.
      setTimeout(() => {
        if (!slot.ws && this.slots[side] === slot) this.removeSlot(side);
      }, this.state === 'over' ? 5000 : RECONNECT_GRACE_MS);
      return;
    }
    this.state = 'paused';
    this.world.puckActive = false;
    this.phaseEnd = Date.now() + RECONNECT_GRACE_MS;
    this.broadcast({ t: 'paused', who: side, until: this.phaseEnd });
  }

  leave(ws: Sock) {
    const side = this.sideOf(ws);
    if (side === null) return;
    if (this.state !== 'waiting' && this.state !== 'over' && this.slots[1 - side]) {
      this.finish((1 - side) as Side, 'forfeit');
    }
    this.removeSlot(side);
  }

  private removeSlot(side: Side) {
    this.slots[side] = null;
    this.broadcast({ t: 'left', side });
    if (!this.slots[0] && !this.slots[1]) this.close();
    else if (this.state !== 'over') { this.state = 'waiting'; this.world.puckActive = false; this.sendRoom(); }
  }

  input(ws: Sock, x: number, y: number) {
    const side = this.sideOf(ws);
    if (side === null || !Number.isFinite(x) || !Number.isFinite(y)) return;
    // Clients always see themselves at the bottom; flip the top player.
    const m = this.world.mallets[side];
    if (side === 1) { x = TABLE_W - x; y = TABLE_H - y; }
    m.tx = Math.max(-100, Math.min(TABLE_W + 100, x));
    m.ty = Math.max(-100, Math.min(TABLE_H + 100, y));
  }

  rematch(ws: Sock) {
    const side = this.sideOf(ws);
    if (side === null || this.state !== 'over') return;
    this.slots[side]!.rematch = true;
    this.broadcast({ t: 'rematch', side });
    if (this.slots[0]?.rematch && this.slots[1]?.rematch) {
      this.slots.forEach((s) => s && (s.rematch = false));
      this.score = [0, 0];
      this.startCountdown(true);
    }
  }

  // ---------- match flow ----------
  private startCountdown(fresh: boolean) {
    if (fresh) {
      this.score = [0, 0];
      this.startedAt = Date.now();
      this.pausedFor = 0;
      if (this.pw) powersReset(this.world, this.pw);
      resetMallets(this.world);
      resetPuck(this.world);
    }
    this.state = 'countdown';
    this.world.puckActive = false;
    this.countdownN = 3;
    this.phaseEnd = Date.now() + 1000;
    this.broadcast({ t: 'countdown', n: 3 });
    this.sendRoom();
  }

  private finish(winner: Side, reason: 'score' | 'forfeit') {
    this.state = 'over';
    this.world.puckActive = false;
    const w = this.slots[winner], l = this.slots[1 - winner];
    let ratings: [number, number] = [0, 0];
    if (w && l) {
      const [wr, lr] = this.lb.record(w.info.id, l.info.id);
      w.info.rating = wr; l.info.rating = lr;
      ratings = winner === 0 ? [wr, lr] : [lr, wr];
    }
    this.broadcast({
      t: 'over', winner, score: this.score, reason, ratings,
      duration: Math.round((Date.now() - this.startedAt - this.pausedFor) / 1000),
    });
  }

  private loop() {
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.25) dt = 0.25;
    const wall = Date.now();

    if (this.state === 'countdown' && wall >= this.phaseEnd) {
      this.countdownN--;
      if (this.countdownN > 0) {
        this.phaseEnd = wall + 1000;
        this.broadcast({ t: 'countdown', n: this.countdownN });
      } else {
        this.broadcast({ t: 'countdown', n: 0 });
        this.state = 'playing';
        this.world.puckActive = true;
      }
    } else if (this.state === 'goal' && wall >= this.phaseEnd) {
      resetPuck(this.world);
      this.startCountdown(false);
    } else if (this.state === 'paused' && wall >= this.phaseEnd) {
      const present = this.slots.findIndex((s) => s?.ws);
      if (present === -1) { this.close(); return; }
      this.finish(present as Side, 'forfeit');
    }

    this.acc += dt;
    const ev: PhysEvent[] = [];
    while (this.acc >= PHYS_DT) {
      if (this.pw) {
        powersBefore(this.world, this.pw, PHYS_DT);
        const stepEv: PhysEvent[] = [];
        step(this.world, PHYS_DT, stepEv);
        for (const pe of powersAfter(this.world, this.pw, PHYS_DT, stepEv)) {
          if (pe.t === 'pick') this.events.push([3, pe.side, POWER_KINDS.indexOf(pe.kind), Math.round(pe.x), Math.round(pe.y)]);
        }
        ev.push(...stepEv);
      } else step(this.world, PHYS_DT, ev);
      this.acc -= PHYS_DT;
      this.tick++;
    }
    for (const e of ev) {
      this.events.push([EV_CODE[e.type], e.side ?? -1, +e.intensity.toFixed(2), Math.round(e.x), Math.round(e.y)]);
      if (e.type === 'goal' && this.state === 'playing') this.onGoal(e.side as Side);
    }

    this.snapAcc += dt;
    if (this.snapAcc >= 1 / SNAPSHOT_HZ) {
      this.snapAcc = 0;
      this.snapshot();
    }
  }

  private onGoal(side: Side) {
    if (this.pw) powersOnGoal(this.world, this.pw);
    this.score[side]++;
    this.broadcast({ t: 'goal', side, score: this.score });
    if (this.score[side] >= this.winScore) {
      this.snapshot();
      this.finish(side, 'score');
    } else {
      this.state = 'goal';
      this.phaseEnd = Date.now() + 1600;
    }
  }

  private snapshot() {
    const { puck: p, mallets: [a, b] } = this.world;
    const r = (n: number) => Math.round(n * 10) / 10;
    const msg: ServerMsg = {
      t: 'snap', tick: this.tick, st: this.state,
      p: [r(p.x), r(p.y), Math.round(p.vx), Math.round(p.vy)],
      m: [r(a.x), r(a.y), r(b.x), r(b.y)],
      s: this.score,
    };
    if (this.pw) {
      msg.pw = powerSnap(this.pw);
      const xp = this.world.extraPucks;
      if (xp?.length) msg.xp = xp.flatMap((q) => [r(q.x), r(q.y)]);
    }
    if (this.events.length) { msg.ev = this.events; this.events = []; }
    this.broadcast(msg);
  }

  sendRoom() {
    for (const side of [0, 1] as Side[]) {
      const s = this.slots[side];
      if (!s?.ws) continue;
      send(s.ws, {
        t: 'room', code: this.code, you: side, winScore: this.winScore, state: this.state,
        ...(this.powerups ? { powerups: true } : {}),
        players: this.slots.map((x) => (x ? x.info : null)),
      });
    }
  }

  broadcast(msg: ServerMsg) {
    const data = JSON.stringify(msg);
    for (const s of this.slots) if (s?.ws && s.ws.readyState === 1) s.ws.send(data);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.onClose(this);
  }
}

export function send(ws: Sock, msg: ServerMsg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
