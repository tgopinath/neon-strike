// Tests for power-ups, the nearby helpers and the translations.
// Run: npx tsx scripts/features-test.ts
import { textKeys } from './text-keys';
import { readFileSync, readdirSync } from 'fs';
import { createWorld, step, resetPuck } from '../shared/physics';
import { PHYS_DT, TABLE_W, CENTER_Y, MALLET_R } from '../shared/constants';
import type { PhysEvent } from '../shared/types';
import {
  createPowers, powersBefore, powersAfter, powersOnGoal, powerSnap, viewFromSnap, powerView, BIG_SCALE, POWER_TIME, type PowerState,
} from '../shared/powerups';
import { nearbyCode, isNearbyCode, linkKindFrom } from '../src/net/p2p';
import { fingerprint } from './fingerprint';

let fails = 0;
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`); if (!ok) fails++; };

// 1. Classic physics untouched.
const fp = fingerprint();
check('classic physics fingerprint unchanged', fp.hash === 'b4d7cbc7' && fp.goals === 176 && fp.hits === 1505, JSON.stringify(fp));

function live(seed: number) {
  const w = createWorld(); resetPuck(w); w.puckActive = true;
  return { w, ps: createPowers(seed) };
}
function tick(w: ReturnType<typeof createWorld>, ps: PowerState, n = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    powersBefore(w, ps, PHYS_DT);
    const ev: PhysEvent[] = [];
    step(w, PHYS_DT, ev);
    out.push(...powersAfter(w, ps, PHYS_DT, ev));
    if (ev.some((e) => e.type === 'goal')) { powersOnGoal(w, ps); resetPuck(w); w.puckActive = true; }
  }
  return out;
}

// 2. Orbs spawn on the fair centre band within 7 s of play, and only while the puck is live.
{
  const { w, ps } = live(7);
  w.puckActive = false;
  tick(w, ps, 120 * 10);
  check('no orb while the puck is frozen (countdown/goal)', ps.orb === null);
  w.puckActive = true;
  const ev = tick(w, ps, 120 * 8);
  const sp = ev.find((e) => e.t === 'spawn');
  check('orb spawns within 8 s of live play', !!sp);
  check('orb is on the centre band', !!sp && sp.t === 'spawn' && Math.abs(sp.y - CENTER_Y) <= 170 && sp.x >= 200 && sp.x <= TABLE_W - 200);
}

// 3. Deterministic with the same seed.
{
  const a = live(99), b = live(99);
  const ea = tick(a.w, a.ps, 120 * 30).map((e) => JSON.stringify(e)).join();
  const eb = tick(b.w, b.ps, 120 * 30).map((e) => JSON.stringify(e)).join();
  check('same seed gives the same power-up sequence', ea === eb && ea.length > 0);
}

// 4. Bag gives each kind equally often.
{
  const { ps } = live(3);
  const counts: Record<string, number> = {};
  for (let i = 0; i < 40; i++) {
    ps.orb = null; ps.nextSpawn = 0; ps.effects = [];
    const w = createWorld(); w.puckActive = true; w.puck.x = 10; w.puck.y = 10;
    const ev = powersAfter(w, ps, PHYS_DT, []);
    for (const e of ev) if (e.t === 'spawn') counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  }
  check('kinds come from a fair bag (10 each in 40)', Object.values(counts).every((n) => n === 10) && Object.keys(counts).length === 4, JSON.stringify(counts));
}

// 5. Pickup goes to the last toucher; nobody touched = no pickup.
function pickup(kind: 'big' | 'split' | 'freeze' | 'magnet', toucher: 0 | 1 | -1) {
  const { w, ps } = live(1);
  ps.orb = { x: 500, y: 800, kind, ttl: 8 };
  w.puck.x = 500; w.puck.y = 800; w.puck.vx = 0; w.puck.vy = 0;
  ps.lastHit = [toucher];
  return { w, ps, ev: powersAfter(w, ps, PHYS_DT, []) };
}
{
  const none = pickup('big', -1);
  check('untouched puck does not collect the orb', none.ps.orb !== null && none.ev.length === 0);
  const big = pickup('big', 0);
  check('last toucher gets the power', big.ev.some((e) => e.t === 'pick' && e.side === 0 && e.kind === 'big'));
  powersBefore(big.w, big.ps, PHYS_DT);
  check('Big mallet grows the mallet', big.w.mallets[0].r === MALLET_R * BIG_SCALE && big.w.mallets[1].r === undefined);
  tick(big.w, big.ps, Math.ceil(POWER_TIME.big / PHYS_DT) + 2);
  check('Big mallet ends on time', !big.ps.effects.some((e) => e.kind === 'big'));
}
{
  const fr = pickup('freeze', 1);
  check('Freeze lands on the opponent', fr.ps.effects.length === 1 && fr.ps.effects[0].side === 0);
  const m = fr.w.mallets[0];
  m.tx = m.x + 300;
  const x0 = m.x;
  powersBefore(fr.w, fr.ps, PHYS_DT); step(fr.w, PHYS_DT, []);
  check('frozen mallet does not move', Math.abs(m.x - x0) < 1e-6);
  tick(fr.w, fr.ps, Math.ceil(POWER_TIME.freeze / PHYS_DT) + 2);
  check('thawed player is immune to another freeze', fr.ps.immune[0] > 0);
  fr.ps.orb = { x: fr.w.puck.x, y: fr.w.puck.y, kind: 'freeze', ttl: 8 }; fr.ps.lastHit = [1];
  const ev = powersAfter(fr.w, fr.ps, PHYS_DT, []);
  check('freeze during immunity becomes Big mallet', ev.some((e) => e.t === 'pick' && e.kind === 'big'));
}
{
  const sp = pickup('split', 0);
  check('Split puck adds a second puck', sp.w.extraPucks?.length === 1);
  powersOnGoal(sp.w, sp.ps);
  check('a goal clears pucks, effects and orb', !sp.w.extraPucks && sp.ps.effects.length === 0 && sp.ps.orb === null);
}
{
  const mg = pickup('magnet', 0);
  const w = mg.w;
  w.puck.x = w.mallets[0].x; w.puck.y = w.mallets[0].y - 300; w.puck.vx = 0; w.puck.vy = 0;
  powersBefore(w, mg.ps, PHYS_DT);
  check('Magnet pulls the puck toward the mallet in own half', w.puck.vy > 0);
  w.puck.y = CENTER_Y - 100; w.puck.vy = 0;
  powersBefore(w, mg.ps, PHYS_DT);
  check('Magnet does nothing in the other half', w.puck.vy === 0);
}
{
  const one = pickup('big', 0);
  one.ps.orb = { x: one.w.puck.x, y: one.w.puck.y, kind: 'magnet', ttl: 8 };
  const ev = powersAfter(one.w, one.ps, PHYS_DT, []);
  check('one power per player at a time', ev.length === 0 && one.ps.orb !== null);
}

// 6. Network snapshot round-trip.
{
  const { w, ps } = pickup('big', 1);
  ps.orb = { x: 321, y: 765, kind: 'split', ttl: 3.2 };
  const v = viewFromSnap(JSON.parse(JSON.stringify(powerSnap(ps))));
  const direct = powerView(ps);
  check('power snapshot round-trips', v.orb?.kind === 'split' && v.orb.x === 321 && v.big[1] > 7.9 && v.big[0] === 0 && direct.big[1] > 7.9);
  void w;
}

// 7. Nearby helpers.
{
  const c = nearbyCode(new Uint8Array([0, 1, 2, 3, 31, 99]));
  check('nearby code is 5 unambiguous characters', c.length === 5 && isNearbyCode(c) && !/[01IO]/.test(c), c);
  check('bad codes are rejected', !isNearbyCode('ABC1O') && !isNearbyCode('ABCD'));
  check('same-Wi-Fi link is detected', linkKindFrom('host', 'host') === 'lan' && linkKindFrom('srflx', 'host') === 'internet' && linkKindFrom(undefined, 'host') === 'unknown');
}

// 8. Every language has every key, and no value is empty.
{
  const src = readFileSync('src/core/i18n.ts', 'utf8');
  const body = src.slice(src.indexOf('const en = {') + 12, src.indexOf('};', src.indexOf('const en = {')));
  const keys = Object.keys(eval(`({${body}})`));
  const dir = 'src/core/locales';
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  check('17 translated languages present', files.length === 17, files.join(','));
  for (const f of files) {
    const s = readFileSync(`${dir}/${f}`, 'utf8');
    const b = s.slice(s.indexOf('= {') + 3, s.lastIndexOf('};'));
    const d = eval(`({${b}})`) as Record<string, string>;
    const missing = keys.filter((k) => !d[k]);
    const marked = /machine-written/.test(s);
    check(`${f}: all ${keys.length} keys translated, marked machine-written`, !missing.length && marked, missing.slice(0, 5).join(','));
  }
}

// 8b. Text written in the code (tr('…') and the tables) is in every language, with its {0} values.
{
  const keys = textKeys();
  const dir = 'src/core/text';
  const holes = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  check('code texts: 17 languages present', files.length === 17, files.join(','));
  for (const f of files) {
    const d = (await import(`../${dir}/${f}`)).default as Record<string, string>;
    const missing = keys.filter((k) => !d[k] || holes(d[k]) !== holes(k));
    check(`${f}: all ${keys.length} code texts translated`, !missing.length, missing.slice(0, 5).join(' | '));
  }
}

// 9. Online room (host/server authority) streams power-ups; a classic room doesn't.
async function roomCheck(powerups: boolean) {
  const { Room } = await import('../server/room');
  const got: { pw?: unknown; powerups?: boolean }[] = [];
  const sock = (keep: boolean) => ({ readyState: 1, send: (d: string) => { if (keep) { const m = JSON.parse(d); if (m.t === 'snap' || m.t === 'room') got.push(m); } } });
  const book = { record: () => [1000, 1000] as [number, number] };
  const room = new Room('ABCDE', 7, book, () => {}, false, powerups);
  const info = (id: string) => ({ id, name: id, avatar: 'a1', rating: 1000, connected: true });
  room.add({ info: info('a'), ws: sock(true), resume: 'a', rematch: false });
  room.add({ info: info('b'), ws: sock(false), resume: 'b', rematch: false });
  await new Promise((r) => setTimeout(r, 400));
  room.close();
  return { snapPw: got.some((m) => (m as { t?: string }).t === 'snap' && Array.isArray(m.pw)), roomFlag: got.some((m) => m.powerups === true) };
}
const on = await roomCheck(true), off = await roomCheck(false);
check('power-up room sends pw in snapshots and flags the room', on.snapPw && on.roomFlag);
check('classic room sends no power-up data', !off.snapPw && !off.roomFlag);

console.log(fails ? `\n${fails} FAILED` : '\nAll feature tests passed');
process.exit(fails ? 1 : 0);
