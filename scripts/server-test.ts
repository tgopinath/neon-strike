// Unit test of the authoritative Room: goals, win, Elo, rematch, forfeit.
import { Room } from '../server/room';
import { Leaderboard } from '../server/leaderboard';
import type { ServerMsg } from '../shared/protocol';
import { TABLE_W } from '../shared/constants';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function fakeWs(log: ServerMsg[]) {
  return { readyState: 1, send: (d: string) => log.push(JSON.parse(d)), terminate() {} } as never;
}
let fail = 0;
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} ${x}`); if (!ok) fail++; };

const lb = new Leaderboard(join(tmpdir(), `ns-lb-${Date.now()}.json`));
lb.touch('A', 'Alpha', 'a1'); lb.touch('B', 'Beta', 'a2');
const la: ServerMsg[] = [], lbm: ServerMsg[] = [];
const wa = fakeWs(la), wb = fakeWs(lbm);
const room = new Room('TEST1', 5, lb, () => {});
room.add({ info: { id: 'A', name: 'Alpha', avatar: 'a1', rating: 1000, connected: true }, ws: wa, resume: 'ra', rematch: false });
room.add({ info: { id: 'B', name: 'Beta', avatar: 'a2', rating: 1000, connected: true }, ws: wb, resume: 'rb', rematch: false });
check('countdown starts when 2 players join', room.state === 'countdown');

// Score 5 goals for A by firing the puck into the top goal whenever playing.
const t0 = Date.now();
let shot = false;
while (room.state !== 'over' && Date.now() - t0 < 40000) {
  if (room.state !== 'playing') shot = false;
  else if (!shot) {
    shot = true;
    room.world.mallets[1].tx = 80; room.world.mallets[1].ty = 100; // keeper out of the way
    const p = room.world.puck; p.x = TABLE_W / 2; p.y = 500; p.vx = 0; p.vy = -2500;
  }
  await sleep(50);
}
const over = la.find((m) => m.t === 'over') as Extract<ServerMsg, { t: 'over' }> | undefined;
check('match ends at win score', !!over && over.winner === 0 && over.score[0] === 5, JSON.stringify(over?.score));
check('both clients receive result', lbm.some((m) => m.t === 'over'));
check('goal messages broadcast', la.filter((m) => m.t === 'goal').length === 5);
check('snapshots streamed', la.filter((m) => m.t === 'snap').length > 20);
check('Elo updated', lb.rating('A') > 1000 && lb.rating('B') < 1000, `${lb.rating('A')}/${lb.rating('B')}`);

// Player 2 input is mirrored into server space.
room.input(wb, 300, 1300);
check('P2 input is flipped', room.world.mallets[1].tx === TABLE_W - 300 && room.world.mallets[1].ty === 300);

// Rematch needs both.
room.rematch(wa);
check('one rematch vote waits', room.state === 'over');
room.rematch(wb);
check('both votes restart', room.state === 'countdown' && room.score[0] === 0);

// Disconnect -> paused, reattach -> resumes.
await sleep(3300);
room.disconnect(wb);
check('disconnect pauses', room.state === 'paused');
room.reattach(1, wb);
check('reattach resumes via countdown', room.state === 'countdown');

// Leaving mid-match forfeits.
await sleep(3300);
room.leave(wb);
const forfeit = la.filter((m) => m.t === 'over').pop() as Extract<ServerMsg, { t: 'over' }>;
check('leaving forfeits to opponent', forfeit.reason === 'forfeit' && forfeit.winner === 0);
room.close();
lb.flush();
process.exit(fail ? 1 : 0);
