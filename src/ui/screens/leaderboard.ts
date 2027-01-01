import { h, btn, icon } from '../dom';
import { t, type Key } from '../../core/i18n';
import { tr } from '../../core/text';
import { audio } from '../../audio/audio';
import { fetchLeaderboard, onlineId } from '../../net/client';
import { profile } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import type { LeaderboardRow } from '../../../shared/protocol';
import { BOARDS, top, boardLive, type Period } from '../../net/boards';
import { segmented } from './play';

type Tab = 'global' | 'friends' | 'weekly' | 'monthly' | 'byWinRate';
const TABS: Tab[] = ['global', 'friends', 'weekly', 'monthly', 'byWinRate'];
let lastTab: Tab = 'global';

type Section = 'boards' | 'online';
let lastSection: Section = 'boards';
let lastBoard = BOARDS[0].id;
let lastPeriod: Period = 'all';
const PERIOD_KEY: Record<Period, Key> = { all: 'allTime', week: 'thisWeek', day: 'today' };

export function leaderboardScreen() {
  const body = h('div', { class: 'stack' });
  const show = (s: Section) => { lastSection = s; body.replaceChildren(s === 'boards' ? globalBoards() : onlineRanks()); };
  show(lastSection);
  return h('section', { class: 'ranks' },
    segmented<Section>([{ value: 'boards', label: t('globalBoards') }, { value: 'online', label: t('onlineRanks') }], lastSection, show),
    body);
}

/** Baniantree global leaderboards (shared SDK). */
function globalBoards() {
  const boardChips = h('div', { class: 'chips', role: 'tablist', 'aria-label': t('globalBoards') });
  const periodChips = h('div', { class: 'chips small', role: 'tablist' });
  const head = h('div', { class: 'card lb-head' });
  const list = h('div', { class: 'lb-list', 'aria-live': 'polite' });
  let seq = 0;

  const load = async () => {
    const my = ++seq;
    const b = BOARDS.find((x) => x.id === lastBoard) ?? BOARDS[0];
    if (!b.periods.includes(lastPeriod)) lastPeriod = b.periods[0];
    boardChips.replaceChildren(...BOARDS.map((x) => h('button', {
      class: `chip ${x.id === b.id ? 'on' : ''}`, role: 'tab', 'aria-selected': String(x.id === b.id),
      onclick: () => { audio.play('click'); lastBoard = x.id; load(); },
    }, t(x.title))));
    periodChips.replaceChildren(...b.periods.map((pd) => h('button', {
      class: `chip ${pd === lastPeriod ? 'on' : ''}`, role: 'tab', 'aria-selected': String(pd === lastPeriod),
      onclick: () => { audio.play('click'); lastPeriod = pd; load(); },
    }, t(PERIOD_KEY[pd]))));
    list.replaceChildren(...Array.from({ length: 5 }, () => h('div', { class: 'lb-row skeleton' })));
    const res = await top(b.id, lastPeriod);
    if (my !== seq) return;
    const best = res.me?.value ?? res.local;
    head.replaceChildren(
      h('div', null, h('strong', null, t(b.title)), h('small', { class: 'muted block' }, t(b.sub))),
      h('div', { class: 'big-num' }, h('strong', null, best !== null && best !== undefined ? best.toLocaleString() : '—'),
        h('small', null, res.me ? `${t('rank')} #${res.me.rank}` : t('yourBest'))));
    if (!res.entries.length) {
      list.replaceChildren(h('div', { class: 'card center-col empty' }, icon('trophy', 36),
        h('p', null, boardLive(b.id) ? (res.online ? t('noScores') : res.note ?? t('offline')) : t('boardSoon'))));
      return;
    }
    list.replaceChildren(...res.entries.map((r, i) => h('div', { class: `lb-row ${r.mine ? 'me' : ''} ${r.rank <= 3 ? `top${r.rank}` : ''}` },
      h('span', { class: 'lb-rank' }, String(r.rank || i + 1)),
      r.photo ? h('img', { class: 'lb-avatar', src: r.photo, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'lb-avatar ph' }, (r.name || '?').slice(0, 1).toUpperCase()),
      h('span', { class: 'lb-name' }, h('strong', null, r.name)),
      h('span', { class: 'lb-rating' }, r.value.toLocaleString()))));
  };
  load();
  return h('div', { class: 'stack' }, boardChips, periodChips, head, list,
    h('p', { class: 'muted small center' }, t('boardsNote')));
}

function onlineRanks() {
  const list = h('div', { class: 'lb-list', 'aria-live': 'polite' });
  const tabs = h('div', { class: 'chips', role: 'tablist' });

  const load = async (tab: Tab) => {
    lastTab = tab;
    tabs.replaceChildren(...TABS.map((x) => h('button', {
      class: `chip ${x === tab ? 'on' : ''}`, role: 'tab', 'aria-selected': String(x === tab),
      onclick: () => { audio.play('click'); load(x); },
    }, t(x as Key))));
    list.replaceChildren(...Array.from({ length: 6 }, () => h('div', { class: 'lb-row skeleton' })));
    const me = profile.value;
    try {
      const myId = await onlineId(me.id);
      let rows: LeaderboardRow[];
      if (tab === 'friends') {
        const ids = [myId, ...me.friends.map((f) => f.id)];
        rows = me.friends.length ? await fetchLeaderboard('all', 'rating', ids) : [];
      } else if (tab === 'byWinRate') rows = await fetchLeaderboard('all', 'winrate');
      else rows = await fetchLeaderboard(tab === 'weekly' ? 'week' : tab === 'monthly' ? 'month' : 'all', 'rating');
      if (!rows.length) {
        list.replaceChildren(h('div', { class: 'card center-col empty' }, icon('trophy', 36),
          h('p', null, tab === 'friends' ? t('friendsEmpty') : t('empty'))));
        return;
      }
      list.replaceChildren(...rows.map((r, i) => h('div', { class: `lb-row ${r.id === myId ? 'me' : ''} ${i < 3 ? `top${i + 1}` : ''}` },
        h('span', { class: 'lb-rank' }, String(i + 1)),
        h('img', { class: 'lb-avatar', src: avatarUrl(r.avatar), alt: '' }),
        h('span', { class: 'lb-name' }, h('strong', null, r.name), h('small', null, `${tr('{0}W · {1}L', r.wins, r.losses)} · ${Math.round(r.winRate * 100)}%`)),
        h('span', { class: 'lb-rating' }, tab === 'byWinRate' ? `${Math.round(r.winRate * 100)}%` : tab === 'weekly' || tab === 'monthly' ? `${r.wins}W` : String(r.rating)))));
    } catch {
      list.replaceChildren(h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36),
        h('p', null, t('offline')), h('small', { class: 'muted' }, t('ranksFromOnline')),
        btn(t('retry'), () => load(tab), { cls: 'small', icon: 'reset' })));
    }
  };

  load(lastTab);
  const p = profile.value;
  return h('div', { class: 'stack' },
    h('div', { class: 'card me-card' },
      h('img', { class: 'me-avatar lg', src: avatarUrl(p.avatar), alt: '' }),
      h('div', null, h('strong', null, p.name), h('small', { class: 'muted block' }, `${p.wins} ${t('wins')} · ${p.games} ${t('games')}`)),
      h('div', { class: 'big-num' }, h('strong', null, String(p.rating)), h('small', null, t('rating')))),
    tabs, list);
}
