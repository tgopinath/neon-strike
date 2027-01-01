// Nearby: two phones on the same Wi-Fi, linked directly (WebRTC) with a QR or
// 5-letter code. See src/net/p2p.ts for how the link works.
import { h, btn, icon, toast } from '../dom';
import { t } from '../../core/i18n';
import { load, save } from '../../core/storage';
import { audio } from '../../audio/audio';
import { net, usingFirebase } from '../../net/client';
import { segmented, toggle } from './play';
import { WIN_SCORES } from '../../../shared/constants';
import type { ServerMsg, PlayerInfo } from '../../../shared/protocol';
import type { Side } from '../../../shared/types';
import type { Nav } from '../app';
import { tr } from '../../core/text';
import { qrSvg, appLink } from '../qr';
import type { P2pNet, NearbyPhase } from '../../net/p2p';

type View = 'menu' | 'host' | 'join' | 'linking' | 'failed';

export function nearbyScreen(nav: Nav, params: URLSearchParams) {
  const root = h('section', { class: 'setup nearby' });
  const cfg = load('nearby-cfg', { winScore: 7, powerups: true });
  const autoJoin = (params.get('join') ?? '').toUpperCase();
  let view: View = autoJoin ? 'join' : 'menu';
  let p2p: P2pNet | null = null;
  let code = '';
  let launched = false;
  let offMsg: (() => void) | null = null;
  let offPhase: (() => void) | null = null;

  const obs = new MutationObserver(() => {
    if (!root.isConnected) { obs.disconnect(); cleanup(!launched); }
  });
  queueMicrotask(() => root.parentElement && obs.observe(root.parentElement, { childList: true }));

  function cleanup(drop: boolean) {
    offMsg?.(); offPhase?.();
    offMsg = offPhase = null;
    if (drop && p2p) { if (net.usingOverride) net.disconnect(); else p2p.disconnect(); }
  }

  async function makeLink() {
    cleanup(true);
    const { P2pNet } = await import('../../net/p2p');
    const n = new P2pNet();
    p2p = n;
    net.use(n);
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__p2p = n;
    offMsg = net.on(onMsg);
    offPhase = n.onPhase(onPhase);
    return n;
  }

  function onPhase(p: NearbyPhase) {
    if (p === 'linking' && view !== 'linking') { view = 'linking'; render(); }
    else if (p === 'linked') render();
    else if (p === 'failed') { view = 'failed'; render(); }
  }

  function onMsg(m: ServerMsg) {
    if (m.t === 'error') { toast(tr(m.msg), 'bad'); view = 'join'; render(); }
    else if (m.t === 'room' && m.players[0] && m.players[1] && !launched) launch(m.you, m.players, m.winScore);
  }

  function launch(you: Side, players: (PlayerInfo | null)[], winScore: number) {
    launched = true;
    audio.play('joined');
    const opp = players[1 - you]!;
    offMsg?.(); offPhase?.();
    nav.play({
      mode: 'online', winScore, timer: 0, suddenDeath: false,
      online: { you }, nearby: true,
      opponent: { name: opp.name, avatar: opp.avatar, tag: t('nearby') },
      onExit: () => nav.go('/nearby', true),
    });
  }

  async function host() {
    view = 'linking'; render();
    try {
      const n = await makeLink();
      code = await n.host(cfg.winScore, cfg.powerups);
      view = 'host'; render();
    } catch {
      view = 'failed'; render();
    }
  }

  async function join(c: string) {
    if (c.length !== 5) { toast(t('enterCode'), 'bad'); return; }
    view = 'linking'; render();
    try {
      const n = await makeLink();
      const ok = await n.join(c);
      if (!ok) { view = 'join'; render(); }
    } catch {
      view = 'failed'; render();
    }
  }

  function howCard() {
    return h('div', { class: 'card stack nearby-how' },
      h('div', { class: 'row-head' }, icon('phones', 22), h('div', null, h('strong', null, t('nearby')), h('small', { class: 'muted block' }, t('nearbySub')))),
      h('ol', { class: 'steps muted small' },
        h('li', null, t('nearbyStep1')), h('li', null, t('nearbyStep2')), h('li', null, t('nearbyStep3'))));
  }

  function render() {
    let body: HTMLElement;
    if (!usingFirebase) {
      body = h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36), h('p', null, t('nearbyNeedsOnline')));
    } else if (view === 'menu') {
      body = h('div', { class: 'stack' },
        howCard(),
        h('div', { class: 'card stack' },
          h('div', { class: 'field' }, h('label', null, t('winScore')),
            segmented(WIN_SCORES.map((v) => ({ value: v as number, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; save('nearby-cfg', cfg); })),
          toggle(t('powerups'), cfg.powerups, (v) => { cfg.powerups = v; save('nearby-cfg', cfg); })),
        btn(t('hostNearby'), host, { cls: 'primary big', icon: 'qr' }),
        btn(t('joinNearby'), () => { view = 'join'; render(); }, { cls: 'big', icon: 'phone' }));
    } else if (view === 'join') {
      const input = h('input', {
        class: 'input code-input', placeholder: 'ABCDE', maxlength: '5', autocapitalize: 'characters', autocomplete: 'off',
        'aria-label': t('roomCode'), value: autoJoin,
        oninput: () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); },
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') join(input.value); },
      }) as HTMLInputElement;
      body = h('div', { class: 'stack' },
        howCard(),
        h('div', { class: 'card stack' },
          h('p', { class: 'muted small' }, t('nearbyJoinHint')),
          h('div', { class: 'field' }, h('label', null, t('roomCode')), input),
          btn(t('join'), () => join(input.value), { cls: 'primary', icon: 'play' })),
        btn(t('back'), () => { view = 'menu'; render(); }, { cls: 'ghost' }));
      if (autoJoin.length === 5 && !p2p) queueMicrotask(() => join(autoJoin));
    } else if (view === 'host') {
      body = h('div', { class: 'card center-col room-card' },
        h('strong', null, t('scanToJoin')),
        qrSvg(appLink(`/nearby?join=${code}`), 200),
        h('small', { class: 'muted' }, t('roomCode')),
        h('div', { class: 'room-code', 'aria-label': `${t('roomCode')} ${code.split('').join(' ')}` }, ...code.split('').map((c) => h('span', null, c))),
        h('div', { class: 'row gap' }, h('div', { class: 'loader-ring sm' }), h('span', { class: 'muted' }, t('waitingPhone'))),
        h('p', { class: 'muted small center' }, `${t('winScore')} ${cfg.winScore} · ${t('powerups')}: ${cfg.powerups ? t('on') : t('off')}`),
        btn(t('cancel'), () => { cleanup(true); p2p = null; view = 'menu'; render(); }, { cls: 'ghost' }));
    } else if (view === 'linking') {
      body = h('div', { class: 'card center-col' }, h('div', { class: 'loader-ring' }), h('h3', null, t('linking')),
        h('p', { class: 'muted small center' }, t('linkingSub')),
        btn(t('cancel'), () => { cleanup(true); p2p = null; view = 'menu'; render(); }, { cls: 'ghost' }));
    } else {
      body = h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36),
        h('h3', null, t('nearbyFail')), h('p', { class: 'muted small center' }, t('nearbyFailSub')),
        btn(t('retry'), () => { cleanup(true); p2p = null; view = 'menu'; render(); }, { cls: 'primary', icon: 'reset' }),
        btn(t('online'), () => nav.go('/online'), { cls: 'ghost', icon: 'globe' }));
    }
    root.replaceChildren(body);
  }
  render();
  return root;
}
