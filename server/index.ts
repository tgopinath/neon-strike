// NEON STRIKE multiplayer server.
// - WebSocket at /ws: rooms, room codes, quick-match queue, reconnect tokens
// - HTTP GET /api/leaderboard: ratings from server-validated matches
// - Serves the built client from ./dist when present (single-host deploy)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { Room, send, type Slot } from './room';
import { Leaderboard } from './leaderboard';
import { PROTOCOL_VERSION, type ClientMsg } from '../shared/protocol';
import { WIN_SCORES, DEFAULT_WIN_SCORE } from '../shared/constants';

const PORT = Number(process.env.PORT ?? 8787);
const DIST = join(process.cwd(), 'dist');
const lb = new Leaderboard(join(process.cwd(), 'data', 'leaderboard.json'));

const rooms = new Map<string, Room>();
/** resume token -> where that player sits */
const seats = new Map<string, { room: Room; side: 0 | 1 }>();
const queue: { ws: WebSocket; slot: Slot }[] = [];
const clients = new Map<WebSocket, { slot: Slot | null; room: Room | null }>();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (url.pathname === '/health') {
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, queue: queue.length }));
    return;
  }
  if (url.pathname === '/api/leaderboard') {
    const period = (['all', 'week', 'month'] as const).find((p) => p === url.searchParams.get('period')) ?? 'all';
    const sort = url.searchParams.get('sort') === 'winrate' ? 'winrate' : 'rating';
    const ids = url.searchParams.get('ids')?.split(',').filter(Boolean).slice(0, 200);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(lb.query(period, sort, ids)));
    return;
  }
  // Static client (production).
  try {
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(DIST, path);
    const s = await stat(file).catch(() => null);
    if (!s || s.isDirectory()) file = join(DIST, 'index.html');
    const body = await readFile(file);
    res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('NEON STRIKE server running. Build the client with `npm run build` to serve it here.');
  }
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });

function code() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  do {
    c = Array.from(randomBytes(5), (b) => chars[b % chars.length]).join('');
  } while (rooms.has(c));
  return c;
}

function makeRoom(winScore: number, isPublic = false, powerups = false) {
  const room = new Room(code(), winScore, lb, (r) => {
    rooms.delete(r.code);
    for (const [tok, seat] of seats) if (seat.room === r) seats.delete(tok);
  }, isPublic, powerups);
  rooms.set(room.code, room);
  return room;
}

function seat(ws: WebSocket, room: Room, slot: Slot) {
  const side = room.add(slot);
  if (side === null) {
    send(ws, { t: 'error', code: 'room-full', msg: 'That room is already full.' });
    return;
  }
  seats.set(slot.resume, { room, side });
  clients.get(ws)!.room = room;
}

function leaveCurrent(ws: WebSocket) {
  const c = clients.get(ws);
  const qi = queue.findIndex((q) => q.ws === ws);
  if (qi >= 0) queue.splice(qi, 1);
  if (c?.room) {
    if (c.slot) seats.delete(c.slot.resume);
    c.room.leave(ws);
    c.room = null;
  }
}

wss.on('connection', (ws) => {
  clients.set(ws, { slot: null, room: null });
  let alive = true;
  ws.on('pong', () => (alive = true));
  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 10000);

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    const c = clients.get(ws)!;

    if (msg.t === 'hello') {
      if (msg.v !== PROTOCOL_VERSION) {
        send(ws, { t: 'error', code: 'version', msg: 'Please refresh — the game was updated.' });
        return;
      }
      const name = String(msg.name ?? 'Player').slice(0, 16) || 'Player';
      const avatar = String(msg.avatar ?? 'a1').slice(0, 12);
      const id = String(msg.playerId ?? '').slice(0, 64) || randomBytes(8).toString('hex');
      lb.touch(id, name, avatar);
      // Reconnect into an existing seat?
      const prior = msg.resume ? seats.get(msg.resume) : undefined;
      if (prior && !prior.room.closed && prior.room.slots[prior.side]?.resume === msg.resume) {
        const slot = prior.room.slots[prior.side]!;
        c.slot = slot; c.room = prior.room;
        const old = slot.ws as WebSocket | null;
        if (old && old !== ws) { clients.get(old) && (clients.get(old)!.room = null); old.terminate(); }
        send(ws, { t: 'welcome', resume: slot.resume });
        prior.room.reattach(prior.side, ws);
        return;
      }
      const resume = randomBytes(12).toString('hex');
      c.slot = { info: { id, name, avatar, rating: lb.rating(id), connected: true }, ws, resume, rematch: false };
      send(ws, { t: 'welcome', resume });
      return;
    }

    if (!c.slot) return; // must say hello first

    switch (msg.t) {
      case 'ping': send(ws, { t: 'pong', ts: msg.ts }); break;
      case 'input': c.room?.input(ws, msg.x, msg.y); break;
      case 'rematch': c.room?.rematch(ws); break;
      case 'leave': case 'cancelQuick': leaveCurrent(ws); break;
      case 'create': {
        leaveCurrent(ws);
        const ws_ = (WIN_SCORES as readonly number[]).includes(msg.winScore) ? msg.winScore : DEFAULT_WIN_SCORE;
        const room = makeRoom(ws_, false, msg.powerups === true);
        c.slot.ws = ws; c.slot.info.connected = true;
        seat(ws, room, c.slot);
        break;
      }
      case 'join': {
        const room = rooms.get(String(msg.code ?? '').toUpperCase().trim());
        if (!room || room.closed) { send(ws, { t: 'error', code: 'room-not-found', msg: 'No room with that code.' }); break; }
        if (room.slots[0] && room.slots[1]) { send(ws, { t: 'error', code: 'room-full', msg: 'That room is already full.' }); break; }
        leaveCurrent(ws);
        c.slot.ws = ws; c.slot.info.connected = true;
        seat(ws, room, c.slot);
        break;
      }
      case 'quick': {
        leaveCurrent(ws);
        c.slot.ws = ws; c.slot.info.connected = true;
        const other = queue.shift();
        if (other && other.ws.readyState === 1 && other.ws !== ws) {
          const room = makeRoom(DEFAULT_WIN_SCORE, true);
          seat(other.ws, room, other.slot);
          seat(ws, room, c.slot);
        } else {
          queue.push({ ws, slot: c.slot });
          send(ws, { t: 'queued', size: queue.length });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    clearInterval(hb);
    const c = clients.get(ws);
    const qi = queue.findIndex((q) => q.ws === ws);
    if (qi >= 0) queue.splice(qi, 1);
    if (c?.room && c.slot?.ws === ws) c.room.disconnect(ws);
    clients.delete(ws);
  });
});

http.listen(PORT, () => {
  console.log(`NEON STRIKE server on http://localhost:${PORT}  (ws path /ws)`);
});

process.on('SIGINT', () => { lb.flush(); process.exit(0); });
process.on('SIGTERM', () => { lb.flush(); process.exit(0); });
