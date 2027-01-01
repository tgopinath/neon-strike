import { h, btn } from '../dom';
import { t } from '../../core/i18n';
import { load, save } from '../../core/storage';
import { audio } from '../../audio/audio';
import { DIFFICULTIES } from '../../game/ai';
import { WIN_SCORES } from '../../../shared/constants';
import type { Nav } from '../app';
import { tr } from '../../core/text';

const DESC = ['diff0', 'diff1', 'diff2', 'diff3', 'diff4', 'diff5'] as const;
const COINS = [10, 20, 35, 50, 80, 120];
const AI_NAMES = ['Rookie-01', 'Spark', 'Vector', 'Nightshade', 'Overclock', 'OMEGA'];
const AI_AVATARS = ['a6', 'a3', 'a2', 'a4', 'a9', 'a10'];

export function segmented<T extends string | number>(opts: { value: T; label: string }[], value: T, onChange: (v: T) => void) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup' });
  const render = (v: T) => wrap.replaceChildren(...opts.map((o) =>
    h('button', {
      class: `seg ${o.value === v ? 'on' : ''}`, role: 'radio', 'aria-checked': String(o.value === v),
      onclick: () => { audio.play('click'); onChange(o.value); render(o.value); },
    }, o.label)));
  render(value);
  return wrap;
}

export function toggle(label: string, value: boolean, onChange: (v: boolean) => void, disabled = false) {
  const b = h('button', {
    class: `switch ${value ? 'on' : ''}`, role: 'switch', 'aria-checked': String(value), disabled,
    onclick: () => { value = !value; b.classList.toggle('on', value); b.setAttribute('aria-checked', String(value)); audio.play('click'); onChange(value); },
  }, h('i'));
  return h('label', { class: 'field-row' }, h('span', null, label), b);
}

export function matchOptions(cfg: { winScore: number; timer: number; suddenDeath: boolean }, onChange: () => void) {
  let sdRow: HTMLElement;
  const mkSd = () => toggle(t('suddenDeath'), cfg.suddenDeath, (v) => { cfg.suddenDeath = v; onChange(); }, cfg.timer === 0);
  const box = h('div', { class: 'card stack' },
    h('div', { class: 'field' }, h('label', null, t('winScore')),
      segmented(WIN_SCORES.map((v) => ({ value: v as number, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; onChange(); })),
    h('div', { class: 'field' }, h('label', null, t('timer')),
      segmented([{ value: 0, label: t('off') }, { value: 120, label: '2:00' }, { value: 180, label: '3:00' }, { value: 300, label: '5:00' }], cfg.timer,
        (v) => { cfg.timer = v; onChange(); const n = mkSd(); sdRow.replaceWith(n); sdRow = n; })),
    (sdRow = mkSd()));
  return box;
}

export function playScreen(nav: Nav) {
  const cfg = load('single-cfg', { difficulty: 2, winScore: 7, timer: 0, suddenDeath: true, powerups: false });
  const persist = () => save('single-cfg', cfg);

  const list = h('div', { class: 'diff-list', role: 'radiogroup', 'aria-label': t('chooseDifficulty') });
  const renderList = () => list.replaceChildren(...DIFFICULTIES.map((d, i) =>
    h('button', {
      class: `diff ${cfg.difficulty === i ? 'on' : ''} d${i}`, role: 'radio', 'aria-checked': String(cfg.difficulty === i),
      onclick: () => { audio.play('click'); cfg.difficulty = i; persist(); renderList(); },
    },
    h('span', { class: 'diff-pips' }, ...Array.from({ length: 6 }, (_, k) => h('i', { class: k <= i ? 'lit' : '' }))),
    h('span', { class: 'diff-text' }, h('strong', null, tr(d.name)), h('small', null, t(DESC[i]))),
    h('span', { class: 'diff-reward' }, `+${COINS[i]}`))));
  renderList();

  return h('section', { class: 'setup' },
    h('h2', { class: 'section-h' }, t('chooseDifficulty')),
    list,
    matchOptions(cfg, persist),
    powerCard(cfg.powerups, (v) => { cfg.powerups = v; persist(); }),
    h('div', { class: 'sticky-cta' },
      btn(t('start'), () => {
        nav.play({
          mode: 'single', difficulty: cfg.difficulty, winScore: cfg.winScore, timer: cfg.timer, suddenDeath: cfg.suddenDeath, powerups: cfg.powerups,
          opponent: { name: AI_NAMES[cfg.difficulty], avatar: AI_AVATARS[cfg.difficulty], tag: tr('AI · {0}', tr(DIFFICULTIES[cfg.difficulty].name)) },
        });
      }, { cls: 'primary big', icon: 'play' })),
  );
}

export function practiceScreen(nav: Nav) {
  const cfg = load('practice-cfg', { opponent: 'moving' as 'moving' | 'stationary', speed: 1 });
  const speedVal = h('output', null, `${cfg.speed.toFixed(1)}×`);
  const slider = h('input', {
    type: 'range', min: '0.5', max: '1.6', step: '0.1', value: String(cfg.speed), 'aria-label': t('puckSpeed'),
    oninput: () => { cfg.speed = Number(slider.value); speedVal.textContent = `${cfg.speed.toFixed(1)}×`; save('practice-cfg', cfg); },
  }) as HTMLInputElement;
  return h('section', { class: 'setup' },
    h('div', { class: 'card hero-card green' },
      h('h2', null, t('practice')),
      h('p', { class: 'muted' }, tr('Unlimited play with no timer. Reset the puck any time and tune its speed — change both mid-session from the bar above your mallet.'))),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, t('opponent')),
        segmented([{ value: 'moving', label: t('moving') }, { value: 'stationary', label: t('stationary') }], cfg.opponent,
          (v) => { cfg.opponent = v as 'moving' | 'stationary'; save('practice-cfg', cfg); })),
      h('div', { class: 'field' }, h('label', null, t('puckSpeed'), ' ', speedVal), slider)),
    h('div', { class: 'sticky-cta' },
      btn(t('start'), () => nav.play({
        mode: 'practice', difficulty: 2, winScore: 0, timer: 0, suddenDeath: false,
        practice: { ...cfg },
        opponent: { name: tr('Training Bot'), avatar: 'a8', tag: cfg.opponent === 'stationary' ? t('stationary') : t('moving') },
      }), { cls: 'primary big', icon: 'play' })),
  );
}

/** Power-ups switch with a short legend of the four pickups. */
export function powerCard(value: boolean, onChange: (v: boolean) => void) {
  const kinds = [['big', 'pwBig', 'pwBigDesc'], ['split', 'pwSplit', 'pwSplitDesc'], ['freeze', 'pwFreeze', 'pwFreezeDesc'], ['magnet', 'pwMagnet', 'pwMagnetDesc']] as const;
  return h('div', { class: 'card stack power-card' },
    toggle(t('powerups'), value, onChange),
    h('ul', { class: 'power-legend' }, ...kinds.map(([k, name, desc]) => h('li', { class: `pw-${k}` },
      h('i', { class: 'pw-dot' }), h('strong', null, t(name)), h('small', { class: 'muted' }, t(desc))))),
    h('p', { class: 'muted small' }, t('pwHow')));
}
