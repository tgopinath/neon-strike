import { h, icon, toast } from '../dom';
import { spritePath } from '../../game/assets';
import { t } from '../../core/i18n';
import { audio } from '../../audio/audio';
import { profile, owns, buy, equip, levelInfo } from '../../progression/profile';
import { CATALOG, CATEGORY_LABEL, avatarUrl, type Category, type Item, type Theme } from '../../progression/cosmetics';
import { tr } from '../../core/text';

let lastCat: Category = 'theme';

function preview(it: Item): HTMLElement {
  switch (it.cat) {
    case 'puck': return h('img', { class: 'pv-sprite', src: `assets/${spritePath('puck', it.id)}`, alt: '' });
    case 'mallet': return h('img', { class: 'pv-sprite', src: `assets/${spritePath('mallet', it.id)}`, alt: '' });
    case 'avatar': return h('img', { class: 'pv-avatar', src: avatarUrl(it.id), alt: '' });
    case 'theme': {
      const th = it as Theme;
      return h('div', { class: 'pv-table', style: `--a:${th.primary};--b:${th.secondary}` }, h('i'), h('b'));
    }
    case 'trail': return h('div', { class: `pv-trail ${it.id}`, style: `--a:${it.color};--b:${it.color2 ?? it.color}` }, h('i'), h('i'), h('i'), h('i'), h('i'));
    case 'goal': return h('div', { class: `pv-goal ${it.id}`, style: `--a:${it.color}` }, h('i'), h('b'));
  }
}

export function lockerScreen(_nav: unknown, params: URLSearchParams) {
  const pc = params.get('cat') as Category | null;
  if (pc && pc in CATALOG) lastCat = pc;
  const chips = h('div', { class: 'chips', role: 'tablist' });
  const grid = h('div', { class: 'locker-grid' });
  const note = h('p', { class: 'muted small center' }, tr('Cosmetics are visual only — they never change puck physics or AI.'));

  const render = () => {
    const p = profile.value;
    const level = levelInfo(p.xp).level;
    chips.replaceChildren(...(Object.keys(CATALOG) as Category[]).map((c) => h('button', {
      class: `chip ${c === lastCat ? 'on' : ''}`, role: 'tab', 'aria-selected': String(c === lastCat),
      onclick: () => { audio.play('click'); lastCat = c; render(); },
    }, tr(CATEGORY_LABEL[c]))));
    grid.replaceChildren(...CATALOG[lastCat].map((it) => {
      const own = owns(it.cat, it.id);
      const equipped = it.cat === 'avatar' ? p.avatar === it.id : p.equipped[it.cat] === it.id;
      const locked = !own && level < it.level;
      let action: HTMLElement;
      if (equipped) action = h('span', { class: 'item-state on' }, t('equipped'));
      else if (own) action = h('button', { class: 'btn small', onclick: () => { audio.play('click'); equip(it.cat, it.id); render(); } }, t('equip'));
      else if (locked) action = h('span', { class: 'item-state' }, icon('lock', 14), `${t('level')} ${it.level}`);
      else action = h('button', {
        class: `btn small buy ${p.coins < it.price ? 'poor' : ''}`,
        onclick: () => {
          const r = buy(it.cat, it.id);
          if (r === 'ok') { audio.play('reward'); equip(it.cat, it.id); toast(tr('{0} unlocked', tr(it.name)), 'good'); }
          else { audio.play('click'); toast(r === 'coins' ? tr('Need {0} more coins', it.price - p.coins) : tr('Reach level {0}', it.level), 'bad'); }
          render();
        },
      }, icon('coin', 14), String(it.price));
      return h('div', { class: `item ${equipped ? 'equipped' : ''} ${locked ? 'locked' : ''}` },
        h('div', { class: 'item-pv' }, preview(it)), h('strong', { class: 'item-name' }, tr(it.name)), action);
    }));
  };
  render();
  return h('section', { class: 'locker' }, chips, grid, note);
}
