// Full-screen Daily Shot player: live attempts (your finger drives the mallet,
// sampled at 30 Hz so the shot can be replayed exactly) and replays.
import { clampToZone } from '../../shared/physics';
import { ShotSim, objectiveText, SHOT_FRAMES, type Puzzle, type ShotResult } from '../../shared/daily';
import { PHYS_DT, TABLE_H } from '../../shared/constants';
import type { PhysEvent } from '../../shared/types';
import { Renderer, type Look } from '../game/renderer';
import { Input } from '../game/input';
import { audio } from '../audio/audio';
import { haptic } from '../core/haptics';
import { settings } from '../core/settings';
import { palette } from '../core/palette';
import { h, icon, btn } from './dom';
import { profile } from '../progression/profile';
import { theme as getTheme, item } from '../progression/cosmetics';
import { tr } from '../core/text';

export interface ShotOpts {
  frames?: [number, number][]; // replay
  label?: string; // e.g. "Try 2 of 3" or "Replay · Nova123"
  onDone: (res: ShotResult | null, frames: [number, number][]) => void;
}

export function openShot(root: HTMLElement, pz: Puzzle, opts: ShotOpts): () => void {
  const replay = !!opts.frames;
  const eq = profile.value.equipped;
  const th = getTheme(eq.theme);
  const pal = palette();
  const look: Look = {
    theme: th, puckSkin: eq.puck, puckColor: item('puck', eq.puck).color,
    malletSkins: [pal.skins[0] ?? eq.mallet, pal.skins[1]], malletColors: [pal.skins[0] ? pal.p1 : item('mallet', eq.mallet).color, pal.p2],
    trail: eq.trail === 'none' ? 'neon' : eq.trail, goalFx: eq.goal, p1: pal.p1, p2: pal.p2,
  };

  const canvas = h('canvas', { class: 'game-canvas', 'aria-label': tr('Daily Shot table') });
  const clockBar = h('i');
  const hint = h('div', { class: 'shot-hint' }, replay ? '' : tr('Drag your mallet to take the shot'));
  const msg = h('div', { class: 'shot-msg', 'aria-live': 'assertive' });
  const top = h('div', { class: 'shot-top' },
    h('div', { class: 'shot-obj' },
      h('small', null, tr('DAILY SHOT #{0}{1}', pz.d, opts.label ? ` · ${opts.label}` : '')),
      h('strong', null, objectiveText(pz))),
    h('button', { class: 'icon-btn', 'aria-label': tr('Close'), onclick: () => { close(); opts.onDone(null, []); } }, icon('close')));
  const bottom = h('div', { class: 'shot-bottom' },
    h('div', { class: 'shot-clock', role: 'progressbar', 'aria-label': tr('Shot clock') }, clockBar), hint);
  const screen = h('div', { class: 'screen game-screen shot-screen' }, h('div', { class: 'game-bg' }), canvas, top, bottom, msg);
  root.append(screen);

  const renderer = new Renderer(canvas, look);
  renderer.quality = settings.value.quality;
  renderer.fx.setQuality(settings.value.quality);
  renderer.trailLen = 30;
  const layout = () => {
    const sr = screen.getBoundingClientRect();
    renderer.insets = { top: top.getBoundingClientRect().bottom - sr.top + 4, bottom: sr.bottom - bottom.getBoundingClientRect().top + 4, left: 6, right: 6 };
    renderer.resize(true);
  };

  let sim = new ShotSim(pz, opts.frames);
  let started = replay;
  let finger: [number, number] = [sim.world.mallets[0].x, sim.world.mallets[0].y];
  let acc = 0;
  let endT = 0;
  const input = new Input(screen, renderer, false, (_s, x, y) => {
    if (replay || sim.result) return;
    const c = clampToZone(0, x, y);
    finger = [c.x, c.y];
    if (!started) { started = true; hint.textContent = ''; audio.play('go'); }
  });
  if (replay) input.enabled = false;

  function fx(e: PhysEvent) {
    if (e.type === 'wall') {
      audio.play('wall', e.intensity);
      renderer.fx.sparks(e.x, e.y, th.primary, Math.round(4 + e.intensity * 12), 300 + e.intensity * 900, 20, 0.35);
      if (sim.hit) {
        const pt = renderer.toScreen(e.x, e.y);
        const n = sim.banks;
        if (n > 0 && pz.kind === 'banks') {
          const el = h('div', { class: 'float-beat', style: `left:${pt.x}px;top:${pt.y}px` }, tr('BANK {0}', n));
          screen.append(el); setTimeout(() => el.remove(), 800);
        }
      }
    } else if (e.type === 'mallet') {
      audio.play('hit', e.intensity);
      renderer.onHit(0);
      renderer.fx.hitFlash(e.x, e.y, look.malletColors[0]);
      renderer.fx.sparks(e.x, e.y, look.malletColors[0], Math.round(6 + e.intensity * 16), 400 + e.intensity * 1300, 24, 0.4);
      if (!replay) haptic('hit', e.intensity);
    } else if (e.type === 'portal') {
      audio.play('wall', 0.9);
      renderer.fx.wave(e.x, e.y, '#A020F0', 320, 0.45, 0.9);
    } else if (e.type === 'gate') {
      audio.play('tick');
      renderer.fx.wave(e.x, e.y, '#39FF88', 260, 0.4, 0.8);
      if (!replay) haptic('style');
    } else if (e.type === 'goal') {
      const col = e.side === 0 ? look.malletColors[0] : pal.p2;
      renderer.fx.goal(500, e.side === 0 ? 0 : TABLE_H, col, look.goalFx, th.secondary);
      renderer.onGoalGlow(e.side ?? 0);
      audio.play('goal');
    }
  }

  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (started && !sim.result) {
      acc += dt;
      while (acc >= PHYS_DT && !sim.result) {
        sim.tick(replay ? undefined : finger).forEach(fx);
        acc -= PHYS_DT;
      }
      if (sim.result) onResult(sim.result);
    }
    if (sim.result) {
      endT += dt;
      if (endT > 1.7 && !finished) finish();
    }
    const w = sim.world;
    const clock = started ? Math.max(0, 1 - sim.frame / SHOT_FRAMES) : 1;
    clockBar.style.width = `${clock * 100}%`;
    clockBar.classList.toggle('urgent', clock < 0.3);
    renderer.draw({
      puck: { x: w.puck.x, y: w.puck.y },
      puckVisible: w.puckActive,
      mallets: [{ x: w.mallets[0].x, y: w.mallets[0].y }, { x: -999, y: -999 }],
      hideOpp: true,
      speed: Math.hypot(w.puck.vx, w.puck.vy),
      spin: w.puck.spin,
      mods: w.mods,
      time: w.time,
      gatesDone: sim.gates,
    }, dt);
  };

  function onResult(r: ShotResult) {
    msg.className = `shot-msg show ${r.ok ? 'ok' : 'bad'}`;
    msg.replaceChildren(h('strong', null, r.ok ? tr('SOLVED') : tr('MISSED')), h('small', null, tr(r.reason)));
    if (r.ok) { audio.play('victory'); haptic('win'); renderer.fx.fireworks(th.primary, th.secondary); }
    else { audio.play('defeat'); haptic('concede'); }
  }

  let finished = false;
  function finish() {
    finished = true;
    const frames = sim.frames;
    const res = sim.result;
    if (replay) {
      bottom.replaceChildren(h('div', { class: 'row gap center-row' },
        btn(tr('Watch again'), () => {
          sim = new ShotSim(pz, opts.frames); acc = 0; endT = 0; finished = false;
          msg.className = 'shot-msg'; renderer.fx.clear(); renderer.resetTrail();
          bottom.replaceChildren(h('div', { class: 'shot-clock' }, clockBar), hint);
        }, { cls: 'small', icon: 'reset' }),
        btn(tr('Done'), () => { close(); opts.onDone(res, frames); }, { cls: 'primary small' })));
      return;
    }
    close();
    opts.onDone(res, frames);
  }

  const onResize = () => layout();
  window.addEventListener('resize', onResize);
  requestAnimationFrame(() => { layout(); raf = requestAnimationFrame(frame); });
  audio.playMusic('game');

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    input.destroy();
    window.removeEventListener('resize', onResize);
    screen.remove();
  }
  (screen as HTMLElement & { requestBack?: () => void }).requestBack = () => { close(); opts.onDone(null, []); };
  return close;
}
