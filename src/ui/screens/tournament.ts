// 8-player knockout vs AI: quarter-final (Medium) → semi (Hard) → final (Expert).
import { h, btn, icon, toast } from '../dom';
import { t } from '../../core/i18n';
import { Store } from '../../core/storage';
import { audio } from '../../audio/audio';
import { profile, addCoins, awardAchievement } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import { DIFFICULTIES } from '../../game/ai';
import type { Nav } from '../app';
import { tr } from '../../core/text';

interface Entrant { name: string; avatar: string; you?: boolean }
interface TState {
  active: boolean;
  round: number; // 0 QF, 1 SF, 2 F, 3 done
  rounds: number[][]; // indices into entrants, per round
  entrants: Entrant[];
  result: 'champion' | 'out' | null;
}

const ROUND_DIFF = [2, 3, 4];
const ROUND_NAME = ['Quarter-final', 'Semi-final', 'Final'];
const ROUND_COINS = [40, 80, 0];
const CHAMPION_COINS = 400;
const BOTS: Entrant[] = [
  { name: 'Vector', avatar: 'a2' }, { name: 'Nightshade', avatar: 'a4' }, { name: 'Spark', avatar: 'a3' },
  { name: 'Overclock', avatar: 'a9' }, { name: 'Halo', avatar: 'a8' }, { name: 'Static', avatar: 'a6' }, { name: 'Ember', avatar: 'a7' },
];

const store = new Store<TState>('tournament', { active: false, round: 0, rounds: [], entrants: [], result: null });

function newTournament(): TState {
  const bots = [...BOTS].sort(() => Math.random() - 0.5);
  const p = profile.value;
  const entrants: Entrant[] = [{ name: p.name, avatar: p.avatar, you: true }, ...bots];
  return { active: true, round: 0, rounds: [[0, 1, 2, 3, 4, 5, 6, 7]], entrants, result: null };
}

/** Advance: you won/lost your match; simulate the others. */
function advance(s: TState, won: boolean): TState {
  const cur = s.rounds[s.round];
  const next: number[] = [];
  for (let i = 0; i < cur.length; i += 2) {
    const a = cur[i], b = cur[i + 1];
    if (a === 0 || b === 0) next.push(won ? 0 : a === 0 ? b : a);
    else next.push(Math.random() < 0.5 ? a : b);
  }
  const rounds = [...s.rounds, next];
  if (!won) return { ...s, rounds, round: s.round + 1, result: 'out', active: false };
  if (next.length === 1) return { ...s, rounds, round: 3, result: 'champion', active: false };
  return { ...s, rounds, round: s.round + 1 };
}

export function tournamentScreen(nav: Nav) {
  const root = h('section', { class: 'setup tournament' });

  const render = () => {
    const s = store.value;
    if (!s.active && !s.result) {
      root.replaceChildren(
        h('div', { class: 'card hero-card purple' },
          icon('trophy', 40),
          h('h2', null, tr('Neon Knockout')),
          h('p', { class: 'muted' }, tr('8 pilots, 3 rounds, no second chances. Each round the AI gets tougher: Medium → Hard → Expert.')),
          h('ul', { class: 'prize-list' },
            h('li', null, h('span', null, tr('Win quarter-final')), h('strong', null, `+${ROUND_COINS[0]}`)),
            h('li', null, h('span', null, tr('Win semi-final')), h('strong', null, `+${ROUND_COINS[1]}`)),
            h('li', null, h('span', null, tr('Champion')), h('strong', null, tr('+{0} + trophy', CHAMPION_COINS))))),
        h('div', { class: 'sticky-cta' }, btn(t('enter'), () => { store.set(newTournament()); render(); }, { cls: 'primary big', icon: 'trophy' })));
      return;
    }

    const bracket = h('div', { class: 'bracket' }, ...[0, 1, 2, 3].map((r) => {
      const list = s.rounds[r];
      return h('div', { class: 'b-col' },
        h('small', { class: 'b-head' }, r < 3 ? tr(ROUND_NAME[r]) : t('champion')),
        ...(list ?? Array.from({ length: 8 >> r }, () => -1)).map((idx, i) => {
          const e = idx >= 0 ? s.entrants[idx] : null;
          const lost = s.rounds[r + 1] && idx >= 0 && !s.rounds[r + 1].includes(idx);
          return h('div', { class: `b-slot ${e?.you ? 'you' : ''} ${lost ? 'lost' : ''} ${i % 2 ? 'b2' : 'b1'}` },
            e ? h('img', { src: avatarUrl(e.avatar), alt: '' }) : null, h('span', null, e ? e.name : '—'));
        }));
    }));

    let cta: HTMLElement;
    if (s.result === 'champion') {
      cta = h('div', { class: 'card center-col champion' }, icon('trophy', 46), h('h2', null, t('champion')),
        h('p', { class: 'muted' }, tr('You won the Neon Knockout. +{0} coins.', CHAMPION_COINS)),
        btn(tr('New tournament'), () => { store.set(newTournament()); render(); }, { cls: 'primary', icon: 'reset' }));
    } else if (s.result === 'out') {
      cta = h('div', { class: 'card center-col' }, h('h2', null, t('eliminated')),
        h('p', { class: 'muted' }, tr('Knocked out: {0}. +20 coins for taking part.', tr(ROUND_NAME[s.round - 1]))),
        btn(tr('Try again'), () => { store.set(newTournament()); render(); }, { cls: 'primary', icon: 'reset' }));
    } else {
      const cur = s.rounds[s.round];
      const myIdx = cur.indexOf(0);
      const opp = s.entrants[cur[myIdx % 2 ? myIdx - 1 : myIdx + 1]];
      const diff = ROUND_DIFF[s.round];
      cta = h('div', { class: 'card next-match' },
        h('small', { class: 'muted' }, `${t('round')} ${s.round + 1} · ${tr(ROUND_NAME[s.round])}`),
        h('div', { class: 'vs-row' },
          h('div', { class: 'vs-p blue' }, h('img', { src: avatarUrl(profile.value.avatar), alt: '' }), h('strong', null, t('you'))),
          h('span', { class: 'vs' }, 'VS'),
          h('div', { class: 'vs-p pink' }, h('img', { src: avatarUrl(opp.avatar), alt: '' }), h('strong', null, opp.name), h('small', null, tr(DIFFICULTIES[diff].name)))),
        btn(`${t('play')} · ${t('winScore')} 5`, () => playRound(opp, diff), { cls: 'primary big', icon: 'play' }),
        h('button', { class: 'link-btn', onclick: () => { audio.play('click'); store.set({ active: false, result: null, rounds: [], round: 0 }); render(); } }, tr('Forfeit tournament')));
    }
    root.replaceChildren(cta, h('div', { class: 'card bracket-card' }, bracket));
  };

  const playRound = (opp: Entrant, diff: number) => {
    nav.play({
      mode: 'tournament', difficulty: diff, winScore: 5, timer: 0, suddenDeath: false,
      opponent: { name: opp.name, avatar: opp.avatar, tag: `${tr(ROUND_NAME[store.value.round])} · ${tr(DIFFICULTIES[diff].name)}` },
      // Same address as before the match, so the router keeps this page: show the new round here.
      onExit: () => { nav.go('/tournament', true); render(); },
      resultActions: (won, wrap) => {
        const s = advance(store.value, !!won);
        store.set(s);
        let note = '';
        if (won && s.result === 'champion') {
          addCoins(CHAMPION_COINS);
          const a = awardAchievement('champion');
          note = tr('Champion! +{0} coins{1}', CHAMPION_COINS, a ? ` · ${tr(a.name)} \u2066+${a.coins}\u2069` : '');
          audio.play('reward');
        } else if (won) {
          addCoins(ROUND_COINS[s.round - 1]);
          note = tr('{0} won · +{1} coins', tr(ROUND_NAME[s.round - 1]), ROUND_COINS[s.round - 1]);
        } else {
          addCoins(20);
          note = `${t('eliminated')} · ${tr('+{0} coins', 20)}`;
        }
        wrap.append(h('div', { class: 'tourney-note' }, note));
        wrap.append(btn(won && !s.result ? t('nextRound') : t('tournament'), () => {
          (wrap.closest('.game-screen') as HTMLElement & { requestBack?: () => void })?.requestBack?.();
        }, { cls: 'primary', icon: won ? 'play' : 'trophy' }));
      },
    });
  };

  render();
  return root;
}
