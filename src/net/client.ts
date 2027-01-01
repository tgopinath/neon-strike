// WebSocket client with resume tokens and automatic reconnection.
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg, type LeaderboardRow } from '../../shared/protocol';
import { settings } from '../core/settings';
import { profile } from '../progression/profile';

export type NetStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
type Handler = (m: ServerMsg) => void;

export function serverBase(): string {
  const custom = settings.value.serverUrl.trim() || (import.meta.env.VITE_SERVER_URL as string | undefined) || '';
  if (custom) return custom.replace(/\/+$/, '').replace(/^ws/, 'http');
  // Dev (Vite on 5199) talks to the game server on 8787; in production the
  // server also serves the client, so same origin.
  if (location.port === '5199' || location.port === '4173') return `${location.protocol}//${location.hostname}:8787`;
  return `${location.protocol}//${location.host}`;
}

class WsNet {
  readonly interpDelay: number = 90;
  status: NetStatus = 'idle';
  rtt = 0;
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private statusHandlers = new Set<(s: NetStatus) => void>();
  private resume = sessionStorage.getItem('ns-resume') ?? '';
  private wantOpen = false;
  private retry = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private opened: Promise<void> | null = null;
  inRoom = false;

  on(fn: Handler) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  onStatus(fn: (s: NetStatus) => void) { this.statusHandlers.add(fn); return () => this.statusHandlers.delete(fn); }

  private setStatus(s: NetStatus) {
    this.status = s;
    this.statusHandlers.forEach((f) => f(s));
  }

  connect(): Promise<void> {
    this.wantOpen = true;
    if (this.ws && this.status === 'open') return Promise.resolve();
    if (this.opened) return this.opened;
    this.opened = new Promise((resolve, reject) => {
      this.setStatus(this.retry ? 'reconnecting' : 'connecting');
      let ws: WebSocket;
      try {
        ws = new WebSocket(serverBase().replace(/^http/, 'ws') + '/ws');
      } catch (e) {
        this.opened = null;
        this.setStatus('closed');
        reject(e);
        return;
      }
      this.ws = ws;
      const timeout = window.setTimeout(() => ws.close(), 6000);
      ws.onopen = () => {
        clearTimeout(timeout);
        const p = profile.value;
        this.raw({ t: 'hello', v: PROTOCOL_VERSION, playerId: p.id, name: p.name, avatar: p.avatar, resume: this.resume || undefined });
      };
      ws.onmessage = (ev) => {
        let msg: ServerMsg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === 'welcome') {
          this.resume = msg.resume;
          sessionStorage.setItem('ns-resume', msg.resume);
          this.retry = 0;
          this.setStatus('open');
          this.startPing();
          resolve();
        } else if (msg.t === 'pong') {
          this.rtt = performance.now() - msg.ts;
        }
        if (msg.t === 'room') this.inRoom = true;
        this.handlers.forEach((h) => h(msg));
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        clearInterval(this.pingTimer);
        const wasOpen = this.status === 'open';
        this.ws = null;
        this.opened = null;
        if (!wasOpen && this.retry === 0) reject(new Error('unreachable'));
        if (this.wantOpen && (this.inRoom || this.retry > 0) && this.retry < 12) {
          this.setStatus('reconnecting');
          this.retry++;
          this.retryTimer = window.setTimeout(() => this.connect().catch(() => {}), Math.min(4000, 400 * this.retry));
        } else {
          this.retry = 0;
          this.setStatus('closed');
        }
      };
    });
    return this.opened;
  }

  private startPing() {
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => this.raw({ t: 'ping', ts: performance.now() }), 2000);
  }

  private raw(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  send(m: ClientMsg) { this.raw(m); }

  /** Leave any room and close the socket. */
  disconnect() {
    this.wantOpen = false;
    this.inRoom = false;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.raw({ t: 'leave' });
    this.ws?.close();
    this.ws = null;
    this.opened = null;
    this.retry = 0;
    this.resume = '';
    sessionStorage.removeItem('ns-resume');
    this.setStatus('idle');
  }
}

/** Same surface for both transports; Firebase is used when it's configured. */
export type Net = Pick<WsNet, 'status' | 'rtt' | 'inRoom' | 'interpDelay' | 'on' | 'onStatus' | 'connect' | 'send' | 'disconnect'>;

function hasFirebase() {
  try { return !!JSON.parse((import.meta.env.VITE_FIREBASE_CONFIG as string) || '{}').databaseURL; } catch { return false; }
}
export const usingFirebase = hasFirebase();
const loadFb = () => import('./fbnet');

/** Loads the Firebase SDK only when online play is first used. */
class LazyFbNet implements Net {
  readonly interpDelay: number = 140;
  rtt = 0;
  private impl: import('./fbnet').FbNet | null = null;
  private loading: Promise<import('./fbnet').FbNet> | null = null;
  private hs = new Set<Handler>();
  private ss = new Set<(s: NetStatus) => void>();
  get status(): NetStatus { return this.impl?.status ?? 'idle'; }
  get inRoom() { return this.impl?.inRoom ?? false; }
  on(fn: Handler) { this.hs.add(fn); return () => this.hs.delete(fn); }
  onStatus(fn: (s: NetStatus) => void) { this.ss.add(fn); return () => this.ss.delete(fn); }
  private load() {
    this.loading ??= loadFb().then(({ FbNet }) => {
      const i = new FbNet();
      i.on((m) => this.hs.forEach((h) => h(m)));
      i.onStatus((s) => this.ss.forEach((f) => f(s)));
      this.impl = i;
      return i;
    });
    return this.loading;
  }
  async connect() { return (await this.load()).connect(); }
  send(m: ClientMsg) { this.impl?.send(m); }
  disconnect() { this.impl?.disconnect(); }
}

/**
 * The transport the game uses. Normally the online one (Firebase or the WebSocket
 * server); Nearby play swaps in a WebRTC peer-to-peer link for one session and
 * hands back to the online transport on disconnect.
 */
class SwitchNet implements Net {
  private override: Net | null = null;
  private hs = new Set<Handler>();
  private ss = new Set<(s: NetStatus) => void>();
  constructor(private base: Net) { this.attach(base); }
  private get cur() { return this.override ?? this.base; }
  private attach(n: Net) {
    n.on((m) => { if (this.cur === n) this.hs.forEach((h) => h(m)); });
    n.onStatus((s) => { if (this.cur === n) this.ss.forEach((f) => f(s)); });
  }
  /** Route everything through `n` until it disconnects (null = back to online). */
  use(n: Net | null) {
    if (n && n !== this.override) this.attach(n);
    this.override = n;
  }
  get usingOverride() { return !!this.override; }
  get status() { return this.cur.status; }
  get rtt() { return this.cur.rtt; }
  get inRoom() { return this.cur.inRoom; }
  get interpDelay() { return this.cur.interpDelay; }
  on(fn: Handler) { this.hs.add(fn); return () => this.hs.delete(fn); }
  onStatus(fn: (s: NetStatus) => void) { this.ss.add(fn); return () => this.ss.delete(fn); }
  connect() { return this.cur.connect(); }
  send(m: ClientMsg) { this.cur.send(m); }
  disconnect() {
    const o = this.override;
    if (o) { this.override = null; o.disconnect(); } else this.base.disconnect();
  }
}

export const net = new SwitchNet(usingFirebase ? new LazyFbNet() : new WsNet());

/** The id the online leaderboard knows this player by. */
export async function onlineId(fallback: string) {
  if (!usingFirebase) return fallback;
  return (await loadFb()).fbUid() || fallback;
}

// Reconnect promptly when the device comes back online / app is foregrounded.
window.addEventListener('online', () => { if (net.inRoom && net.status !== 'open') net.connect().catch(() => {}); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && net.inRoom && net.status !== 'open') net.connect().catch(() => {});
});

export async function fetchLeaderboard(period: 'all' | 'week' | 'month', sort: 'rating' | 'winrate', ids?: string[]): Promise<LeaderboardRow[]> {
  if (usingFirebase) return (await loadFb()).fbLeaderboard(period, sort, ids);
  const q = new URLSearchParams({ period, sort });
  if (ids) q.set('ids', ids.join(','));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`${serverBase()}/api/leaderboard?${q}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__net = net;
