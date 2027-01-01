// Gameplay screen: canvas + HUD + overlays (countdown, goal, pause, results,
// network states). Wires a match controller to renderer, input, audio,
// haptics, style points, stats, Strike Cam and beat mode.
import { TABLE_H, TABLE_W } from '../../shared/constants';
import type { PhysEvent, Side } from '../../shared/types';
import { Renderer, kmh, type Look, type RenderState } from '../game/renderer';
import { Input } from '../game/input';
import { LocalMatch, OnlineMatch, type Controller, type MatchHooks, type Phase } from '../game/match';
import { DIFFICULTIES, type AiLevel } from '../game/ai';
import { audio, beat } from '../audio/audio';
import { settings } from '../core/settings';
import { haptic } from '../core/haptics';
import { palette } from '../core/palette';
import { t } from '../core/i18n';
import { h, btn, icon, fmtTime, toast, modal } from './dom';
import { profile, recordMatch, levelInfo, awardAchievement, type Mode, type Rewards, type Achievement } from '../progression/profile';
import { theme as getTheme, item, avatarUrl } from '../progression/cosmetics';
import { net } from '../net/client';
import { StyleTracker, type StyleEvent } from '../game/style';
import { StatsCollector, summary, HEAT_COLS, HEAT_ROWS, type MatchStats } from '../game/stats';
import { StrikeCam, playClip, recordCanvas, shareOrDownload } from '../game/strikecam';
import { learnShadow } from '../game/rivals';
import { mutator } from '../game/mutators';
import { POWER_COLORS } from '../game/renderer';
import { POWER_KINDS, type PowerKind, type PowerView } from '../../shared/powerups';
import { submit as submitBoard } from '../net/boards';
import { tr } from '../core/text';

export interface PartyLink {
  /** Sides of the extra mallets (index 2.. in the world). */
  team: Side[];
  names: [string, string];
  subscribe(fn: (who: number, x: number, y: number) => void): () => void;
  onScore?(score: [number, number]): void;
  onEnd?(): void;
  /** No pink players: the computer plays the top side. */
  vsAi?: boolean;
}

export interface GameSetup {
  mode: Mode;
  difficulty?: number;
  winScore: number;
  timer: number;
  suddenDeath: boolean;
  practice?: { opponent: 'stationary' | 'moving'; speed: number };
  online?: { you: Side };
  opponent: { name: string; avatar: string; tag?: string; id?: string };
  /** Player 2 name in local mode. */
  title?: string;
  onExit: () => void;
  onPlayAgain?: () => void;
  /** Lets tournament mode add its own result actions; return true to suppress default rewards. */
  resultActions?: (won: boolean | null, wrap: HTMLElement) => void;
  skipRewards?: boolean;
  /** Arena mutators. */
  mutators?: string[];
  /** Featured arena playlist bonus. */
  featured?: boolean;
  /** Custom AI (rival / shadow). */
  aiLevel?: AiLevel;
  rivalId?: string;
  /** Beat mode: hits on the beat build a goal multiplier. */
  beat?: boolean;
  /** Phone + Phone: draw only your half, centre line on the top edge. */
  split?: boolean;
  /** Party: big-screen host, mallets driven by phones. */
  party?: PartyLink;
  /** In-match power-ups (local matches; online rooms decide on the host). */
  powerups?: boolean;
  /** Nearby (WebRTC) match: friendly, unrated. */
  nearby?: boolean;
}

const POWER_KEY: Record<PowerKind, 'pwBig' | 'pwSplit' | 'pwFreeze' | 'pwMagnet'> = { big: 'pwBig', split: 'pwSplit', freeze: 'pwFreeze', magnet: 'pwMagnet' };
export const powerName = (k: PowerKind) => t(POWER_KEY[k]);

const BEAT_WINDOW = 0.11; // seconds either side of a beat

export function openGame(root: HTMLElement, setup: GameSetup): () => void {
  const p = profile.value;
  const eq = p.equipped;
  const th = getTheme(eq.theme);
  const pal = palette();
  const BLUE = pal.p1, PINK = pal.p2;
  const mySkin = pal.skins[0] ?? eq.mallet;
  const look: Look = {
    theme: th,
    puckSkin: eq.puck,
    puckColor: item('puck', eq.puck).color,
    malletSkins: [mySkin, pal.skins[1]],
    malletColors: [pal.skins[0] ? BLUE : item('mallet', eq.mallet).color, PINK],
    trail: eq.trail,
    goalFx: eq.goal,
    p1: BLUE, p2: PINK,
  };
  const party = setup.party;
  const local2p = setup.mode === 'local';
  const online = setup.mode === 'online';
  const practice = setup.mode === 'practice';
  const beatMode = !!setup.beat;
  const split = !!setup.split;
  const twoHumans = local2p || !!party;

  // ---------------------------------------------------------------- DOM
  const canvas = h('canvas', { class: 'game-canvas', 'aria-label': tr('Air hockey table') });
  const scoreTop = h('div', { class: 'hud-score pink' }, '0');
  const scoreBot = h('div', { class: 'hud-score blue' }, '0');
  const clockEl = h('div', { class: 'hud-clock' });
  const statusEl = h('div', { class: 'hud-status' });
  const comboBot = h('div', { class: 'hud-combo', 'aria-live': 'polite' });
  const comboTop = h('div', { class: 'hud-combo' });
  const pauseBtn = h('button', { class: 'icon-btn hud-pause', 'aria-label': t('paused'), onclick: () => openPause() }, icon('pause'));

  const topName = party ? party.names[1] : setup.opponent.name;
  const botName = party ? party.names[0] : p.name;
  const hudTop = h('div', { class: `hud hud-top ${local2p ? 'flipped' : ''} ${split ? 'hidden' : ''}` },
    party ? h('div', { class: 'hud-team pink' }, icon('users', 20)) : h('img', { class: 'hud-avatar pink', src: avatarUrl(setup.opponent.avatar), alt: '' }),
    h('div', { class: 'hud-name' },
      h('strong', null, topName),
      setup.opponent.tag && !party ? h('small', null, setup.opponent.tag) : null),
    comboTop,
    h('div', { class: 'hud-spacer' }),
    scoreTop,
  );
  const hudBot = h('div', { class: `hud hud-bottom ${settings.value.handed === 'left' ? 'lefty' : ''}` },
    party ? h('div', { class: 'hud-team blue' }, icon('users', 20)) : h('img', { class: 'hud-avatar blue', src: avatarUrl(p.avatar), alt: '' }),
    h('div', { class: 'hud-name' }, h('strong', null, botName),
      h('small', null, split ? tr('vs {0}', setup.opponent.name) : party ? tr('Blue team') : `${t('level')} ${levelInfo(p.xp).level}`)),
    h('div', { class: 'hud-center' }, clockEl, statusEl, comboBot),
    split ? h('div', { class: 'hud-score pink small' }, scoreTop) : null,
    scoreBot,
    pauseBtn,
  );
  if (split) scoreTop.classList.add('mini');
  // Power-up timers: mine above my HUD, the opponent's under theirs.
  const powerBot = h('div', { class: 'power-bar bottom', 'aria-live': 'polite' });
  const powerTop = h('div', { class: `power-bar top ${local2p ? 'flipped' : ''}` });
  const overlay = h('div', { class: 'overlay-layer' });
  const countEl = h('div', { class: 'countdown', 'aria-live': 'assertive' });
  const goalEl = h('div', { class: 'goal-banner' });
  const floatLayer = h('div', { class: 'float-layer' });
  overlay.append(floatLayer, countEl, goalEl);

  let practiceBar: HTMLElement | null = null;
  if (practice && setup.practice) {
    const pr = setup.practice;
    const speedLabel = h('span', { class: 'pb-val' }, `${pr.speed.toFixed(1)}×`);
    const setSpeed = (d: number) => {
      pr.speed = Math.round(Math.min(1.6, Math.max(0.5, pr.speed + d)) * 10) / 10;
      speedLabel.textContent = `${pr.speed.toFixed(1)}×`;
      (ctrl as LocalMatch).applyPractice(pr);
    };
    const oppBtn = h('button', { class: 'chip-btn', onclick: () => {
      pr.opponent = pr.opponent === 'stationary' ? 'moving' : 'stationary';
      oppBtn.textContent = pr.opponent === 'stationary' ? t('stationary') : t('moving');
      (ctrl as LocalMatch).applyPractice(pr);
      audio.play('click');
    } }, pr.opponent === 'stationary' ? t('stationary') : t('moving'));
    practiceBar = h('div', { class: 'practice-bar no-steer' },
      h('button', { class: 'chip-btn', onclick: () => { audio.play('click'); ctrl.resetPuck?.(); renderer.resetTrail(); } }, icon('reset', 16), t('resetPuck')),
      h('div', { class: 'pb-speed' },
        h('button', { class: 'chip-btn sq', 'aria-label': tr('Slower'), onclick: () => setSpeed(-0.1) }, '−'),
        h('span', { class: 'pb-label' }, t('puckSpeed')), speedLabel,
        h('button', { class: 'chip-btn sq', 'aria-label': tr('Faster'), onclick: () => setSpeed(0.1) }, '+')),
      oppBtn);
  }

  // Mutator badges
  const mutBar = setup.mutators?.length
    ? h('div', { class: 'mut-bar' }, ...setup.mutators.map((id) => {
      const m = mutator(id);
      return m ? h('span', { class: 'mut-chip', style: `--c:${m.color}` }, icon(m.icon, 14), tr(m.name)) : null;
    }))
    : null;
  const beatMult = h('div', { class: 'beat-mult hidden' });
  if (beatMode) hudBot.querySelector('.hud-center')!.append(beatMult);

  // Phone + Phone: the half table only fills the top of a tall phone, so the
  // space below carries a big scoreboard.
  const splitScore = h('div', { class: 'split-score' }, '0 – 0');
  const splitInfo = split ? h('div', { class: 'split-info' },
    h('small', null, tr('{0} vs {1}', p.name, setup.opponent.name)),
    splitScore,
    h('p', null, tr('Keep both phones flat, top edges touching. The puck slides in from the other phone.'))) : null;
  const screen = h('div', { class: `screen game-screen ${local2p ? 'local2p' : ''} ${split ? 'split' : ''} ${party ? 'party' : ''}` },
    h('div', { class: 'game-bg' }), canvas, hudTop, hudBot, practiceBar, mutBar, splitInfo, powerTop, powerBot, overlay);
  root.append(screen);

  // ---------------------------------------------------------------- engine
  const renderer = new Renderer(canvas, look);
  renderer.quality = settings.value.quality;
  renderer.fx.setQuality(settings.value.quality);
  renderer.view = split ? 'half' : party && innerWidth > innerHeight ? 'rotate' : 'full';
  const layout = () => {
    if (party) renderer.view = innerWidth > innerHeight ? 'rotate' : 'full';
    const sr = screen.getBoundingClientRect();
    const top = split ? 0 : hudTop.getBoundingClientRect().bottom - sr.top;
    const bot = sr.bottom - Math.min(hudBot.getBoundingClientRect().top, practiceBar?.getBoundingClientRect().top ?? Infinity);
    renderer.insets = { top: split ? 0 : top + 4, bottom: bot + 4, left: 6, right: 6 };
    renderer.resize(true);
    if (splitInfo) {
      const r = renderer.tableRect();
      splitInfo.style.top = `${r.y + r.h + 28}px`;
    }
  };

  let ended = false;
  let rewardsShown = false;
  let gameTime = 0;
  let frameEvents: PhysEvent[] = [];
  let lastScorer: Side | -1 = -1;
  let captureNext = false;
  let lastClip: ReturnType<StrikeCam['capture']> | null = null;
  let camActive = false;
  let stopCam: (() => void) | null = null;
  // Assigned right after the hooks; hooks may fire during construction.
  let ctrlRef: Controller | undefined;

  const cam = new StrikeCam();
  const stats = new StatsCollector();
  const style = new StyleTracker((e) => onStyle(e));
  const mult: [number, number] = [1, 1];

  const hooks: MatchHooks = {
    onEvent: (e) => onPhys(e),
    onGoal: (scorer, score) => {
      const y = scorer === 0 ? 0 : TABLE_H;
      const col = scorer === 0 ? BLUE : PINK;
      renderer.fx.goal(500, y, col, look.goalFx, th.secondary);
      renderer.onGoalGlow(scorer);
      audio.play('goal');
      const mine = scorer === 0;
      haptic(mine || twoHumans ? 'goal' : 'concede');
      const who = party ? party.names[scorer] : local2p ? (mine ? p.name : setup.opponent.name) : mine ? t('you') : setup.opponent.name;
      const val = beatMode && mult[scorer] > 1 ? ` ×${mult[scorer]}` : '';
      showGoal(who + val, col, scorer);
      setScore(score, scorer);
      party?.onScore?.(score);
      // style + stats (use the live puck speed at the line)
      const rs = ctrlRef?.renderState();
      const ge = frameEvents.find((e) => e.type === 'goal');
      stats.goal(scorer);
      style.goal(scorer, ge?.puck ?? 0, rs?.speed ?? 0, ge?.x ?? TABLE_W / 2, ge?.y ?? y, gameTime);
      if (beatMode) { mult[1 - scorer] = 1; renderMult(); }
      lastScorer = scorer;
      captureNext = true;
    },
    onCountdown: (n) => {
      countEl.className = 'countdown';
      void countEl.offsetWidth;
      countEl.textContent = n > 0 ? String(n) : t('go');
      fitWidth(countEl);
      countEl.classList.add('show', n > 0 ? 'num' : 'go');
      audio.play(n > 0 ? 'countdown' : 'go');
      if (n === 0) setTimeout(() => countEl.classList.remove('show'), 650);
      style.resetPucks();
    },
    onPhase: (ph: Phase) => {
      statusEl.textContent = ctrlRef?.overtime ? t('overtime') : ph === 'paused' && online ? t('opponentLeft') : '';
      if (ph === 'countdown') goalEl.classList.remove('show');
      if (ph === 'paused' && online) showNet('opp');
      else if (ph !== 'paused') hideNet();
      if (ph === 'countdown' && online && ended) { hideResult(); ended = false; setScore([0, 0]); resetTrackers(); }
    },
    onOver: (winner, score, duration, extra) => {
      ended = true;
      setScore(score);
      party?.onEnd?.();
      const canCam = !practice && winner !== -1 && lastScorer === winner && extra?.reason !== 'forfeit';
      setTimeout(() => {
        if (canCam && lastClip && lastClip.length > 5) runStrikeCam(() => showResult(winner, score, duration, extra));
        else showResult(winner, score, duration, extra);
      }, 650);
    },
    onOvertime: () => {
      statusEl.textContent = t('overtime');
      toast(`${t('overtime')} — ${t('nextGoalWins')}`);
      audio.play('start');
    },
    onTick: () => audio.play('tick'),
    onPower: (side, kind, x, y) => {
      const col = POWER_COLORS[kind];
      renderer.fx.wave(x, y, col, 300, 0.45, 0.9);
      renderer.fx.sparks(x, y, col, 18, 900, 22, 0.5);
      audio.play('reward', 0.8);
      if (side === 0 || twoHumans) haptic('style');
      const flipped = local2p && side === 1;
      const pt = renderer.toScreen(x, Math.max(120, Math.min(TABLE_H - 120, y)));
      const who = side === 0 ? (twoHumans ? botName : t('you')) : topName;
      const el = h('div', { class: `float-style power ${flipped ? 'flipped' : ''}`, style: `left:${pt.x}px;top:${pt.y}px;--c:${col}` },
        h('strong', null, powerName(kind)),
        h('small', null, kind === 'freeze' ? `${who} → ${side === 0 ? topName : (twoHumans ? botName : t('you'))}` : who));
      floatLayer.append(el);
      setTimeout(() => el.remove(), 1600);
    },
  };

  let lastPowerKey = '';
  function renderPowers(pv: PowerView | undefined) {
    const chips = (side: 0 | 1) => POWER_KINDS
      .filter((k) => pv && pv[k][side] > 0)
      .map((k) => ({ k, s: Math.ceil(pv![k][side]) }));
    const mine = chips(0), theirs = chips(1);
    const key = JSON.stringify([mine, theirs]);
    if (key === lastPowerKey) return;
    lastPowerKey = key;
    const chip = (c: { k: PowerKind; s: number }) => h('span', { class: `power-chip ${c.k}`, style: `--c:${POWER_COLORS[c.k]}` },
      h('i', { class: 'pw-dot' }), `${powerName(c.k)} ${c.s}s`);
    powerBot.replaceChildren(...mine.map(chip));
    powerTop.replaceChildren(...theirs.map(chip));
  }

  function onPhys(e: PhysEvent) {
    frameEvents.push(e);
    fxFor(e, true);
    style.event(e, gameTime);
    stats.event(e, gameTime);
    if (e.type === 'mallet' && beatMode) judgeBeat(e);
  }

  /** Visual + audio feedback for a physics event (also used by Strike Cam). */
  function fxFor(e: PhysEvent, live: boolean) {
    const q = settings.value.quality;
    const n = q === 'low' ? 0.4 : 1;
    if (e.type === 'wall') {
      if (live) audio.play('wall', e.intensity);
      if (e.intensity > 0.12) renderer.fx.sparks(e.x, e.y, th.primary, Math.round((3 + e.intensity * 12) * n), 300 + e.intensity * 900, 20, 0.35);
      if (e.intensity > 0.6) renderer.fx.shake = Math.max(renderer.fx.shake, 6 * e.intensity);
      if (live && (e.puck ?? 0) === 0) haptic('wall', e.intensity);
    } else if (e.type === 'mallet') {
      const side = e.side ?? 0;
      if (live) audio.play(side === 0 ? 'hit' : 'oppHit', e.intensity);
      renderer.onHit(side);
      const col = side === 0 ? look.malletColors[0] : PINK;
      renderer.fx.hitFlash(e.x, e.y, col);
      renderer.fx.sparks(e.x, e.y, col, Math.round((5 + e.intensity * 16) * n), 400 + e.intensity * 1300, 24, 0.4);
      if (e.intensity > 0.55) renderer.fx.wave(e.x, e.y, col, 260 * e.intensity, 0.35, 0.6);
      if (live && (side === 0 || local2p)) haptic('hit', e.intensity);
    } else if (e.type === 'portal') {
      if (live) audio.play('wall', 0.9, 0.3);
      renderer.fx.wave(e.x, e.y, e.gate ? '#A020F0' : '#00E5FF', 320, 0.45, 0.9);
      renderer.fx.sparks(e.x, e.y, '#A020F0', Math.round(18 * n), 900, 22, 0.5);
    } else if (e.type === 'goal' && !live) {
      const scorer = e.side ?? 0;
      renderer.fx.goal(e.x, scorer === 0 ? 0 : TABLE_H, scorer === 0 ? BLUE : PINK, look.goalFx, th.secondary);
    }
  }

  // ---------------------------------------------------------------- style points
  function onStyle(e: StyleEvent) {
    if (e.label.includes('SAVE')) stats.save(e.side);
    if (e.label.includes('BANK') && e.side === 0) stats.markBank();
    const flipped = local2p && e.side === 1;
    const pt = renderer.toScreen(e.x, Math.max(120, Math.min(TABLE_H - 120, e.y)));
    const col = e.side === 0 ? BLUE : PINK;
    const el = h('div', { class: `float-style ${flipped ? 'flipped' : ''}`, style: `left:${pt.x}px;top:${pt.y}px;--c:${col}` },
      h('strong', null, tr(e.label)),
      h('small', null, `+${e.points}${e.combo > 1 ? `  ×${e.combo}` : ''}`));
    floatLayer.append(el);
    setTimeout(() => el.remove(), 1500);
    if (e.side === 0 || twoHumans) haptic('style');
    renderCombo();
  }
  function renderCombo() {
    const c = style.combo;
    comboBot.textContent = c[0] > 1 ? tr('COMBO ×{0}', c[0]) : '';
    comboBot.classList.toggle('on', c[0] > 1);
    comboTop.textContent = twoHumans && c[1] > 1 ? tr('COMBO ×{0}', c[1]) : '';
    comboTop.classList.toggle('on', twoHumans && c[1] > 1);
  }

  // ---------------------------------------------------------------- beat mode
  function judgeBeat(e: PhysEvent) {
    const side = e.side ?? 0;
    let onBeat: boolean;
    if (side === 0 || twoHumans) onBeat = Math.abs(beat.offset()) <= BEAT_WINDOW;
    else onBeat = Math.random() < 0.18 + 0.1 * (setup.difficulty ?? 2); // AI keeps some rhythm
    if (onBeat) {
      mult[side] = Math.min(4, mult[side] + 1);
      if (side === 0 || twoHumans) {
        haptic('beat');
        const pt = renderer.toScreen(e.x, e.y);
        const el = h('div', { class: 'float-beat', style: `left:${pt.x}px;top:${pt.y - 40}px` }, tr('ON BEAT ×{0}', mult[side]));
        floatLayer.append(el);
        setTimeout(() => el.remove(), 900);
        if (mult[side] === 4 && side === 0) earned.push(...[awardAchievement('beat_x4')].filter(Boolean) as Achievement[]);
      }
    } else if (side === 0 || twoHumans) {
      if (mult[side] > 1) toastSmall(tr('Off beat'));
      mult[side] = 1;
    }
    renderMult();
  }
  function renderMult() {
    beatMult.classList.toggle('hidden', !beatMode);
    beatMult.textContent = tr('GOAL VALUE ×{0}', mult[0]);
    beatMult.classList.toggle('hot', mult[0] > 1);
  }
  let toastT = 0;
  function toastSmall(msg: string) {
    if (performance.now() - toastT < 700) return;
    toastT = performance.now();
    const el = h('div', { class: 'float-beat miss', style: 'left:50%;top:62%' }, msg);
    floatLayer.append(el);
    setTimeout(() => el.remove(), 700);
  }
  const earned: Achievement[] = [];

  function setScore(s: [number, number], scorer?: Side) {
    splitScore.textContent = `${s[0]} – ${s[1]}`;
    scoreBot.textContent = String(s[0]);
    scoreTop.textContent = String(s[1]);
    const el = scorer === 0 ? scoreBot : scorer === 1 ? scoreTop : null;
    if (el) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }

  function showGoal(who: string, col: string, scorer: Side) {
    goalEl.innerHTML = '';
    goalEl.style.setProperty('--c', col);
    goalEl.className = `goal-banner ${local2p && scorer === 1 ? 'flipped' : ''}`;
    goalEl.append(h('div', { class: 'goal-word', 'data-text': t('goal') }, t('goal')), h('div', { class: 'goal-who' }, who));
    fitWidth(goalEl.querySelector<HTMLElement>('.goal-word')!);
    void goalEl.offsetWidth;
    goalEl.classList.add('show');
    setTimeout(() => goalEl.classList.remove('show'), 1400);
  }

  function resetTrackers() {
    style.reset(); stats.reset(); cam.clear();
    lastClip = null; lastScorer = -1; gameTime = 0;
    mult[0] = mult[1] = 1;
    renderCombo(); renderMult();
  }

  // ---------------------------------------------------------------- Strike Cam
  const camLabel = h('div', { class: 'cam-label no-steer hidden' },
    h('span', { class: 'rec' }), tr('STRIKE CAM'),
    h('button', { class: 'chip-btn', onclick: () => stopCam?.() }, tr('Skip')));
  overlay.append(camLabel);

  function runStrikeCam(done: () => void, opts: { record?: boolean } = {}) {
    if (!lastClip) { done(); return; }
    camActive = true;
    camLabel.classList.toggle('hidden', !!opts.record);
    const sc = ctrlRef?.score ?? [0, 0];
    // Text baked into the canvas only when recording a clip (the live view has a DOM label).
    renderer.caption = opts.record ? {
      badge: tr('STRIKE CAM'),
      top: `${botName}  ${sc[0]} – ${sc[1]}  ${topName}`,
      bottom: `NEON STRIKE · ${location.host}`,
    } : null;
    stopCam = playClip(renderer, lastClip, {
      speed: 0.35,
      onEvent: (e) => fxFor(e, false),
      onDone: () => {
        camActive = false;
        stopCam = null;
        camLabel.classList.add('hidden');
        renderer.caption = null;
        done();
      },
    });
  }

  async function saveClip() {
    if (!lastClip) { toast(tr('No goal to replay yet')); return; }
    const panel = resultEl;
    panel?.classList.add('hidden');
    toast(tr('Recording your Strike Cam clip…'));
    const out = await recordCanvas(canvas, (done) => runStrikeCam(done, { record: true }));
    panel?.classList.remove('hidden');
    if (!out) { toast(tr('This browser can’t record clips'), 'bad'); return; }
    const res = await shareOrDownload(out.blob, `neon-strike-goal.${out.ext}`, tr('Neon Strike — Strike Cam'));
    if (res === 'downloaded') toast(tr('Clip saved'), 'good');
  }

  // ---------------------------------------------------------------- pause
  let pauseEl: HTMLElement | null = null;
  function openPause() {
    if (pauseEl || ended) return;
    ctrl.pause();
    audio.duck(true);
    const sfxBtn = h('button', { class: `toggle ${settings.value.sfx ? 'on' : ''}`, onclick: () => {
      settings.set({ sfx: !settings.value.sfx }); sfxBtn.classList.toggle('on', settings.value.sfx);
    } }, t('sound'));
    const musBtn = h('button', { class: `toggle ${settings.value.music ? 'on' : ''}`, onclick: () => {
      settings.set({ music: !settings.value.music }); musBtn.classList.toggle('on', settings.value.music);
    } }, t('music'));
    pauseEl = h('div', { class: 'panel-overlay no-steer' },
      h('div', { class: 'panel pause-panel' },
        h('h2', { class: 'panel-title' }, online ? t('online') : t('paused')),
        online ? h('p', { class: 'muted center' }, tr('Online matches keep running while this menu is open.')) : null,
        h('div', { class: 'toggle-row' }, sfxBtn, musBtn),
        h('div', { class: 'stack' },
          btn(t('resume'), closePause, { cls: 'primary', icon: 'play' }),
          online ? null : btn(t('restart'), () => { closePause(); restart(); }, { icon: 'reset' }),
          btn(t('quit'), () => { closePause(); exit(); }, { cls: 'ghost' }))));
    overlay.append(pauseEl);
  }
  function closePause() {
    pauseEl?.remove();
    pauseEl = null;
    audio.duck(false);
    ctrl.resume();
  }

  // ---------------------------------------------------------------- network overlay
  let netEl: HTMLElement | null = null;
  let netTimer = 0;
  function showNet(kind: 'self' | 'opp') {
    hideNet();
    const msg = kind === 'self' ? t('reconnecting') : t('opponentLeft');
    const sub = h('div', { class: 'muted' });
    netEl = h('div', { class: 'net-overlay no-steer' },
      h('div', { class: 'panel net-panel' },
        icon('wifiOff', 34), h('h3', null, msg), sub, h('div', { class: 'loader-ring' }),
        btn(t('quit'), () => exit(), { cls: 'ghost small' })));
    overlay.append(netEl);
    const start = Date.now();
    netTimer = window.setInterval(() => { sub.textContent = `${Math.round((Date.now() - start) / 1000)}s`; }, 500);
  }
  function hideNet() { netEl?.remove(); netEl = null; clearInterval(netTimer); }
  const offStatus = online ? net.onStatus((s) => {
    if (s === 'reconnecting') showNet('self');
    else if (s === 'open') hideNet();
    else if (s === 'closed' && !ended) { hideNet(); toast(t('offline'), 'bad'); }
  }) : () => {};
  const offLeft = online ? net.on((m) => {
    if (m.t === 'left' && ended) {
      toast(tr('Opponent left the room'));
      resultEl?.querySelector<HTMLButtonElement>('.rematch-btn')?.setAttribute('disabled', '');
    }
    if (m.t === 'rematch' && ended && m.side !== setup.online!.you) toast(tr('Opponent wants a rematch!'), 'good');
  }) : () => {};

  // ---------------------------------------------------------------- results
  let resultEl: HTMLElement | null = null;
  function hideResult() { resultEl?.remove(); resultEl = null; if (!beatMode) audio.playMusic('game'); }

  function showResult(winner: Side | -1, score: [number, number], duration: number, extra?: Record<string, unknown>) {
    const won = winner === -1 ? null : winner === 0;
    if (beatMode) beat.stop();
    if (!twoHumans) audio.play(won === false ? 'defeat' : 'victory');
    else audio.play('victory');
    if (won) haptic('win');
    audio.duck(true);
    if (won !== false || twoHumans) renderer.fx.fireworks(winner === 1 ? PINK : th.primary, th.secondary);

    // Shadow learns from every real match you play.
    const learnable = !practice && !twoHumans;
    const sample = learnable ? stats.shadowSample() : null;
    if (sample) learnShadow(sample);

    const stylePts = style.points[0];
    let rewards: Rewards | null = null;
    if (!setup.skipRewards && !rewardsShown) {
      rewardsShown = true;
      rewards = recordMatch({
        mode: setup.mode, won, goalsFor: score[0], goalsAgainst: score[1], difficulty: setup.difficulty,
        opponent: online && setup.opponent.id ? { id: setup.opponent.id, name: setup.opponent.name } : undefined,
        rating: typeof extra?.rating === 'number' ? (extra.rating as number) : undefined,
        bonusCoins: twoHumans ? 0 : Math.min(60, Math.floor(stylePts / 100)),
        boost: setup.featured ? 1.5 : undefined,
      });
      const extraAch: (Achievement | null)[] = [];
      if (!twoHumans) {
        if (stylePts >= 1000) extraAch.push(awardAchievement('style_1000'));
        if (style.best[0] >= 5) extraAch.push(awardAchievement('combo_5'));
        if (won && setup.rivalId === 'shadow') extraAch.push(awardAchievement('shadow_win'));
        if (won && setup.mode === 'arena') extraAch.push(awardAchievement('arena_win'));
      }
      if (party) extraAch.push(awardAchievement('party_1'));
      // Global leaderboards (Baniantree SDK). Only real matches against an opponent count.
      if (!twoHumans && !practice && setup.mode !== 'tournament') {
        if (stylePts > 0) submitBoard('neon-style', stylePts);
        if (won && profile.value.streak > 0) submitBoard('neon-streak', profile.value.streak);
        if (online && !setup.nearby && typeof extra?.rating === 'number' && (extra.rating as number) > 0) submitBoard('neon-rating', extra.rating as number);
      }
      rewards.unlocked.push(...earned, ...extraAch.filter(Boolean) as Achievement[]);
      earned.length = 0;
    }

    const title = twoHumans
      ? tr('{0} wins!', winner === 0 ? botName : topName)
      : won === null ? t('draw') : won ? t('victory') : t('defeat');
    const winAvatar = winner === 1 ? setup.opponent.avatar : p.avatar;
    const body = h('div', { class: `panel result-panel ${won === false && !twoHumans ? 'lose' : 'win'}` },
      party ? null : h('div', { class: 'result-avatar-wrap' }, h('img', { class: 'result-avatar', src: avatarUrl(winAvatar), alt: '' })),
      h('h2', { class: `result-title ${twoHumans ? 'named' : ''}`, 'data-text': title }, title),
      extra?.reason === 'forfeit' ? h('p', { class: 'muted center' }, tr('Opponent forfeited')) : null,
      h('div', { class: 'result-score' },
        h('span', { class: 'blue' }, String(score[0])), h('i', null, '–'), h('span', { class: 'pink' }, String(score[1]))),
      h('div', { class: 'result-meta' }, `${t('duration')} ${fmtTime(duration)}`,
        typeof extra?.rating === 'number' ? ` · ${t('rating')} ${extra.rating}` : ''),
    );
    // Style summary
    const sides: Side[] = twoHumans ? [0, 1] : [0];
    body.append(h('div', { class: 'style-sum' }, ...sides.map((s) => h('div', { class: `style-line ${s ? 'pink' : 'blue'}` },
      h('span', { class: 'style-pts' }, icon('star', 16), tr('{0} style', style.points[s].toLocaleString())),
      style.best[s] > 1 ? h('span', { class: 'muted' }, tr('best combo ×{0}', style.best[s])) : null,
      h('span', { class: 'style-tags' }, ...Object.entries(style.counts[s]).map(([k, v]) => h('i', null, `${k === 'MULTI BANK' ? tr('MULTI BANK') : tr(k)}${v > 1 ? ` ×${v}` : ''}`)))))));

    if (rewards && (rewards.xp || rewards.coins)) {
      const lv = levelInfo(profile.value.xp);
      const bar = h('div', { class: 'xp-bar' }, h('i', { style: `width:${Math.round(levelInfo(rewards.xpBefore).pct * 100)}%` }));
      body.append(h('div', { class: 'rewards' },
        h('div', { class: 'reward-chip' }, icon('star', 18), tr('+{0} XP', rewards.xp)),
        rewards.coins ? h('div', { class: 'reward-chip coin' }, icon('coin', 18), `+${rewards.coins}`) : null,
      ), h('div', { class: 'xp-row' }, h('span', null, `${t('level')} ${lv.level}`), bar));
      requestAnimationFrame(() => setTimeout(() => {
        (bar.firstChild as HTMLElement).style.width = `${Math.round(lv.pct * 100)}%`;
      }, 300));
      if (rewards.levelAfter > rewards.levelBefore) {
        body.append(h('div', { class: 'levelup' }, tr('LEVEL UP → {0}', rewards.levelAfter)));
        setTimeout(() => audio.play('reward'), 700);
      }
    }
    rewards?.unlocked.forEach((a, i) => {
      body.append(h('div', { class: 'ach-unlock', style: `animation-delay:${0.5 + i * 0.2}s` }, icon('trophy', 18), `${tr(a.name)} · \u2066+${a.coins}\u2069`));
    });
    if (sample && setup.rivalId !== 'shadow') {
      body.append(h('p', { class: 'muted small center' }, icon('ghost', 14), ' ' + tr('Your Shadow learned from this match.')));
    }
    // Extras: stats, replay, clip
    body.append(h('div', { class: 'result-tools' },
      btn(tr('Stats'), () => openStats(stats.stats, twoHumans), { cls: 'small', icon: 'chart' }),
      lastClip ? btn(tr('Replay'), () => { resultEl?.classList.add('hidden'); runStrikeCam(() => resultEl?.classList.remove('hidden')); }, { cls: 'small', icon: 'film' }) : null,
      lastClip ? btn(tr('Save clip'), saveClip, { cls: 'small', icon: 'download' }) : null));

    const actions = h('div', { class: 'stack' });
    if (setup.resultActions) setup.resultActions(won, actions);
    else if (online) {
      actions.append(
        btn(t('rematch'), () => { net.send({ t: 'rematch' }); toast(tr('Rematch requested')); }, { cls: 'primary rematch-btn', icon: 'reset' }),
        btn(t('mainMenu'), exit, { cls: 'ghost' }));
    } else {
      actions.append(
        btn(t('playAgain'), () => { hideResult(); restart(); }, { cls: 'primary', icon: 'play' }),
        btn(t('mainMenu'), exit, { cls: 'ghost' }));
    }
    body.append(actions);
    resultEl = h('div', { class: 'panel-overlay result no-steer' }, body);
    overlay.append(resultEl);
  }

  function restart() {
    rewardsShown = false;
    ended = false;
    setScore([0, 0]);
    renderer.fx.clear();
    audio.duck(false);
    resetTrackers();
    if (beatMode) { beat.stop(); beat.start(); }
    ctrl.restart();
  }

  // ---------------------------------------------------------------- controller
  // Created last so every overlay helper above is initialised before hooks fire.
  const ctrl: Controller = online
    ? new OnlineMatch(setup.online!.you, hooks)
    : new LocalMatch({
      ai: local2p || (party && !party.vsAi) ? null : (setup.difficulty ?? 2),
      aiLevel: setup.aiLevel,
      winScore: practice ? 0 : setup.winScore,
      timer: practice ? 0 : setup.timer,
      suddenDeath: setup.suddenDeath,
      practice: setup.practice,
      mutators: setup.mutators,
      goalValue: beatMode ? (s) => mult[s] : undefined,
      team: party?.team,
      powerups: !!setup.powerups && !practice && !setup.mutators?.length && !party,
    }, hooks);
  ctrlRef = ctrl;
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__ns = { ctrl, renderer, style, stats };
  if (online) { hooks.onCountdown(3); }

  const input = new Input(screen, renderer, local2p, (side, x, y) => ctrl.setTarget(side, x, y));
  if (party) input.enabled = false;
  const offParty = party ? party.subscribe((who, x, y) => (ctrl as LocalMatch).setWho(who, x, y)) : () => {};

  // ---------------------------------------------------------------- loop
  let raf = 0;
  let last = performance.now();
  let lastClock = '';
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (camActive) return;
    frameEvents = [];
    ctrl.update(dt);
    const rs: RenderState = ctrl.renderState();
    if (local2p) rs.fogBoth = true;
    if (beatMode) rs.beat = beat.phase();
    renderer.draw(rs, dt);
    renderPowers(rs.power);
    const live = ctrl.phase === 'playing';
    if (live) gameTime += dt;
    stats.frame(rs, gameTime, dt, live);
    style.update(gameTime);
    if (live || captureNext) cam.push(gameTime, rs, frameEvents);
    if (captureNext) { captureNext = false; lastClip = cam.capture(); cam.clear(); }
    if (style.combo[0] <= 1 && comboBot.classList.contains('on')) renderCombo();
    // Keep the HUD in sync with authoritative score (e.g. after a rejoin).
    const sc = ctrl.score;
    if (scoreBot.textContent !== String(sc[0]) || scoreTop.textContent !== String(sc[1])) setScore(sc);
    const c = ctrl.clock();
    const txt = c === null ? (online ? (split ? tr('PHONE + PHONE') : setup.nearby ? `${t('nearby').toUpperCase()}${net.rtt ? ` · ${net.rtt} ms` : ''}` : tr('LIVE')) : practice ? '∞' : `${t('winScore')} ${setup.winScore}`) : fmtTime(c);
    if (txt !== lastClock) {
      clockEl.textContent = txt;
      clockEl.classList.toggle('urgent', c !== null && c <= 10);
      lastClock = txt;
    }
  };

  const onResize = () => layout();
  const onVis = () => { if (document.hidden && !online && !ended) openPause(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'p') pauseEl ? closePause() : openPause(); };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('keydown', onKey);

  requestAnimationFrame(() => {
    layout();
    raf = requestAnimationFrame(frame);
  });
  audio.play('start');
  if (beatMode) { beat.start(); renderMult(); } else audio.playMusic('game');
  // Lets a reloaded / restarted app rejoin this match via its resume token.
  if (online) sessionStorage.setItem('ns-inmatch', '1');

  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(raf);
    stopCam?.();
    input.destroy();
    offParty();
    ctrl.destroy();
    offStatus(); offLeft();
    clearInterval(netTimer);
    if (beatMode) beat.stop();
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('keydown', onKey);
    audio.duck(false);
    screen.remove();
  }
  function exit() {
    if (online) { net.disconnect(); sessionStorage.removeItem('ns-inmatch'); }
    cleanup();
    setup.onExit();
  }

  // Exposed for the router's back button
  (screen as HTMLElement & { requestBack?: () => void }).requestBack = () => (pauseEl ? closePause() : ended ? exit() : openPause());
  return cleanup;
}

/** Shrinks one big word so longer translations stay on the screen. */
function fitWidth(el: HTMLElement) {
  el.style.fontSize = '';
  el.style.whiteSpace = 'nowrap';
  const max = innerWidth * 0.86, w = el.offsetWidth;
  if (w > max) el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * max) / w}px`;
}

export const difficultyName = (i: number) => tr(DIFFICULTIES[i]?.name ?? '');

// ---------------------------------------------------------------- stats modal
export function openStats(st: MatchStats, both: boolean) {
  const pal = palette();
  const sides: Side[] = both ? [0, 1] : [0];
  const tiles = (side: Side) => {
    const s = summary(st, side);
    return h('div', { class: 'stat-tiles' },
      tile(tr('Shots'), s.shots), tile(tr('Saves'), s.saves), tile(tr('Save %'), s.savePct),
      tile(tr('Top speed'), tr('{0} km/h', s.top)), tile(tr('Avg shot'), tr('{0} km/h', s.avg)), tile(tr('Goals'), s.goals));
  };
  const tile = (label: string, v: string | number) => h('div', { class: 'stat-tile' }, h('strong', null, String(v)), h('small', null, label));

  // Heatmap of where you hit the puck from (your half).
  const heat = h('canvas', { class: 'heatmap', width: 300, height: 240, 'aria-label': tr('Where you hit the puck from') }) as HTMLCanvasElement;
  const g = heat.getContext('2d')!;
  const max = Math.max(1, ...st.heat);
  const cw = heat.width / HEAT_COLS, ch = heat.height / HEAT_ROWS;
  g.fillStyle = '#060a1c'; g.fillRect(0, 0, heat.width, heat.height);
  for (let r = 0; r < HEAT_ROWS; r++) {
    for (let c = 0; c < HEAT_COLS; c++) {
      const v = st.heat[r * HEAT_COLS + c] / max;
      if (!v) continue;
      g.fillStyle = heatColor(v);
      g.globalAlpha = 0.25 + v * 0.75;
      g.fillRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
    }
  }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 1); g.lineTo(heat.width, 1); g.stroke(); // centre line
  g.strokeStyle = pal.p1;
  g.beginPath(); g.arc(heat.width / 2, heat.height, 64, Math.PI, 0); g.stroke(); // your goal crease

  // Shot speed over time (SVG sparkline).
  const W = 300, H = 90;
  const dur = Math.max(1, st.duration);
  const line = (side: Side) => {
    const pts = st.sides[side].speeds;
    if (pts.length < 2) return '';
    return pts.map((p, i) => `${i ? 'L' : 'M'}${((p.t / dur) * W).toFixed(1)},${(H - (kmh(p.v) / 85) * H).toFixed(1)}`).join(' ');
  };
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="spark" role="img" aria-label="${tr('Shot speed over the match')}">
    <line x1="0" y1="${H - (70 / 85) * H}" x2="${W}" y2="${H - (70 / 85) * H}" stroke="rgba(255,200,61,.35)" stroke-dasharray="4 4"/>
    ${sides.map((s) => `<path d="${line(s)}" fill="none" stroke="${s ? pal.p2 : pal.p1}" stroke-width="2.2" stroke-linejoin="round"/>`).join('')}
  </svg>`;
  modal(h('div', { class: 'stats-modal' },
    h('h2', { class: 'panel-title' }, tr('Match stats')),
    ...sides.map((s) => h('div', { class: 'stack' }, both ? h('h3', { class: `stat-head ${s ? 'pink' : 'blue'}` }, s ? tr('Top player') : tr('Bottom player')) : null, tiles(s))),
    h('h3', { class: 'stat-head' }, tr('Shot speed (km/h)')),
    h('div', { class: 'spark-wrap', html: svg }),
    h('p', { class: 'muted small' }, tr('Dashed line: 70 km/h rocket threshold.')),
    h('h3', { class: 'stat-head' }, tr('Where you hit from')),
    heat,
    h('p', { class: 'muted small' }, tr('Your half of the table, centre line at the top. Brighter = more hits.'))));
}

function heatColor(v: number) {
  return v > 0.75 ? '#FFC83D' : v > 0.5 ? '#FF6B2B' : v > 0.25 ? '#FF2BD6' : '#00BFFF';
}
