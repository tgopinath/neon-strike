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

const SHORT = ['Rookie', 'Easy', 'Med', 'Hard', 'Pro', 'Max'];
const diffPicker = (value: number, onChange: (v: number) => void) =>
  segmented(DIFFICULTIES.map((_, i) => ({ value: i, label: SHORT[i] })), value, onChange);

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
    h('strong', null, m.name),
    h('small', null, m.desc),
    featured.includes(m.id) ? h('span', { class: 'mut-badge' }, '1.5× rewards') : null);
  }));

  const body = h('div', { class: 'stack' });
  const startBtn = btn('Start match', () => {
    if (!cfg.picks.length) return;
    const isFeatured = cfg.picks.every((p) => featured.includes(p as never));
    nav.play({
      mode: 'arena', difficulty: cfg.difficulty, winScore: cfg.winScore, timer: 0, suddenDeath: false,
      mutators: [...cfg.picks], featured: isFeatured,
      opponent: { name: 'Arena Bot', avatar: 'a5', tag: `AI · ${DIFFICULTIES[cfg.difficulty].name}` },
    });
  }, { cls: 'primary big', icon: 'play' });

  function redraw() {
    const others = MUTATORS.map((m) => m.id).filter((id) => !featured.includes(id));
    startBtn.disabled = !cfg.picks.length;
    body.replaceChildren(
      h('div', { class: 'card hero-card purple' },
        h('h2', null, `Arena · Week ${weekIndex() + 1}`),
        h('p', { class: 'muted' }, `Pick one or two mutators. This week’s playlist earns 1.5× XP and coins. Rotates in ${rot.days}d ${rot.hours}h.`)),
      h('h2', { class: 'section-h' }, icon('calendar', 18), ' This week'),
      grid(featured),
      h('h2', { class: 'section-h' }, 'All mutators'),
      grid(others),
      h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', null, 'Opponent'), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); })),
        h('div', { class: 'field' }, h('label', null, 'First to'),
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
        ? { name: `${p.name}’s Shadow`, avatar: p.avatar, tag: `Learned from ${shadow.value.matches} match${shadow.value.matches === 1 ? '' : 'es'}` }
        : { name: r!.name, avatar: r!.avatar, tag: `${r!.title} · ${DIFFICULTIES[cfg.difficulty].name}` },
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
        h('div', null, h('strong', null, 'Your Shadow'),
          h('small', { class: 'muted block' }, ready ? `An AI that plays like you · learned from ${sh.matches} match${sh.matches === 1 ? '' : 'es'}` : 'Play any match against the computer first: your Shadow learns from how you play.'))),
      ready ? h('div', { class: 'trait-grid' }, ...shadowTraits().map((t) => h('div', null, h('small', null, t.label), h('strong', null, t.value)))) : null),
      h('h2', { class: 'section-h' }, 'Rivals'),
      ...RIVALS.map((r) => h('button', {
        class: `rival-card ${cfg.rival === r.id ? 'on' : ''}`, style: `--c:${r.color}`,
        role: 'radio', 'aria-checked': String(cfg.rival === r.id), onclick: () => pick(r.id),
      },
      h('div', { class: 'rival-top' },
        h('img', { class: 'rival-av', src: avatarUrl(r.avatar), alt: '' }),
        h('div', null, h('strong', null, `${r.name}`), h('small', { class: 'muted block' }, r.title)),
        h('span', { class: 'rival-ico' }, icon(r.icon, 22))),
      h('p', { class: 'muted small' }, r.desc))),
      cfg.rival !== 'shadow' ? h('div', { class: 'card stack' },
        h('div', { class: 'field' }, h('label', null, 'Skill level'), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); }))) : null,
      h('div', { class: 'sticky-cta' }, btn('Start match', start, { cls: 'primary big', icon: 'play', disabled: cfg.rival === 'shadow' && !ready })),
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
      h('h2', null, 'Beat Strike · 124 BPM'),
      h('p', { class: 'muted' }, 'The table pulses with the music. Hit the puck on the beat to raise your goal value: ×2, ×3, up to ×4. An off-beat hit or a goal against resets it.')),
    h('ul', { class: 'how-list card' },
      h('li', null, icon('music', 18), 'Listen for the kick drum, or watch the ring pulse from centre ice.'),
      h('li', null, icon('flame', 18), 'Chain on-beat hits, then score while your multiplier is high.'),
      h('li', null, icon('phone', 18), 'Best with sound on. Phones buzz on every on-beat hit.')),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, 'Opponent'), diffPicker(cfg.difficulty, (v) => { cfg.difficulty = v; persist(); })),
      h('div', { class: 'field' }, h('label', null, 'Points to win'),
        segmented([8, 10, 15].map((v) => ({ value: v, label: String(v) })), cfg.winScore, (v) => { cfg.winScore = v; persist(); }))),
    h('div', { class: 'sticky-cta' }, btn('Start match', () => nav.play({
      mode: 'beat', beat: true, difficulty: cfg.difficulty, winScore: cfg.winScore, timer: 0, suddenDeath: false,
      opponent: { name: 'DJ Volt', avatar: 'a3', tag: `AI · ${DIFFICULTIES[cfg.difficulty].name}` },
    }), { cls: 'primary big', icon: 'music' })));
}
