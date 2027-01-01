// Nearby play: two phones linked directly with WebRTC data channels.
//
// A web page can't open raw LAN sockets or use Bluetooth/Wi-Fi Direct, so the
// closest a browser game gets to "local Wi-Fi multiplayer" is a WebRTC
// peer-to-peer link. Phones on the same Wi-Fi connect over their LAN (host
// ICE candidates), so frames go phone-to-phone without a server in between;
// on different networks STUN usually still finds a direct path. There is no
// TURN relay: if no direct path exists the link fails and the player is told
// to use normal Online play.
//
// Handshake (one-off, a few hundred bytes) goes through the game's existing
// Firebase Realtime Database room node, so no rule change is needed:
//   neonStrike/rooms/{code}            { host, nearby: true, winScore, powerups, created }
//   neonStrike/rooms/{code}/guest      guest player (claimed by transaction)
//   neonStrike/rooms/{code}/rtc/offer  host SDP (with all ICE candidates)
//   neonStrike/rooms/{code}/rtc/answer guest SDP
// The node is deleted once the phones are linked. After that nothing touches
// the internet: the host phone runs the authoritative match (server/room.ts,
// the same engine as online play) and streams snapshots over the data channel.
import { ref, set, get, onValue, runTransaction, remove, onDisconnect, type Unsubscribe } from 'firebase/database';
import { Room, type Sock, type RatingBook } from '../../server/room';
import { WIN_SCORES, DEFAULT_WIN_SCORE } from '../../shared/constants';
import type { ClientMsg, ServerMsg, PlayerInfo } from '../../shared/protocol';
import { profile } from '../progression/profile';
import { fbReady } from './fbnet';
import type { Net, NetStatus } from './client';
import { tr } from '../core/text';

const ROOT = 'neonStrike/rooms';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ICE: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
const LINK_TIMEOUT = 25000;

export type LinkKind = 'lan' | 'internet' | 'unknown';
export type NearbyPhase = 'idle' | 'waiting' | 'linking' | 'linked' | 'failed';

/** Pure helpers, exported for tests. */
export const nearbyCode = (bytes: Uint8Array) => Array.from(bytes.slice(0, 5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
export const isNearbyCode = (c: string) => /^[A-Z2-9]{5}$/.test(c) && [...c].every((ch) => CODE_CHARS.includes(ch));
/** 'lan' when the chosen local candidate is a host address (same network). */
export function linkKindFrom(localType: string | undefined, remoteType: string | undefined): LinkKind {
  if (!localType || !remoteType) return 'unknown';
  return localType === 'host' && remoteType === 'host' ? 'lan' : 'internet';
}

/** Resolves when ICE gathering finishes (or after `ms`, with what we have). */
function gathered(pc: RTCPeerConnection, ms = 3000) {
  return new Promise<void>((res) => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

export class P2pNet implements Net {
  status: NetStatus = 'idle';
  rtt = 0;
  inRoom = false;
  /** LAN snapshots arrive fast and evenly: a small interpolation buffer is enough. */
  readonly interpDelay: number = 60;
  phase: NearbyPhase = 'idle';
  link: LinkKind = 'unknown';
  code = '';
  role: 'host' | 'guest' | null = null;

  private hs = new Set<(m: ServerMsg) => void>();
  private ss = new Set<(s: NetStatus) => void>();
  private ps = new Set<(p: NearbyPhase) => void>();
  private pc: RTCPeerConnection | null = null;
  private ctl: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private room: Room | null = null;
  private subs: Unsubscribe[] = [];
  private me: PlayerInfo | null = null;
  private uid = '';
  private pingTimer = 0;
  private linkTimer = 0;
  private guestInfo: PlayerInfo | null = null;
  private winScore = DEFAULT_WIN_SCORE;
  private powerups = false;

  on(fn: (m: ServerMsg) => void) { this.hs.add(fn); return () => this.hs.delete(fn); }
  onStatus(fn: (s: NetStatus) => void) { this.ss.add(fn); return () => this.ss.delete(fn); }
  onPhase(fn: (p: NearbyPhase) => void) { this.ps.add(fn); return () => this.ps.delete(fn); }
  private emit(m: ServerMsg) {
    if (m.t === 'room') { this.inRoom = true; m = { ...m, variant: 'nearby' }; }
    this.hs.forEach((h) => h(m));
  }
  private setStatus(s: NetStatus) { this.status = s; this.ss.forEach((f) => f(s)); }
  private setPhase(p: NearbyPhase) { this.phase = p; this.ps.forEach((f) => f(p)); }

  async connect() {
    if (this.status === 'open') return;
    this.setStatus('connecting');
    try {
      const { uid } = await fbReady();
      this.uid = uid;
      const p = profile.value;
      this.me = { id: uid, name: p.name, avatar: p.avatar, rating: p.rating, connected: true };
      this.setStatus('open');
    } catch (e) {
      this.setStatus('closed');
      throw e;
    }
  }

  // ------------------------------------------------------------ host
  async host(winScore: number, powerups: boolean): Promise<string> {
    await this.connect();
    const { db } = await fbReady();
    this.role = 'host';
    this.winScore = WIN_SCORES.includes(winScore as never) ? winScore : DEFAULT_WIN_SCORE;
    this.powerups = powerups;
    let code = '';
    for (let i = 0; i < 6 && !code; i++) {
      const c = nearbyCode(crypto.getRandomValues(new Uint8Array(5)));
      const res = await runTransaction(ref(db, `${ROOT}/${c}`), (cur) => (cur ? undefined : {
        host: { ...this.me!, uid: this.uid }, nearby: true, winScore: this.winScore, powerups, created: Date.now(),
      }));
      if (res.committed) code = c;
    }
    if (!code) throw new Error('no-code');
    this.code = code;
    onDisconnect(ref(db, `${ROOT}/${code}`)).remove();

    const pc = this.newPc();
    this.ctl = pc.createDataChannel('ctl', { ordered: true });
    this.fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
    this.wire(this.ctl); this.wire(this.fast);
    this.ctl.onopen = () => this.linked();
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    await set(ref(db, `${ROOT}/${code}/rtc/offer`), JSON.stringify(pc.localDescription));
    this.setPhase('waiting');

    this.subs.push(onValue(ref(db, `${ROOT}/${code}/guest`), (s) => {
      const g = s.val() as (PlayerInfo & { uid?: string }) | null;
      if (g && !this.guestInfo) {
        this.guestInfo = { id: g.id, name: g.name, avatar: g.avatar, rating: g.rating ?? 1000, connected: true };
        this.setPhase('linking');
        this.armTimeout();
      }
    }));
    this.subs.push(onValue(ref(db, `${ROOT}/${code}/rtc/answer`), async (s) => {
      const v = s.val() as string | null;
      if (!v || pc.remoteDescription) return;
      try { await pc.setRemoteDescription(JSON.parse(v)); } catch { this.fail(); }
    }));
    return code;
  }

  // ------------------------------------------------------------ guest
  async join(code: string) {
    await this.connect();
    const { db } = await fbReady();
    code = code.toUpperCase().trim();
    const snap = await get(ref(db, `${ROOT}/${code}`));
    const v = snap.val() as { nearby?: boolean; host?: { uid?: string } } | null;
    if (!v || !v.nearby) { this.emit({ t: 'error', code: 'room-not-found', msg: tr('No nearby game with that code.') }); return false; }
    if (v.host?.uid === this.uid) { this.emit({ t: 'error', code: 'bad-request', msg: tr('That’s your own code.') }); return false; }
    const res = await runTransaction(ref(db, `${ROOT}/${code}/guest`), (cur: PlayerInfo | null) =>
      (!cur ? { ...this.me!, uid: this.uid, connected: true } : undefined));
    if (!res.committed) { this.emit({ t: 'error', code: 'room-full', msg: tr('That game already has two players.') }); return false; }
    this.role = 'guest';
    this.code = code;
    this.setPhase('linking');
    this.armTimeout();
    const pc = this.newPc();
    pc.ondatachannel = (e) => {
      const ch = e.channel;
      if (ch.label === 'ctl') { this.ctl = ch; ch.onopen = () => this.linked(); }
      else this.fast = ch;
      this.wire(ch);
    };
    const un = onValue(ref(db, `${ROOT}/${code}/rtc/offer`), async (s) => {
      const offer = s.val() as string | null;
      if (!offer || pc.remoteDescription) return;
      try {
        await pc.setRemoteDescription(JSON.parse(offer));
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        await set(ref(db, `${ROOT}/${code}/rtc/answer`), JSON.stringify(pc.localDescription));
      } catch { this.fail(); }
    });
    this.subs.push(un);
    return true;
  }

  // ------------------------------------------------------------ link
  private newPc() {
    const pc = new RTCPeerConnection(ICE);
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || (st === 'disconnected' && this.phase !== 'linked')) this.fail();
      else if (st === 'disconnected' || st === 'closed') this.lost();
    };
    return pc;
  }

  private armTimeout() {
    clearTimeout(this.linkTimer);
    this.linkTimer = window.setTimeout(() => { if (this.phase !== 'linked') this.fail(); }, LINK_TIMEOUT);
  }

  private async linked() {
    if (this.phase === 'linked') return;
    clearTimeout(this.linkTimer);
    this.setPhase('linked');
    this.subs.forEach((u) => u());
    this.subs = [];
    // The handshake is done: drop the signalling node (host owns it).
    if (this.role === 'host') {
      const { db } = await fbReady();
      const code = this.code;
      onDisconnect(ref(db, `${ROOT}/${code}`)).cancel();
      setTimeout(() => remove(ref(db, `${ROOT}/${code}`)).catch(() => {}), 1500);
      this.startRoom();
    }
    this.pingTimer = window.setInterval(() => this.sendCtl({ t: 'ping', ts: performance.now() }), 2000);
    this.detectLink();
  }

  private async detectLink() {
    try {
      const stats = await this.pc!.getStats();
      let pair: RTCIceCandidatePairStats | undefined;
      stats.forEach((r) => {
        if (r.type === 'transport' && (r as RTCTransportStats).selectedCandidatePairId) pair = stats.get((r as RTCTransportStats).selectedCandidatePairId!);
      });
      if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && (r as RTCIceCandidatePairStats).nominated && (r as RTCIceCandidatePairStats).state === 'succeeded') pair = r as RTCIceCandidatePairStats; });
      const lt = pair ? stats.get(pair.localCandidateId)?.candidateType : undefined;
      const rt = pair ? stats.get(pair.remoteCandidateId)?.candidateType : undefined;
      this.link = linkKindFrom(lt, rt);
      this.setPhase('linked');
    } catch { /* stats are optional */ }
  }

  private fail() {
    if (this.phase === 'failed') return;
    clearTimeout(this.linkTimer);
    this.setPhase('failed');
    this.teardown();
  }

  /** Link dropped mid-match: the host pauses the room (20 s grace), the guest waits for the host. */
  private lost() {
    if (this.role === 'host') this.room?.disconnect(this.guestSock);
    else {
      this.emit({ t: 'paused', who: 0, until: Date.now() + 20000 });
      // The host phone is gone for good after the grace window: the guest wins by forfeit.
      window.setTimeout(() => {
        if (this.pc?.connectionState === 'connected') return;
        this.emit({ t: 'over', winner: 1, score: [0, 0], duration: 0, ratings: [0, 0], reason: 'forfeit' });
      }, 20000);
    }
    this.setStatus('reconnecting');
  }

  private wire(ch: RTCDataChannel) {
    ch.onmessage = (e) => {
      let m: { t: string; [k: string]: unknown };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.t === 'ping') { this.sendCtl({ t: 'pong', ts: m.ts as number }); return; }
      if (m.t === 'pong') { this.rtt = Math.round(performance.now() - (m.ts as number)); return; }
      if (this.role === 'host') {
        const cm = m as unknown as ClientMsg;
        if (cm.t === 'input') this.room?.input(this.guestSock, cm.x, cm.y);
        else if (cm.t === 'rematch') this.room?.rematch(this.guestSock);
        else if (cm.t === 'leave') { this.room?.leave(this.guestSock); }
      } else this.emit(m as unknown as ServerMsg);
    };
  }

  private sendCtl(m: unknown) { if (this.ctl?.readyState === 'open') this.ctl.send(JSON.stringify(m)); }
  private sendFast(m: unknown) {
    if (this.fast?.readyState === 'open') this.fast.send(JSON.stringify(m));
    else this.sendCtl(m);
  }

  // ------------------------------------------------------------ host match
  private hostSock: Sock = { readyState: 1, send: (d) => this.emit(JSON.parse(d)) };
  private guestSock: Sock = {
    readyState: 1,
    send: (d) => {
      const m = JSON.parse(d) as ServerMsg;
      // Plain snapshots may drop (the next one replaces them); everything else is reliable.
      if (m.t === 'snap' && !m.ev) this.sendFast(m); else this.sendCtl(m);
    },
  };
  /** Nearby matches are friendly: ratings don't change. */
  private book: RatingBook = { record: (w, l) => [this.ratingOf(w), this.ratingOf(l)] };
  private ratingOf(id: string) { return id === this.me?.id ? this.me.rating : this.guestInfo?.rating ?? 1000; }

  private startRoom() {
    const room = new Room(this.code, this.winScore, this.book, () => { if (this.room === room) this.room = null; }, false, this.powerups);
    this.room = room;
    room.add({ info: { ...this.me! }, ws: this.hostSock, resume: 'host', rematch: false });
    room.add({ info: { ...this.guestInfo! }, ws: this.guestSock, resume: 'guest', rematch: false });
  }

  send(m: ClientMsg) {
    if (this.role === 'host') {
      if (m.t === 'input') this.room?.input(this.hostSock, m.x, m.y);
      else if (m.t === 'rematch') this.room?.rematch(this.hostSock);
      else if (m.t === 'leave') this.disconnect();
    } else if (this.role === 'guest') {
      if (m.t === 'input') this.sendFast(m);
      else if (m.t === 'rematch' || m.t === 'leave') this.sendCtl(m);
    }
  }

  disconnect() {
    if (this.role === 'guest') this.sendCtl({ t: 'leave' });
    if (this.role === 'host') this.room?.leave(this.hostSock);
    this.teardown();
    this.setStatus('idle');
  }

  private teardown() {
    clearInterval(this.pingTimer);
    clearTimeout(this.linkTimer);
    this.subs.forEach((u) => u());
    this.subs = [];
    this.room?.close();
    this.room = null;
    const pc = this.pc;
    this.pc = null;
    setTimeout(() => { try { this.ctl?.close(); this.fast?.close(); pc?.close(); } catch { /* closed */ } }, 300);
    if (this.role === 'host' && this.code && this.phase !== 'linked') {
      fbReady().then(({ db }) => remove(ref(db, `${ROOT}/${this.code}`))).catch(() => {});
    }
    this.inRoom = false;
  }
}
