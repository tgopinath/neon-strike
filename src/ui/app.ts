// App shell: hash router (Android back button = history back), top app bar,
// bottom tab bar, screen transitions, and handing off to the game screen.
import { h, icon, btn, modal, toast, type IconName } from './dom';
import { t, applyLangAttrs, type Key } from '../core/i18n';
import { profile, levelInfo, dailyStatus, claimDaily, DAILY } from '../progression/profile';
import { avatarUrl } from '../progression/cosmetics';
import { audio } from '../audio/audio';
import { settings } from '../core/settings';
import { openGame, type GameSetup } from './game';
import { MenuBackdrop } from './menuBg';
import { homeScreen } from './screens/home';
import { playScreen, practiceScreen } from './screens/play';
import { multiScreen, onlineScreen } from './screens/multiplayer';
import { nearbyScreen } from './screens/nearby';
import { tournamentScreen } from './screens/tournament';
import { leaderboardScreen } from './screens/leaderboard';
import { profileScreen } from './screens/profile';
import { lockerScreen } from './screens/locker';
import { settingsScreen } from './screens/settings';
import { dailyShotScreen } from './screens/dailyshot';
import { arenaScreen, rivalsScreen, beatScreen } from './screens/modes';
import { partyScreen, partyTvScreen, padScreen } from './screens/party';
import { applyPaletteCss } from '../core/palette';
import { tr } from '../core/text';

export interface Nav {
  go(path: string, replace?: boolean): void;
  back(): void;
  play(setup: Omit<GameSetup, 'onExit'> & { onExit?: () => void }): void;
  daily(): void;
  refresh(): void;
  /** Full-screen takeover (Daily Shot player). `done` restores the menus. */
  overlay(open: (root: HTMLElement, done: () => void) => unknown): void;
}

interface Route {
  render: (nav: Nav, params: URLSearchParams) => HTMLElement;
  title?: Key;
  tab?: string;
}

const ROUTES: Record<string, Route> = {
  '/': { render: homeScreen, tab: '/' },
  '/play': { render: playScreen, title: 'play' },
  '/practice': { render: practiceScreen, title: 'practice' },
  '/multi': { render: multiScreen, title: 'multiplayer' },
  '/online': { render: onlineScreen, title: 'online' },
  '/nearby': { render: nearbyScreen, title: 'nearby' },
  '/tournament': { render: tournamentScreen, title: 'tournament' },
  '/ranks': { render: leaderboardScreen, tab: '/ranks', title: 'leaderboard' },
  '/profile': { render: profileScreen, tab: '/profile', title: 'profile' },
  '/locker': { render: lockerScreen, tab: '/locker', title: 'locker' },
  '/settings': { render: settingsScreen, tab: '/settings', title: 'settings' },
  '/shot': { render: dailyShotScreen, title: 'dailyShot' },
  '/arena': { render: arenaScreen, title: 'arena' },
  '/rivals': { render: rivalsScreen, title: 'rivals' },
  '/beat': { render: beatScreen, title: 'beatStrike' },
  '/party': { render: partyScreen, title: 'party' },
  '/party-tv': { render: partyTvScreen, title: 'tvTable' },
  '/pad': { render: padScreen, title: 'controller' },
};

const TABS: { path: string; label: Key; icon: IconName }[] = [
  { path: '/', label: 'home', icon: 'bolt' },
  { path: '/locker', label: 'locker', icon: 'palette' },
  { path: '/ranks', label: 'leaderboard', icon: 'chart' },
  { path: '/profile', label: 'profile', icon: 'user' },
  { path: '/settings', label: 'settings', icon: 'gear' },
];

export function mountApp(root: HTMLElement) {
  const bgCanvas = h('canvas', { class: 'menu-fx', 'aria-hidden': 'true' });
  const backdrop = new MenuBackdrop(bgCanvas);
  const content = h('main', { class: 'content', id: 'content' });
  const topbar = h('header', { class: 'topbar' });
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': tr('Main menu') });
  const shell = h('div', { class: 'shell' }, h('div', { class: 'menu-bg' }), bgCanvas, topbar, content, tabbar);
  root.append(shell);

  let gameCleanup: (() => void) | null = null;
  let gameScreen: (HTMLElement & { requestBack?: () => void }) | null = null;
  let current = '';
  let currentRaw = '';

  const nav: Nav = {
    go(path, replace = false) {
      if (`#${path}` === location.hash) return render();
      history[replace ? 'replaceState' : 'pushState'](null, '', `#${path}`);
      render();
    },
    back() {
      if (history.length > 1 && current !== '/') history.back();
      else nav.go('/', true);
    },
    play(setup) {
      shell.classList.add('hidden');
      backdrop.stop();
      const exitTo = current || '/';
      history.pushState(null, '', '#/game');
      gameCleanup = openGame(root, {
        ...setup,
        onExit: () => {
          gameCleanup = null;
          gameScreen = null;
          shell.classList.remove('hidden');
          audio.playMusic('menu');
          backdrop.start();
          if (setup.onExit) setup.onExit();
          else nav.go(exitTo, true);
          renderTop();
        },
      });
      gameScreen = root.querySelector('.game-screen');
    },
    daily: openDaily,
    refresh: () => render(true),
    overlay(open) {
      shell.classList.add('hidden');
      backdrop.stop();
      history.pushState(null, '', '#/game');
      let closed = false;
      const done = () => {
        if (closed) return;
        closed = true;
        gameCleanup = null;
        gameScreen = null;
        shell.classList.remove('hidden');
        audio.playMusic('menu');
        backdrop.start();
        history.back();
        renderTop();
      };
      gameCleanup = () => {};
      open(root, done);
      requestAnimationFrame(() => { gameScreen = root.querySelector('.game-screen'); });
    },
  };

  function renderTop() {
    const p = profile.value;
    const lv = levelInfo(p.xp);
    const route = ROUTES[current] ?? ROUTES['/'];
    const isTab = !!route.tab;
    topbar.replaceChildren(
      isTab
        ? h('button', { class: 'me', onclick: () => nav.go('/profile'), 'aria-label': t('profile') },
          h('img', { class: 'me-avatar', src: avatarUrl(p.avatar), alt: '' }),
          h('div', { class: 'me-text' },
            h('strong', null, p.name),
            h('div', { class: 'me-level' }, h('span', null, `${t('level')} ${lv.level}`),
              h('div', { class: 'xp-bar tiny' }, h('i', { style: `width:${Math.round(lv.pct * 100)}%` })))))
        : h('div', { class: 'title-row' },
          h('button', { class: 'icon-btn', 'aria-label': t('back'), onclick: () => { audio.play('click'); nav.back(); } }, icon('back')),
          h('h1', { class: 'screen-title' }, route.title ? t(route.title) : '')),
      h('div', { class: 'top-right' },
        h('button', { class: `icon-btn gift ${dailyStatus().claimable ? 'ready' : ''}`, 'aria-label': t('daily'), onclick: openDaily }, icon('gift')),
        h('div', { class: 'coins', title: t('coins') }, icon('coin', 18), h('span', null, p.coins.toLocaleString()))),
    );
  }

  function renderTabs() {
    const route = ROUTES[current] ?? ROUTES['/'];
    tabbar.classList.toggle('hidden', !route.tab);
    tabbar.replaceChildren(...TABS.map((tb) =>
      h('button', {
        class: `tab ${route.tab === tb.path ? 'active' : ''}`,
        'aria-current': route.tab === tb.path ? 'page' : undefined,
        onclick: () => { audio.play('click'); if (current !== tb.path) nav.go(tb.path, !!ROUTES[current]?.tab && tb.path !== '/'); },
      }, icon(tb.icon), h('span', null, t(tb.label)))));
  }

  function render(force = false) {
    const raw = location.hash.slice(1) || '/';
    const [path, query] = raw.split('?');
    if (gameCleanup) {
      // Back pressed during a match: open pause instead of leaving.
      if (path !== '/game') {
        history.pushState(null, '', '#/game');
        gameScreen?.requestBack?.();
      }
      return;
    }
    if (path === '/game') { history.replaceState(null, '', '#/'); return render(); }
    const route = ROUTES[path] ?? ROUTES['/'];
    if (raw === currentRaw && !force) return;
    currentRaw = raw;
    const dir = (ROUTES[path]?.tab ? 0 : 1);
    current = ROUTES[path] ? path : '/';
    const el = route.render(nav, new URLSearchParams(query ?? ''));
    el.classList.add('page', dir ? 'enter-sub' : 'enter');
    content.replaceChildren(el);
    content.scrollTop = 0;
    renderTop();
    renderTabs();
  }

  function openDaily() {
    audio.play('click');
    const st = dailyStatus();
    const grid = h('div', { class: 'daily-grid' }, ...DAILY.map((amt, i) =>
      h('div', { class: `daily-day ${i < st.day || (!st.claimable && i === st.day) ? 'done' : ''} ${i === st.day ? 'today' : ''} ${i === 6 ? 'big' : ''}` },
        h('small', null, tr('Day {0}', i + 1)), icon('coin', i === 6 ? 30 : 22), h('strong', null, String(amt)))));
    const claimBtn = btn(st.claimable ? `${t('claim')} +${st.amount}` : t('claimed'), () => {
      const got = claimDaily();
      if (got) {
        audio.play('reward');
        toast(tr('+{0} coins', got), 'good');
        close();
        renderTop();
        if (current === '/') render(true);
      }
    }, { cls: 'primary', icon: 'gift', disabled: !st.claimable });
    const close = modal(h('div', { class: 'daily' },
      h('h2', { class: 'panel-title' }, t('daily')),
      h('p', { class: 'muted center' }, tr('Log in every day — the streak resets if you miss one.')),
      grid, claimBtn), { cls: 'daily-modal' });
  }

  window.addEventListener('popstate', () => render());
  profile.subscribe(() => { if (!gameCleanup) renderTop(); });
  settings.subscribe(() => { applyLangAttrs(); applyPaletteCss(); });
  applyPaletteCss();

  // App was reloaded mid online match: go back to the lobby, which reconnects
  // with the saved resume token and drops straight back into the match.
  if (sessionStorage.getItem('ns-inmatch') && sessionStorage.getItem('ns-resume')) history.replaceState(null, '', '#/online');
  render();
  backdrop.start();

  // Daily reward nudge on first open of the day.
  if (dailyStatus().claimable && profile.value.games > 0) setTimeout(openDaily, 600);
}
