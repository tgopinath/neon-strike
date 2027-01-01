import { h, btn, icon, toast } from '../dom';
import { t } from '../../core/i18n';
import { load, save } from '../../core/storage';
import { audio } from '../../audio/audio';
import { net, serverBase, usingFirebase } from '../../net/client';
import { profile } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import { matchOptions, segmented, toggle, powerCard } from './play';
import { WIN_SCORES } from '../../../shared/constants';
import type { PlayerInfo, ServerMsg } from '../../../shared/protocol';
import type { Side } from '../../../shared/types';
import type { Nav } from '../app';
import { qrSvg, appLink } from '../qr';
import { tr } from '../../core/text';

export function multiScreen(nav: Nav) {
  const cfg = load('local-cfg', { winScore: 7, timer: 0, suddenDeath: true, p2: tr('Player 2'), powerups: false });
  const p2 = h('input', {
    class: 'input', value: cfg.p2, maxlength: '14', 'aria-label': tr('Player 2 name'),
    oninput: () => { cfg.p2 = p2.value.trim() || tr('Player 2'); save('local-cfg', cfg); },
  }) as HTMLInputElement;
  return h('section', { class: 'setup' },
    h('button', { class: 'mode-card online', onclick: () => { audio.play('click'); nav.go('/online'); } },
      h('span', { class: 'tile-ico' }, icon('globe', 28)),
      h('span', { class: 'tile-text' }, h('strong', null, t('online')), h('small', null, `${t('quickMatch')} · ${t('createRoom')} · ${t('joinRoom')}`)),
      icon('play', 20)),
    h('button', { class: 'mode-card nearby', onclick: () => { audio.play('click'); nav.go('/nearby'); } },
      h('span', { class: 'tile-ico' }, icon('phones', 28)),
      h('span', { class: 'tile-text' }, h('strong', null, t('nearby')), h('small', null, t('nearbySub'))),
      icon('play', 20)),
    h('div', { class: 'card stack' },
      h('div', { class: 'row-head' }, icon('users', 22), h('div', null, h('strong', null, t('local')), h('small', { class: 'muted block' }, t('localSub')))),
      h('div', { class: 'field' }, h('label', null, t('p2Label')), p2),
      h('p', { class: 'muted small' }, t('localHint'))),
    matchOptions(cfg, () => save('local-cfg', cfg)),
    powerCard(cfg.powerups, (v) => { cfg.powerups = v; save('local-cfg', cfg); }),
    h('div', { class: 'sticky-cta' },
      btn(t('start'), () => nav.play({
        mode: 'local', winScore: cfg.winScore, timer: cfg.timer, suddenDeath: cfg.suddenDeath, powerups: cfg.powerups,
        opponent: { name: cfg.p2, avatar: 'a2', tag: t('player2') },
      }), { cls: 'primary big', icon: 'play' })),
  );
}

type View = 'connecting' | 'error' | 'lobby' | 'queue' | 'room';

export function onlineScreen(nav: Nav, params: URLSearchParams) {
  const root = h('section', { class: 'setup online' });
  let view: View = 'connecting';
  let room: { code: string; you: Side; players: (PlayerInfo | null)[]; winScore: number; variant?: 'split' | 'nearby'; powerups?: boolean } | null = null;
  const wantSplit = params.get('mode') === 'split';
  const splitParam = params.get('split') === '1' || new URLSearchParams(location.search).get('split') === '1';
  let winScore = 7;
  let powerups = load('online-powerups', false);
  let error = '';
  let launched = false;
  const autoJoin = (params.get('room') ?? new URLSearchParams(location.search).get('room') ?? '').toUpperCase();

  const off = net.on(onMsg);
  // Clean up the listener when this screen is replaced.
  const obs = new MutationObserver(() => {
    if (!root.isConnected) {
      off(); obs.disconnect();
      if (!launched && (view === 'queue' || view === 'room')) net.disconnect();
    }
  });
  queueMicrotask(() => root.parentElement && obs.observe(root.parentElement, { childList: true }));

  function onMsg(m: ServerMsg) {
    if (m.t === 'queued') { view = 'queue'; render(); }
    else if (m.t === 'room') {
      room = m;
      view = 'room';
      render();
      if (m.players[0] && m.players[1] && !launched) launch();
    } else if (m.t === 'joined') {
      audio.play('joined');
      toast(tr('{0} joined', m.player.name), 'good');
    } else if (m.t === 'error') {
      toast(tr(m.msg), 'bad');
      if (view === 'connecting') { view = 'lobby'; render(); }
    }
  }

  function launch() {
    if (!room) return;
    launched = true;
    const opp = room.players[1 - room.you]!;
    nav.play({
      mode: 'online', winScore: room.winScore, timer: 0, suddenDeath: false,
      online: { you: room.you },
      split: room.variant === 'split' || splitParam || wantSplit,
      opponent: { name: opp.name, avatar: opp.avatar, tag: `${t('rating')} ${opp.rating}`, id: opp.id },
      onExit: () => nav.go('/multi', true),
    });
  }

  async function connect() {
    view = 'connecting'; render();
    try {
      await net.connect();
      if (view === 'connecting') { view = 'lobby'; render(); }
      // A stale "was in a match" marker with no room to rejoin: clear it.
      setTimeout(() => { if (view === 'lobby') sessionStorage.removeItem('ns-inmatch'); }, 1500);
      if (autoJoin) net.send({ t: 'join', code: autoJoin });
      else if (wantSplit) net.send({ t: 'create', winScore: 7, variant: 'split' });
    } catch {
      view = 'error';
      error = serverBase();
      render();
    }
  }

  function render() {
    const p = profile.value;
    let body: HTMLElement;
    if (view === 'connecting') {
      body = h('div', { class: 'card center-col' }, h('div', { class: 'loader-ring' }), h('p', null, t('connecting')));
    } else if (view === 'error') {
      body = h('div', { class: 'card center-col state-error' },
        icon('wifiOff', 40),
        h('h3', null, t('offline')),
        h('p', { class: 'muted small' }, usingFirebase
          ? tr('Check your internet connection and try again.')
          : tr('Tried {0}. Start it with “npm run server”, or set the address in Settings → {1}.', error, t('serverUrl'))),
        btn(t('retry'), connect, { cls: 'primary', icon: 'reset' }));
    } else if (view === 'lobby') {
      const code = h('input', {
        class: 'input code-input', placeholder: 'ABCDE', maxlength: '5', autocapitalize: 'characters', autocomplete: 'off',
        'aria-label': t('roomCode'), value: autoJoin,
        oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); },
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') join(); },
      }) as HTMLInputElement;
      const join = () => {
        if (code.value.length < 5) { toast(tr('Enter the 5-character room code'), 'bad'); return; }
        net.send({ t: 'join', code: code.value });
      };
      body = h('div', { class: 'stack' },
        h('div', { class: 'card me-card' },
          h('img', { class: 'me-avatar lg', src: avatarUrl(p.avatar), alt: '' }),
          h('div', null, h('strong', null, p.name), h('small', { class: 'muted block' }, `${t('rating')} ${p.rating}`)),
          h('span', { class: 'live-dot' }, tr('Online'))),
        btn(t('quickMatch'), () => net.send({ t: 'quick' }), { cls: 'primary big', icon: 'bolt' }),
        h('div', { class: 'card stack' },
          h('div', { class: 'field' }, h('label', null, `${t('createRoom')} · ${t('winScore')}`),
            segmented(WIN_SCORES.map((v) => ({ value: v as number, label: String(v) })), winScore, (v) => { winScore = v; })),
          toggle(t('powerups'), powerups, (v) => { powerups = v; save('online-powerups', v); }),
          btn(t('createRoom'), () => net.send({ t: 'create', winScore, powerups }), { icon: 'users' })),
        h('div', { class: 'card stack' },
          h('div', { class: 'field' }, h('label', null, t('roomCode')), code),
          btn(t('join'), join, { icon: 'play' })));
    } else if (view === 'queue') {
      body = h('div', { class: 'card center-col' },
        h('div', { class: 'radar' }, h('i'), h('i'), h('i'), h('img', { src: avatarUrl(p.avatar), alt: '' })),
        h('h3', null, t('searching')),
        h('p', { class: 'muted small' }, tr('You’ll be matched with the next player who taps Quick match.')),
        btn(t('cancel'), () => { net.send({ t: 'cancelQuick' }); view = 'lobby'; render(); }, { cls: 'ghost' }));
    } else {
      const r = room!;
      const isSplit = r.variant === 'split' || wantSplit;
      const link = `${location.origin}${location.pathname}#/online?room=${r.code}${isSplit ? '&split=1' : ''}`;
      const slot = (pl: PlayerInfo | null, side: number) => h('div', { class: `slot ${pl ? 'filled' : ''} ${side === 0 ? 'blue' : 'pink'}` },
        pl ? h('img', { src: avatarUrl(pl.avatar), alt: '' }) : h('div', { class: 'loader-ring sm' }),
        h('strong', null, pl ? pl.name : t('waiting')),
        pl ? h('small', null, `${t('rating')} ${pl.rating}`) : null);
      body = h('div', { class: 'card center-col room-card' },
        isSplit ? h('div', { class: 'split-howto' },
          h('strong', null, tr('Phone + Phone')),
          h('p', { class: 'muted small' }, tr('Scan this with the second phone. Then lay both phones flat, top edges touching, screens facing each player.')),
          qrSvg(appLink(`/online?room=${r.code}&split=1`), 200)) : null,
        h('small', { class: 'muted' }, t('roomCode')),
        h('div', { class: 'room-code', 'aria-label': tr('Room code {0}', r.code.split('').join(' ')) }, ...r.code.split('').map((c) => h('span', null, c))),
        h('div', { class: 'row gap' },
          btn(t('copy'), async () => {
            try { await navigator.clipboard.writeText(r.code); toast(t('copied'), 'good'); } catch { toast(r.code); }
          }, { cls: 'small', icon: 'copy' }),
          btn(t('invite'), async () => {
            const data = { title: 'NEON STRIKE', text: tr('Play air hockey with me! Room {0}', r.code), url: link };
            try {
              if (navigator.share) await navigator.share(data);
              else { await navigator.clipboard.writeText(link); toast(tr('Invite link copied'), 'good'); }
            } catch { /* user cancelled */ }
          }, { cls: 'small', icon: 'share' })),
        h('div', { class: 'slots' }, slot(r.players[0], 0), h('span', { class: 'vs' }, 'VS'), slot(r.players[1], 1)),
        h('p', { class: 'muted small' }, `${t('winScore')} ${r.winScore}${r.powerups ? ` · ${t('powerups')}` : ''}`),
        btn(t('cancel'), () => { net.send({ t: 'leave' }); room = null; view = 'lobby'; render(); }, { cls: 'ghost' }));
    }
    root.replaceChildren(body);
  }

  if (net.status === 'open') {
    view = 'lobby'; render();
    if (autoJoin) net.send({ t: 'join', code: autoJoin });
    else if (wantSplit) net.send({ t: 'create', winScore: 7, variant: 'split' });
  }
  else connect();
  return root;
}

