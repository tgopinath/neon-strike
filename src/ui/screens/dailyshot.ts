// Daily Shot hub: today's puzzle, your three tries, the share card, the
// day's leaderboard (with verified replays) and your streak.
import { h, btn, icon, toast } from '../dom';
import { Store } from '../../core/storage';
import { audio } from '../../audio/audio';
import { profile, addCoins, awardAchievement } from '../../progression/profile';
import { avatarUrl } from '../../progression/cosmetics';
import {
  dayNumber, objectiveText, encodeFrames, decodeFrames, verify, shotScore, EPOCH,
  type Puzzle, type ShotResult,
} from '../../../shared/daily';
import { submitDaily, fetchDaily, socialEnabled, type DailyEntry } from '../../net/social';
import { appLink } from '../qr';
import { openShot } from '../shot';
import type { Nav } from '../app';
import { tr } from '../../core/text';

interface Try { ok: boolean; banks: number; kmh: number; reason: string; r: string }
interface DailyState {
  day: number;
  tries: Try[];
  submitted: boolean;
  streak: number;
  lastSolved: number;
  played: number;
  solved: number;
  aces: number;
}

export const dailyShot = new Store<DailyState>('daily-shot', {
  day: 0, tries: [], submitted: false, streak: 0, lastSolved: 0, played: 0, solved: 0, aces: 0,
});

let puzzles: Puzzle[] | null = null;
export async function loadPuzzle(day: number): Promise<Puzzle> {
  if (!puzzles) {
    const res = await fetch('daily/puzzles.json');
    if (!res.ok) throw new Error(tr('Could not load the daily puzzle'));
    puzzles = (await res.json()) as Puzzle[];
  }
  const p = puzzles[(Math.max(1, day) - 1) % puzzles.length];
  return { ...p, d: day };
}

/** Today's state, rolled over to a new day if needed. */
export function todayState(): DailyState {
  const day = dayNumber();
  const s = dailyShot.value;
  if (s.day !== day) {
    const streak = s.lastSolved === day - 1 ? s.streak : 0;
    dailyShot.set({ day, tries: [], submitted: false, streak });
  }
  return dailyShot.value;
}

const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function difficultyLabel(day: number) {
  const dow = (new Date(EPOCH + (day - 1) * 864e5).getUTCDay() + 6) % 7;
  return `${tr(WEEKDAY[dow])} · ${[tr('Easy'), tr('Easy'), tr('Medium'), tr('Medium'), tr('Hard'), tr('Hard'), tr('Brutal')][dow]}`;
}

const banksText = (n: number) => n === 1 ? tr('1 bank') : tr('{0} banks', n);

export function squares(tries: Try[]) {
  const sq: string[] = tries.map((t) => (t.ok ? '🟩' : '⬛'));
  while (sq.length < 3) sq.push('⬜');
  return sq.join('');
}

function bestTry(tries: Try[]) {
  const i = tries.findIndex((t) => t.ok);
  return i >= 0 ? { t: tries[i], n: i + 1 } : null;
}

export function shareText(pz: Puzzle, tries: Try[]) {
  const best = bestTry(tries);
  const stat = best ? ` · ${banksText(best.t.banks)} · ${best.t.kmh} km/h` : '';
  const link = best ? appLink(`/shot?d=${pz.d}&r=${best.t.r}`) : appLink('/shot');
  return tr('⚡ Neon Strike #{0} · {1}{2}\n{3}\n{4}', pz.d, squares(tries), stat, tr(objectiveText(pz)), link);
}

export function nextPuzzleIn() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const ms = next.getTime() - now.getTime();
  return tr('{0}h {1}m', Math.floor(ms / 36e5), Math.floor((ms % 36e5) / 6e4));
}

export function dailyShotScreen(nav: Nav, params: URLSearchParams) {
  const root = h('section', { class: 'setup daily-shot' });
  const replayDay = Number(params.get('d') ?? 0);
  const replayCode = params.get('r') ?? '';
  const viewDay = replayDay || dayNumber();
  let pz: Puzzle | null = null;

  root.append(h('div', { class: 'card center-col' }, h('div', { class: 'loader-ring' })));
  loadPuzzle(viewDay).then((p) => { pz = p; render(); }).catch(() => {
    root.replaceChildren(h('div', { class: 'card center-col state-error' }, icon('wifiOff', 40), h('p', null, tr('Could not load the puzzle. Check your connection.')),
      btn(tr('Retry'), () => nav.refresh(), { cls: 'primary', icon: 'reset' })));
  });

  function playTry() {
    if (!pz) return;
    const st = todayState();
    if (st.tries.length >= 3 || st.tries.some((t) => t.ok)) return;
    const n = st.tries.length + 1;
    nav.overlay((root2, done) => openShot(root2, pz!, {
      label: tr('Try {0} of 3', n),
      onDone: (res, frames) => {
        done();
        if (res) recordTry(res, frames);
        render();
      },
    }));
  }

  function recordTry(res: ShotResult, frames: [number, number][]) {
    const st = todayState();
    const t: Try = { ok: res.ok, banks: res.banks, kmh: res.kmh, reason: res.reason, r: encodeFrames(frames) };
    const tries = [...st.tries, t];
    const patch: Partial<DailyState> = { tries };
    if (tries.length === 1) patch.played = st.played + 1;
    if (res.ok) {
      patch.solved = st.solved + 1;
      patch.streak = st.lastSolved === st.day - 1 ? st.streak + 1 : 1;
      patch.lastSolved = st.day;
      if (tries.length === 1) patch.aces = st.aces + 1;
      const coins = [120, 80, 50][tries.length - 1];
      addCoins(coins);
      toast(tr('Solved! +{0} coins', coins), 'good');
      const a = awardAchievement('daily_1');
      const b = tries.length === 1 ? awardAchievement('daily_ace') : null;
      [a, b].filter(Boolean).forEach((x) => setTimeout(() => toast(tr('Achievement: {0}', tr(x!.name)), 'good'), 1200));
    }
    dailyShot.set(patch);
    const finished = res.ok || tries.length >= 3;
    if (finished && !dailyShot.value.submitted) submit();
  }

  async function submit() {
    if (!pz || !socialEnabled) return;
    const st = dailyShot.value;
    const best = bestTry(st.tries);
    const p = profile.value;
    const entry: DailyEntry = {
      name: p.name.slice(0, 16), avatar: p.avatar,
      score: best ? shotScore(best.n, { ok: true, reason: '', banks: best.t.banks, kmh: best.t.kmh, steps: 0 }) : 0,
      tries: squares(st.tries), solved: best?.n ?? 0, banks: best?.t.banks ?? 0, kmh: best?.t.kmh ?? 0, r: best?.t.r ?? '',
    };
    try {
      await submitDaily(pz.d, entry);
      dailyShot.set({ submitted: true });
      renderBoard();
    } catch { /* offline: try again next visit */ }
  }

  async function share() {
    if (!pz) return;
    const text = shareText(pz, todayState().tries);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast(tr('Result copied — paste it anywhere'), 'good'); }
    } catch { /* cancelled */ }
  }

  function watch(frames: [number, number][], label: string) {
    if (!pz) return;
    nav.overlay((root2, done) => openShot(root2, pz!, { frames, label, onDone: () => done() }));
  }

  const board = h('div', { class: 'stack' });
  async function renderBoard() {
    if (!pz) return;
    if (!socialEnabled) { board.replaceChildren(h('p', { class: 'muted small center' }, tr('The daily leaderboard needs the online server.'))); return; }
    board.replaceChildren(h('div', { class: 'lb-row skeleton' }), h('div', { class: 'lb-row skeleton' }));
    try {
      const { rows, me } = await fetchDaily(pz.d, 50);
      // Re-simulate every claimed solve; drop entries whose replay doesn't hold up.
      const ok = rows.filter((r) => {
        if (!r.solved) return true;
        const f = decodeFrames(r.r);
        return !!f && verify(pz!, f).ok;
      });
      if (!ok.length) { board.replaceChildren(h('p', { class: 'muted small center' }, tr('No scores yet today. Be the first.'))); return; }
      board.replaceChildren(h('div', { class: 'lb-list' }, ...ok.slice(0, 25).map((r, i) =>
        h('div', { class: `lb-row ${r.uid === me ? 'me' : ''} ${i < 3 ? `top${i + 1}` : ''}` },
          h('span', { class: 'lb-rank' }, String(i + 1)),
          h('img', { class: 'lb-avatar', src: avatarUrl(r.avatar), alt: '' }),
          h('span', { class: 'lb-name' }, h('strong', null, r.name), h('small', null, `${r.tries}${r.solved ? ` · ${banksText(r.banks)} · ${r.kmh} km/h` : ''}`)),
          r.solved && r.r
            ? h('button', { class: 'chip-btn', 'aria-label': tr('Watch {0}\'s shot', r.name), onclick: () => { audio.play('click'); watch(decodeFrames(r.r)!, tr('Replay · {0}', r.name)); } }, icon('play', 14), String(r.score))
            : h('span', { class: 'lb-rating' }, String(r.score))))));
    } catch {
      board.replaceChildren(h('p', { class: 'muted small center' }, tr('Could not load the leaderboard.')));
    }
  }

  function render() {
    if (!pz) return;
    const st = todayState();
    const isToday = pz.d === dayNumber();
    const parts: HTMLElement[] = [];

    // Shared replay link
    if (replayCode) {
      const frames = decodeFrames(replayCode);
      const res = frames ? verify(pz, frames) : null;
      parts.push(h('div', { class: 'card hero-card gold stack' },
        h('div', { class: 'row-head' }, icon('film', 24), h('div', null, h('strong', null, tr('Shared shot · Daily Shot #{0}', pz.d)),
          h('small', { class: 'muted block' }, res?.ok ? tr('Solved · {0} · {1} km/h', banksText(res.banks), res.kmh) : tr('This replay does not score.')))),
        frames ? btn(tr('Watch the shot'), () => watch(frames, tr('Shared replay')), { cls: 'primary', icon: 'play' }) : null,
        !isToday ? btn(tr('Play today’s puzzle'), () => nav.go('/shot', true), { icon: 'target' }) : null));
    }

    if (isToday || !replayCode) {
      const solved = st.tries.some((t) => t.ok);
      const done = solved || st.tries.length >= 3;
      parts.push(h('div', { class: 'card shot-card stack' },
        h('div', { class: 'shot-head' },
          h('div', null, h('small', { class: 'muted' }, tr('DAILY SHOT #{0} · {1}', pz.d, difficultyLabel(pz.d))), h('h2', null, tr(objectiveText(pz)))),
          h('div', { class: 'shot-squares', 'aria-label': tr('{0} of 3 tries used', st.tries.length) }, squares(st.tries))),
        st.tries.length ? h('ul', { class: 'try-list' }, ...st.tries.map((t, i) => h('li', { class: t.ok ? 'ok' : '' },
          h('span', null, tr('Try {0}', i + 1)), h('span', null, tr(t.reason)), t.ok ? h('span', { class: 'muted' }, `${banksText(t.banks)} · ${t.kmh} km/h`) : null))) : null,
        !done
          ? btn(st.tries.length ? tr('Try again ({0} left)', 3 - st.tries.length) : tr('Take your shot'), playTry, { cls: 'primary big', icon: 'target' })
          : h('div', { class: 'stack' },
            h('p', { class: 'center shot-verdict' }, solved ? tr('Solved! Come back tomorrow for a new shot.') : tr('Out of tries. Tomorrow’s a new table.')),
            btn(tr('Share result'), share, { cls: 'primary', icon: 'share' }),
            solved ? btn(tr('Watch my shot'), () => { const b = bestTry(st.tries)!; watch(decodeFrames(b.t.r)!, tr('Your shot')); }, { icon: 'film' })
              : btn(tr('Show a solution'), () => watch(decodeFrames(pz!.sol)!, tr('One solution')), { icon: 'eye' })),
        h('p', { class: 'muted small center' }, tr('Next puzzle in {0} · 3 tries · 4-second shot clock', nextPuzzleIn()))));

      parts.push(h('div', { class: 'stat-strip' },
        h('div', null, h('strong', null, String(st.streak)), h('small', null, tr('Streak'))),
        h('div', null, h('strong', null, String(st.solved)), h('small', null, tr('Solved'))),
        h('div', null, h('strong', null, String(st.played)), h('small', null, tr('Played'))),
        h('div', null, h('strong', null, String(st.aces)), h('small', null, tr('First try')))));
    }

    parts.push(h('h2', { class: 'section-h' }, icon('trophy', 18), ' ' + tr('Today’s board{0}', isToday ? '' : ` · #${pz.d}`)), board);
    root.replaceChildren(...parts);
    renderBoard();
    // A finished day that failed to submit earlier (offline) retries now.
    const done = st.tries.some((t) => t.ok) || st.tries.length >= 3;
    if (isToday && done && !st.submitted) submit();
  }

  return root;
}

