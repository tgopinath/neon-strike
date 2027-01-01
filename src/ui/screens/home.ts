import { h, icon, type IconName } from '../dom';
import { t, type Key } from '../../core/i18n';
import { tr } from '../../core/text';
import { audio } from '../../audio/audio';
import { profile, levelInfo, dailyStatus } from '../../progression/profile';
import type { Nav } from '../app';
import { todayState, squares } from './dailyshot';
import { dayNumber } from '../../../shared/daily';
import { weeklyPlaylist, mutator } from '../../game/mutators';

export function homeScreen(nav: Nav) {
  const p = profile.value;
  const lv = levelInfo(p.xp);
  const daily = dailyStatus();

  const tile = (label: Key, sub: string, ic: IconName, path: string, cls = '') =>
    h('button', { class: `tile ${cls}`, onclick: () => { audio.play('click'); path === 'daily' ? nav.daily() : nav.go(path); } },
      h('span', { class: 'tile-ico' }, icon(ic, 26)),
      h('span', { class: 'tile-text' }, h('strong', null, t(label)), h('small', null, sub)),
      path === 'daily' && daily.claimable ? h('span', { class: 'badge' }, '!') : null);

  const shot = todayState();
  const solved = shot.tries.some((t) => t.ok);
  const shotDone = solved || shot.tries.length >= 3;
  const week = weeklyPlaylist().map((id) => tr(mutator(id)!.name)).join(' · ');
  const dailyCard = h('button', { class: `daily-shot-card ${shotDone ? 'done' : ''}`, onclick: () => { audio.play('click'); nav.go('/shot'); } },
    h('span', { class: 'ds-ico' }, icon('target', 26)),
    h('span', { class: 'tile-text' },
      h('strong', null, `${t('dailyShot')} #${dayNumber()}`),
      h('small', null, shotDone ? (solved ? `${squares(shot.tries)} · ${t('streakWord')} ${shot.streak}` : `${squares(shot.tries)} · ${t('newTomorrow')}`) : shot.tries.length ? `${3 - shot.tries.length} ${t('triesLeft')}` : t('oneShotADay'))),
    h('span', { class: 'ds-cta' }, shotDone ? icon('check', 20) : t('play').toUpperCase()));

  return h('section', { class: 'home' },
    h('div', { class: 'logo' },
      h('img', { class: 'logo-mark', src: 'assets/ui/logo.svg', alt: '' }),
      h('h1', { class: 'wordmark', 'aria-label': 'Neon Strike' },
        h('span', { class: 'w1' }, 'NEON'), h('span', { class: 'w2' }, 'STRIKE')),
      h('p', { class: 'tagline' }, t('tagline'))),
    h('button', { class: 'play-hero', onclick: () => { audio.play('click'); nav.go('/play'); } },
      h('span', { class: 'play-ring' }),
      icon('play', 30),
      h('span', { class: 'play-label' }, h('strong', null, t('play')), h('small', null, t('vsAi')))),
    dailyCard,
    h('div', { class: 'tiles' },
      tile('arena', week, 'orbit', '/arena', 'purple'),
      tile('rivals', t('rivalsSub'), 'ghost', '/rivals', 'green'),
      tile('beatStrike', t('beatSub'), 'music', '/beat', 'gold'),
      tile('party', t('partySub'), 'tv', '/party', 'pink'),
      tile('multiplayer', t('multiSub'), 'users', '/multi', 'pink'),
      tile('tournament', t('tournamentSub'), 'trophy', '/tournament', 'purple'),
      tile('practice', t('practiceSub'), 'target', '/practice', 'green'),
      tile('daily', daily.claimable ? `+${daily.amount} ${t('ready')}` : t('comeBack'), 'gift', 'daily', 'gold')),
    h('div', { class: 'stat-strip' },
      h('div', null, h('strong', null, String(p.wins)), h('small', null, t('wins'))),
      h('div', null, h('strong', null, String(lv.level)), h('small', null, t('level'))),
      h('div', null, h('strong', null, `${lv.into}/${lv.need}`), h('small', null, 'XP')),
      h('div', null, h('strong', null, String(p.bestStreak)), h('small', null, t('bestStreak')))),
  );
}
