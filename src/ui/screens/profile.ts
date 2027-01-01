import { h, icon, toast } from '../dom';
import { t } from '../../core/i18n';
import { profile, levelInfo, ACHIEVEMENTS } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import type { Nav } from '../app';
import { tr } from '../../core/text';

export function profileScreen(nav: Nav) {
  const p = profile.value;
  const lv = levelInfo(p.xp);
  const name = h('input', {
    class: 'input name-input', value: p.name, maxlength: '16', 'aria-label': t('username'),
    onchange: () => {
      const v = name.value.trim().replace(/\s+/g, ' ');
      if (v.length < 3) { toast(tr('Name needs at least 3 characters'), 'bad'); name.value = profile.value.name; return; }
      profile.set({ name: v });
      toast(tr('Name saved'), 'good');
    },
  }) as HTMLInputElement;
  const winPct = p.games ? Math.round((p.wins / p.games) * 100) : 0;
  const stat = (v: string | number, l: string) => h('div', { class: 'stat' }, h('strong', null, String(v)), h('small', null, l));

  return h('section', { class: 'profile' },
    h('div', { class: 'card profile-head' },
      h('button', { class: 'avatar-edit', onclick: () => nav.go('/locker?cat=avatar'), 'aria-label': tr('Change avatar') },
        h('img', { src: avatarUrl(p.avatar), alt: '' }), h('span', null, icon('palette', 16))),
      h('div', { class: 'field grow' }, h('label', null, t('username')), name),
      h('div', { class: 'level-row' },
        h('span', { class: 'lvl-badge' }, String(lv.level)),
        h('div', { class: 'grow' }, h('div', { class: 'xp-bar' }, h('i', { style: `width:${Math.round(lv.pct * 100)}%` })),
          h('small', { class: 'muted' }, tr('{0} / {1} XP to level {2}', lv.into, lv.need, lv.level + 1))))),
    h('h2', { class: 'section-h' }, t('stats')),
    h('div', { class: 'stats-grid' },
      stat(p.games, t('games')), stat(p.wins, t('wins')), stat(p.losses, t('losses')),
      stat(`${winPct}%`, t('winRate')), stat(p.bestStreak, t('bestStreak')), stat(p.goalsFor, tr('Goals'))),
    h('h2', { class: 'section-h' }, `${t('achievements')} · ${p.achievements.length}/${ACHIEVEMENTS.length}`),
    h('div', { class: 'ach-list' }, ...ACHIEVEMENTS.map((a) => {
      const got = p.achievements.includes(a.id);
      return h('div', { class: `ach ${got ? 'got' : ''}` },
        h('span', { class: 'ach-ico' }, icon(got ? 'trophy' : 'lock', 20)),
        h('span', { class: 'grow' }, h('strong', null, tr(a.name)), h('small', null, tr(a.desc))),
        h('span', { class: 'ach-coins' }, icon('coin', 14), String(a.coins)));
    })),
  );
}
