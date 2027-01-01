// Arena (weekly mutator playlist), Rivals (personalities + your Shadow) and
// Beat Strike setup screens.
import { h, btn, icon } from '../dom';
import { load, save } from '../../core/storage';
import { audio } from '../../audio/audio';
import { DIFFICULTIES } from '../../game/ai';
import { MUTATORS, weeklyPlaylist, weekIndex, nextRotation, mutator } from '../../game/mutators';
import { RIVALS, shadow, shadowTraits, shadowSkill, rivalLevel } from '../../game/rivals';
import { segmented } from './play';
import { avatarUrl } from '../../progression/cosmetics';
import { profile } from '../../progression/profile';
import type { Nav } from '../app';
import { tr } from '../../core/text';

const SHORT = ['Rookie', 'Easy', 'Med', 'Hard', 'Pro', 'Max'];
const diffPicker = (value: number, onChange: (v: number) => void) =>
  segmented(DIFFICULTIES.map((_, i) => ({ value: i, label: tr(SHORT[i]) })), value, onChange);

// ---------------------------------------------------------------- arena
export function arenaScreen(nav: Nav) {
  const cfg = load('arena-cfg', { picks: [] as string[], difficulty: 2, winScore: 5 });
  const featured = weeklyPlaylist();
  if (!cfg.picks.length) cfg.picks = [featured[0]];
  const rot = nextRotation();
  const persist = () => save('arena-cfg', cfg);

  const grid = (ids: string[]) => h('div', { class: 'mut-grid' }, ...ids.map((id) => {
    const m = mutator(id)!;
    const on = cfg.picks.includes(id);
    return h('button', {
      class: `mut-card ${on ? 'on' : ''}`, style: `--c:${m.color}`, role: 'checkbox', 'aria-checked': String(on),
      onclick: () => {
        audio.play('click');
        if (on) cfg.picks = cfg.picks.filter((x) => x !== id);
        else cfg.picks = [...cfg.picks, id].slice(-2);
        persist(); redraw();
      },
    },
    h('span', { class: 'mut-ico' }, icon(m.icon, 26)),
    h('strong', null, tr(m.name)),
    h('small', null, tr(m.desc)),
    featured.includes(m.id) ? h('span', { class: 'mut-badge' }, tr('1.5× rewards')) : null);
  }));

  const body = h('div', { class: 'stack' });
  const startBtn = btn(tr('Start match'), () => {
    if (!cfg.picks.length) return;
    const isFeatured = cfg.picks.every((p) => featured.includes(p as never));
    nav.play({
      mode: 'arena', difficulty: cfg.difficulty, winScore: cfg.winScore, timer: 0, suddenDeath: false,
      mutators: [...cfg.picks], featured: isFeatured,
      opponent: { name: tr('Arena Bot'), avatar: 'a5', tag: tr('AI · {0}', tr(DIFFICULTIES[cfg.difficulty].name)) },
    });
  }, { cls: 'primary big', icon: 'play' });

  function redraw() {
    const others = MUTATORS.map((m) => m.id).filter((id) => !featured.includes(id));
    startBtn.disabled = !cfg.picks.length;
    body.replaceChildren(
      h('div', { class: 'card hero-card purple' },
        h('h2', null, tr('Arena · Week {0}', weekIndex() + 1)),
        h('p', { class: 'muted' }, tr('Pick one or two mutators. This week’s playlist earns 1.5× XP and coins. Rotates in {0}d {1}h.', rot.days, rot.hours))),
      h('h2', { class: 'section-h' }, icon('calendar', 18), ' ' + tr('This week')),
      grid(featured),
      h('h2', { class: 'section-h' }, tr('All mutators')),
      grid(others),
      h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', null, tr('Opponent')), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); })),
        h('div', { class: 'field' }, h('label', null, tr('First to')),
          segmented([3, 5, 7].map((v) => ({ value: v, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; persist(); }))),
      h('div', { class: 'sticky-cta' }, startBtn));
  }
  redraw();
  return h('section', { class: 'setup arena' }, body);
}

// ---------------------------------------------------------------- rivals
export function rivalsScreen(nav: Nav) {
  const cfg = load('rival-cfg', { rival: 'turtle', difficulty: 2, winScore: 7 });
  const persist = () => save('rival-cfg', cfg);
  const body = h('div', { class: 'stack' });
  const p = profile.value;

  function start() {
    const isShadow = cfg.rival === 'shadow';
    const r = RIVALS.find((x) => x.id === cfg.rival);
    const diff = isShadow ? Math.round(shadowSkill() * 5) : cfg.difficulty;
    nav.play({
      mode: 'rival', difficulty: diff, winScore: cfg.winScore, timer: 0, suddenDeath: false,
      aiLevel: rivalLevel(cfg.rival, cfg.difficulty), rivalId: cfg.rival,
      opponent: isShadow
        ? { name: tr('{0}’s Shadow', p.name), avatar: p.avatar, tag: shadow.value.matches === 1 ? tr('Learned from 1 match') : tr('Learned from {0} matches', shadow.value.matches) }
        : { name: r!.name, avatar: r!.avatar, tag: `${tr(r!.title)} · ${tr(DIFFICULTIES[cfg.difficulty].name)}` },
    });
  }

  function redraw() {
    const sh = shadow.value;
    const ready = sh.matches > 0;
    const pick = (id: string) => { audio.play('click'); cfg.rival = id; persist(); redraw(); };
    body.replaceChildren(...([
      h('button', {
        class: `rival-card shadow ${cfg.rival === 'shadow' ? 'on' : ''}`, disabled: !ready,
        role: 'radio', 'aria-checked': String(cfg.rival === 'shadow'), onclick: () => pick('shadow'),
      },
      h('div', { class: 'rival-top' },
        h('span', { class: 'shadow-av' }, h('img', { src: avatarUrl(p.avatar), alt: '' }), icon('ghost', 18)),
        h('div', null, h('strong', null, tr('Your Shadow')),
          h('small', { class: 'muted block' }, ready ? sh.matches === 1 ? tr('An AI that plays like you · learned from 1 match') : tr('An AI that plays like you · learned from {0} matches', sh.matches) : tr('Play any match against the computer first: your Shadow learns from how you play.')))),
      ready ? h('div', { class: 'trait-grid' }, ...shadowTraits().map((t) => h('div', null, h('small', null, tr(t.label)), h('strong', null, tr(t.value))))) : null),
      h('h2', { class: 'section-h' }, tr('Rivals')),
      ...RIVALS.map((r) => h('button', {
        class: `rival-card ${cfg.rival === r.id ? 'on' : ''}`, style: `--c:${r.color}`,
        role: 'radio', 'aria-checked': String(cfg.rival === r.id), onclick: () => pick(r.id),
      },
      h('div', { class: 'rival-top' },
        h('img', { class: 'rival-av', src: avatarUrl(r.avatar), alt: '' }),
        h('div', null, h('strong', null, `${r.name}`), h('small', { class: 'muted block' }, tr(r.title))),
        h('span', { class: 'rival-ico' }, icon(r.icon, 22))),
      h('p', { class: 'muted small' }, tr(r.desc)))),
      cfg.rival !== 'shadow' ? h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', null, tr('Skill level')), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); }))) : null,
      h('div', { class: 'sticky-cta' }, btn(tr('Start match'), start, { cls: 'primary big', icon: 'play', disabled: cfg.rival === 'shadow' && !ready })),
] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x));
  }
  if (cfg.rival === 'shadow' && !shadow.value.matches) cfg.rival = 'turtle';
  redraw();
  return h('section', { class: 'setup rivals' }, body);
}

// ---------------------------------------------------------------- beat
export function beatScreen(nav: Nav) {
  const cfg = load('beat-cfg', { difficulty: 2, winScore: 10 });
  const persist = () => save('beat-cfg', cfg);
  return h('section', { class: 'setup beat' },
    h('div', { class: 'card hero-card beat-hero' },
      h('div', { class: 'beat-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i')),
      h('h2', null, tr('Beat Strike · 124 BPM')),
      h('p', { class: 'muted' }, tr('The table pulses with the music. Hit the puck on the beat to raise your goal value: ×2, ×3, up to ×4. An off-beat hit or a goal against resets it.'))),
    h('ul', { class: 'how-list card' },
      h('li', null, icon('music', 18), tr('Listen for the kick drum, or watch the ring pulse from centre ice.')),
      h('li', null, icon('flame', 18), tr('Chain on-beat hits, then score while your multiplier is high.')),
      h('li', null, icon('phone', 18), tr('Best with sound on. Phones buzz on every on-beat hit.'))),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, tr('Opponent')), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); })),
      h('div', { class: 'field' }, h('label', null, tr('Points to win')),
        segmented([8, 10, 15].map((v) => ({ value: v, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; persist(); }))),
    h('div', { class: 'sticky-cta' }, btn(tr('Start match'), () => nav.play({
      mode: 'beat', beat: true, difficulty: cfg.difficulty, winScore: cfg.winScore, timer: 0, suddenDeath: false,
      opponent: { name: tr('DJ Volt'), avatar: 'a3', tag: tr('AI · {0}', tr(DIFFICULTIES[cfg.difficulty].name)) },
    }), { cls: 'primary big', icon: 'music' })));
}
