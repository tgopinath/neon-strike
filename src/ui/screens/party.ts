// Party play:
// - Phone + Phone: two phones laid top-to-top become one table (an online
//   room where each phone draws only its own half).
// - TV Table: a TV or laptop shows the whole table; phones join by QR code
//   and become mallets. 1v1, 2v1 or 2v2.
import { h, btn, icon, toast } from '../dom';
import { load, save } from '../../core/storage';
import { audio } from '../../audio/audio';
import { haptic } from '../../core/haptics';
import { palette } from '../../core/palette';
import { profile } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import { qrSvg, appLink } from '../qr';
import { segmented } from './play';
import {
  PartyHost, PartyPad, socialEnabled, slotSide, padToTable, padAspect,
  type PartyPlayer, type Orient, type PartyState,
} from '../../net/social';
import type { Side } from '../../../shared/types';
import type { Nav } from '../app';
import { tr } from '../../core/text';

const needOnline = () => h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36),
  h('p', null, tr('Party play needs the online server, which isn’t configured in this build.')));

// ---------------------------------------------------------------- hub
export function partyScreen(nav: Nav) {
  const code = h('input', {
    class: 'input code-input', placeholder: 'CODE', maxlength: '5', autocapitalize: 'characters', autocomplete: 'off', 'aria-label': tr('Room code'),
    oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); },
  }) as HTMLInputElement;
  const join = () => {
    const c = code.value;
    if (c.length === 4) nav.go(`/pad?code=${c}`);
    else if (c.length === 5) nav.go(`/online?room=${c}&split=1`);
    else toast(tr('Enter the 4-letter party code or 5-letter room code'), 'bad');
  };
  return h('section', { class: 'setup party' },
    h('div', { class: 'card party-card' },
      h('div', { class: 'party-art phones', 'aria-hidden': 'true' }, h('i'), h('i'), h('b')),
      h('h2', null, icon('phones', 22), ' ' + tr('Phone + Phone')),
      h('p', { class: 'muted' }, tr('Lay two phones top to top and they become one table. Each phone shows its own half; the puck slides from one screen onto the other.')),
      btn(tr('Create table'), () => nav.go('/online?mode=split'), { cls: 'primary', icon: 'qr' })),
    h('div', { class: 'card party-card' },
      h('div', { class: 'party-art tv', 'aria-hidden': 'true' }, h('i'), h('b'), h('b')),
      h('h2', null, icon('tv', 22), ' ' + tr('TV Table')),
      h('p', { class: 'muted' }, tr('Open Neon Strike on a TV or laptop, scan the code with up to four phones, and play 1v1, 2v1 or 2v2. Your phones are the mallets.')),
      btn(tr('Host on this screen'), () => nav.go('/party-tv'), { cls: 'primary', icon: 'tv' }),
      btn(tr('Join as a controller'), () => nav.go('/pad'), { icon: 'phone' })),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, tr('Have a code?')), code),
      btn(tr('Join'), join, { icon: 'play' })));
}

// ---------------------------------------------------------------- TV host
export function partyTvScreen(nav: Nav) {
  const root = h('section', { class: 'setup party-tv' });
  if (!socialEnabled) { root.append(needOnline()); return root; }
  const cfg = load('party-cfg', { winScore: 7 });
  let host: PartyHost | null = null;
  let players: PartyPlayer[] = [];
  let inGame = false;
  let lock: WakeLockSentinel | null = null;
  const orient = (): Orient => (innerWidth > innerHeight ? 'land' : 'port');

  root.append(h('div', { class: 'card center-col' }, h('div', { class: 'loader-ring' }), h('p', null, tr('Opening a party room…'))));
  PartyHost.create(orient()).then((hst) => {
    host = hst;
    hst.onPlayers((ps) => {
      const before = players.length;
      players = ps;
      if (ps.length > before) audio.play('joined');
      if (!inGame) render();
    });
    render();
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
  }).catch(() => {
    root.replaceChildren(h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36), h('p', null, tr('Could not open a party room. Check your connection.')),
      btn(tr('Retry'), () => nav.refresh(), { cls: 'primary', icon: 'reset' })));
  });

  const onResize = () => host?.setOrient(orient());
  window.addEventListener('resize', onResize);
  const obs = new MutationObserver(() => {
    if (!root.isConnected && !inGame) {
      obs.disconnect();
      window.removeEventListener('resize', onResize);
      host?.close();
      lock?.release().catch(() => {});
    }
  });
  queueMicrotask(() => root.parentElement && obs.observe(root.parentElement, { childList: true }));

  function start() {
    if (!host || !players.length) return;
    const blue = players.filter((p) => slotSide(p.slot) === 0);
    const pink = players.filter((p) => slotSide(p.slot) === 1);
    const vsAi = !pink.length || !blue.length;
    // who: slot0 -> 0, slot1 -> 1, slot2 -> 2, slot3 -> 3 (extras in the world)
    const extras = players.filter((p) => p.slot >= 2).sort((a, b) => a.slot - b.slot);
    const team: Side[] = [];
    if (extras.some((p) => p.slot === 2)) team.push(0);
    if (extras.some((p) => p.slot === 3)) team.push(1);
    const whoOf = (slot: number) => (slot < 2 ? slot : slot === 2 ? 2 : team.length === 2 ? 3 : 2);
    const names: [string, string] = [
      blue.map((p) => p.name).join(' & ') || tr('Computer'),
      pink.map((p) => p.name).join(' & ') || tr('Computer'),
    ];
    inGame = true;
    host.setPhase('playing', [0, 0]);
    const h0 = host;
    nav.play({
      mode: 'party', winScore: cfg.winScore, timer: 0, suddenDeath: false, difficulty: 2,
      opponent: { name: names[1], avatar: 'a2' },
      party: {
        team, names, vsAi,
        subscribe: (fn) => h0.onInput((slot, x, y) => fn(whoOf(slot), x, y)),
        onScore: (s) => h0.setScore(s),
        onEnd: () => h0.setPhase('over'),
      },
      onExit: () => {
        inGame = false;
        h0.setPhase('lobby', [0, 0]);
        nav.go('/party-tv', true);
        render();
      },
    });
  }

  function render() {
    if (!host || !root.isConnected && inGame) return;
    const link = appLink(`/pad?code=${host.code}`);
    const pal = palette();
    const slotEl = (slot: number) => {
      const p = players.find((x) => x.slot === slot);
      const side = slotSide(slot);
      return h('div', { class: `pslot ${p ? 'filled' : ''}`, style: `--c:${side ? pal.p2 : pal.p1}` },
        p ? h('img', { src: avatarUrl(p.avatar), alt: '' }) : h('div', { class: 'loader-ring sm' }),
        h('strong', null, p ? p.name : tr('Open')),
        p ? h('button', { class: 'icon-btn sm', 'aria-label': tr('Remove {0}', p.name), onclick: () => host!.kick(slot) }, icon('close', 16)) : null);
    };
    const n = players.length;
    const mode = n <= 1 ? tr('vs computer') : players.some((p) => p.slot >= 2) ? (players.length === 4 ? '2 v 2' : '2 v 1') : '1 v 1';
    root.replaceChildren(
      h('div', { class: 'tv-lobby' },
        h('div', { class: 'card center-col tv-join' },
          h('small', { class: 'muted' }, tr('Scan to join, or open the game and enter')),
          h('div', { class: 'room-code' }, ...host.code.split('').map((c) => h('span', null, c))),
          qrSvg(link, 220),
          h('small', { class: 'muted' }, tr('Phones become mallets. Up to 4 players.'))),
        h('div', { class: 'card stack' },
          h('div', { class: 'team-row' },
            h('div', { class: 'team' }, h('h3', { class: 'blue' }, tr('Blue team')), slotEl(0), slotEl(2)),
            h('div', { class: 'team' }, h('h3', { class: 'pink' }, tr('Pink team')), slotEl(1), slotEl(3))),
          h('div', { class: 'field' }, h('label', null, tr('First to')),
            segmented([5, 7, 10].map((v) => ({ value: v, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; save('party-cfg', cfg); })),
          btn(n ? tr('Start · {0}', mode) : tr('Waiting for players…'), start, { cls: 'primary big', icon: 'play', disabled: !n }))));
  }
  return root;
}

// ---------------------------------------------------------------- phone pad
export function padScreen(nav: Nav, params: URLSearchParams) {
  const root = h('section', { class: 'setup pad-join' });
  if (!socialEnabled) { root.append(needOnline()); return root; }
  const auto = (params.get('code') ?? '').toUpperCase();
  const code = h('input', {
    class: 'input code-input', placeholder: 'ABCD', maxlength: '4', autocapitalize: 'characters', autocomplete: 'off', 'aria-label': tr('Party code'), value: auto,
    oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') join(); },
  }) as HTMLInputElement;
  const joinBtn = btn(tr('Join party'), () => join(), { cls: 'primary big', icon: 'phone' });
  root.append(h('div', { class: 'card stack' },
    h('h2', null, icon('phone', 22), ' ' + tr('Phone controller')),
    h('p', { class: 'muted' }, tr('Enter the 4-letter code shown on the TV.')),
    code, joinBtn));

  async function join() {
    if (code.value.length !== 4) { toast(tr('Enter the 4-letter party code'), 'bad'); return; }
    joinBtn.disabled = true;
    try {
      const pad = await PartyPad.join(code.value, { name: profile.value.name, avatar: profile.value.avatar });
      openPad(pad, () => nav.go('/party', true));
    } catch (e) {
      toast((e as Error).message || tr('Could not join'), 'bad');
      joinBtn.disabled = false;
    }
  }
  if (auto.length === 4) queueMicrotask(join);
  return root;
}

/** Full-screen touch pad. */
function openPad(pad: PartyPad, onLeave: () => void) {
  const pal = palette();
  const side = pad.side;
  const col = side ? pal.p2 : pal.p1;
  let orient: Orient = 'land';
  let lock: WakeLockSentinel | null = null;
  navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});

  const score = h('div', { class: 'pad-score' }, '0 – 0');
  const phase = h('div', { class: 'pad-phase' }, tr('Waiting for the host to start…'));
  const dot = h('div', { class: 'pad-dot' });
  const field = h('div', { class: 'pad-field' }, h('div', { class: 'pad-goal' }), h('div', { class: 'pad-center' }), dot);
  const wrap = h('div', { class: 'pad-wrap' }, field);
  const el = h('div', { class: `pad-screen ${side ? 'pink' : 'blue'}`, style: `--c:${col}` },
    h('div', { class: 'pad-head' },
      h('div', null, h('strong', null, side ? tr('Pink team') : tr('Blue team')), h('small', { class: 'muted block' }, tr('Party {0} · {1}', pad.code, profile.value.name))),
      score,
      h('button', { class: 'icon-btn', 'aria-label': tr('Leave party'), onclick: () => leave() }, icon('close'))),
    phase, wrap,
    h('p', { class: 'pad-tip muted small' }, tr('Watch the big screen. Drag here to move your mallet.')));
  document.body.append(el);

  const layout = () => {
    const aspect = padAspect(orient);
    const r = wrap.getBoundingClientRect();
    let w = r.width, hh = w / aspect;
    if (hh > r.height) { hh = r.height; w = hh * aspect; }
    field.style.width = `${w}px`;
    field.style.height = `${hh}px`;
    // Where the goal and centre line sit, matching the host screen.
    const goalEdge = orient === 'land' ? (side === 0 ? 'left' : 'right') : (side === 0 ? 'bottom' : 'top');
    field.dataset.goal = goalEdge;
  };
  const onResize = () => layout();
  window.addEventListener('resize', onResize);
  requestAnimationFrame(layout);

  const move = (e: PointerEvent) => {
    const r = field.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const cu = Math.max(0, Math.min(1, u)), cv = Math.max(0, Math.min(1, v));
    dot.style.left = `${cu * 100}%`;
    dot.style.top = `${cv * 100}%`;
    dot.classList.add('on');
    const t = padToTable(side, orient, cu, cv);
    pad.send(t.x, t.y);
  };
  const down = (e: PointerEvent) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* */ } move(e); haptic('ui'); };
  const mv = (e: PointerEvent) => { if (e.buttons || e.pointerType === 'touch') { e.preventDefault(); move(e); } };
  el.addEventListener('pointerdown', down, { passive: false });
  el.addEventListener('pointermove', mv, { passive: false });

  let last: [number, number] = [0, 0];
  pad.onState((s: PartyState | null) => {
    if (!s) { toast(tr('The party ended')); leave(); return; }
    if (s.orient !== orient) { orient = s.orient; layout(); }
    const mine = s.score[side], theirs = s.score[1 - side];
    if (mine > last[side]) haptic('goal');
    else if (theirs > last[1 - side]) haptic('concede');
    last = s.score;
    score.textContent = `${mine} – ${theirs}`;
    phase.textContent = s.phase === 'playing' ? tr('Playing — eyes on the big screen') : s.phase === 'over' ? tr('Match over. Waiting for the next one…') : tr('Waiting for the host to start…');
    el.classList.toggle('live', s.phase === 'playing');
  });

  let left = false;
  function leave() {
    if (left) return;
    left = true;
    pad.leave();
    lock?.release().catch(() => {});
    window.removeEventListener('resize', onResize);
    el.remove();
    onLeave();
  }
}
