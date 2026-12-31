import { h, btn, icon } from '../dom';
import { t, type Key } from '../../core/i18n';
import { audio } from '../../audio/audio';
import { fetchLeaderboard, onlineId } from '../../net/client';
import { profile } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import type { LeaderboardRow } from '../../../shared/protocol';

type Tab = 'global' | 'friends' | 'weekly' | 'monthly' | 'byWinRate';
const TABS: Tab[] = ['global', 'friends', 'weekly', 'monthly', 'byWinRate'];
let lastTab: Tab = 'global';

export function leaderboardScreen() {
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
          h('p', null, tab === 'friends' ? 'Players you meet online appear here.' : t('empty'))));
        return;
      }
      list.replaceChildren(...rows.map((r, i) => h('div', { class: `lb-row ${r.id === myId ? 'me' : ''} ${i < 3 ? `top${i + 1}` : ''}` },
        h('span', { class: 'lb-rank' }, String(i + 1)),
        h('img', { class: 'lb-avatar', src: avatarUrl(r.avatar), alt: '' }),
        h('span', { class: 'lb-name' }, h('strong', null, r.name), h('small', null, `${r.wins}W · ${r.losses}L · ${Math.round(r.winRate * 100)}%`)),
        h('span', { class: 'lb-rating' }, tab === 'byWinRate' ? `${Math.round(r.winRate * 100)}%` : tab === 'weekly' || tab === 'monthly' ? `${r.wins}W` : String(r.rating)))));
    } catch {
      list.replaceChildren(h('div', { class: 'card center-col state-error' }, icon('wifiOff', 36),
        h('p', null, t('offline')), h('small', { class: 'muted' }, 'Rankings come from online matches.'),
        btn(t('retry'), () => load(tab), { cls: 'small', icon: 'reset' })));
    }
  };

  load(lastTab);
  const p = profile.value;
  return h('section', { class: 'ranks' },
    h('div', { class: 'card me-card' },
      h('img', { class: 'me-avatar lg', src: avatarUrl(p.avatar), alt: '' }),
      h('div', null, h('strong', null, p.name), h('small', { class: 'muted block' }, `${p.wins} ${t('wins')} · ${p.games} ${t('games')}`)),
      h('div', { class: 'big-num' }, h('strong', null, String(p.rating)), h('small', null, t('rating')))),
    tabs, list);
}
