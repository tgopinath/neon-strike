// Canvas renderer. Draws in table units through one transform; the static
// arena is cached in an offscreen canvas at device resolution and only rebuilt
// on resize / theme / quality changes.
//
// Views
// - full:   the whole table, portrait (normal play)
// - half:   only the bottom half, centre line on the top edge (Phone + Phone)
// - rotate: the whole table turned sideways for a landscape TV (Party)
import {
  TABLE_W, TABLE_H, CENTER_Y, PUCK_R, MALLET_R, GOAL_W, GOAL_X0, GOAL_X1,
} from '../../shared/constants';
import type { Mods } from '../../shared/types';
import { BIG_SCALE, ORB_R, type PowerKind, type PowerView } from '../../shared/powerups';

/** Power-up colours (also used by the HUD). */
export const POWER_COLORS: Record<PowerKind, string> = { big: '#ffb020', split: '#b46cff', freeze: '#7fe7ff', magnet: '#ff5c7a' };

/** Simple vector glyph for a power (unit size ~1, centred). Shared with the HUD icons. */
export function powerGlyph(g: CanvasRenderingContext2D, kind: PowerKind, x: number, y: number, r: number) {
  g.save();
  g.translate(x, y);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = r * 0.16;
  g.beginPath();
  if (kind === 'big') {
    g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    g.moveTo(-r * 0.3, 0); g.lineTo(r * 0.3, 0); g.moveTo(0, -r * 0.3); g.lineTo(0, r * 0.3);
  } else if (kind === 'split') {
    g.arc(-r * 0.32, r * 0.12, r * 0.3, 0, Math.PI * 2);
    g.moveTo(r * 0.62, -r * 0.12); g.arc(r * 0.32, -r * 0.12, r * 0.3, 0, Math.PI * 2);
  } else if (kind === 'freeze') {
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      g.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); g.lineTo(-Math.cos(a) * r * 0.7, -Math.sin(a) * r * 0.7);
    }
  } else {
    g.moveTo(-r * 0.45, -r * 0.55); g.lineTo(-r * 0.45, r * 0.05);
    g.arc(0, r * 0.05, r * 0.45, Math.PI, 0, true);
    g.lineTo(r * 0.45, -r * 0.55);
  }
  g.stroke();
  g.restore();
}
import { ART, img, tinted, puckImg, malletImg } from './assets';
import { Effects } from './effects';
import type { Theme } from '../progression/cosmetics';
import type { Quality } from '../core/settings';

export interface RenderState {
  puck: { x: number; y: number };
  puckVisible: boolean;
  mallets: [{ x: number; y: number }, { x: number; y: number }];
  speed: number; // puck speed TU/s
  spin: number;
  /** Extra pucks (multi-puck). */
  extra?: { x: number; y: number; s: number }[];
  /** Extra mallets (party 2v2). */
  more?: { x: number; y: number; side: 0 | 1 }[];
  mods?: Mods;
  time?: number;
  /** Fog of war: only show pucks near the player's mallet(s). */
  fog?: boolean;
  /** Local 2P fog shows near both sides. */
  fogBoth?: boolean;
  /** Beat mode: 0..1 phase since the last beat. */
  beat?: number;
  /** Hide the top mallet (Daily Shot). */
  hideOpp?: boolean;
  /** Gates already passed (bitmask), Daily Shot. */
  gatesDone?: number;
  /** Power-ups: orb and per-side effects (view sides: 0 = bottom). */
  power?: PowerView;
}

export interface Look {
  theme: Theme;
  puckSkin: string;
  puckColor: string;
  malletSkins: [string, string];
  malletColors: [string, string];
  trail: string;
  goalFx: string;
  /** Player colours (palette). */
  p1?: string;
  p2?: string;
}

export type View = 'full' | 'half' | 'rotate';

const MARGIN = 34; // room for the border glow, in TU
const FOG_R = 380;

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private staticLayer = document.createElement('canvas');
  private dpr = 1;
  scale = 1; // CSS px per TU
  ox = 0; oy = 0; // CSS px offset of table origin
  private cssW = 0; private cssH = 0;
  readonly fx = new Effects();
  private trail: { x: number; y: number; s: number }[] = [];
  private angle = 0;
  private time = 0;
  private malletFlash: [number, number] = [0, 0];
  private goalGlow: [number, number] = [0, 0];
  private pulses = Array.from({ length: 5 }, () => this.newPulse(true));
  quality: Quality = 'high';
  view: View = 'full';
  /** Trail length in samples (Strike Cam stretches it). */
  trailLen = 18;
  /** Text drawn on the canvas itself (so recorded clips include it). */
  caption: { top?: string; bottom?: string; badge?: string } | null = null;
  /** CSS px reserved by HUD bars around the table. */
  insets = { top: 0, bottom: 0, left: 0, right: 0 };

  constructor(canvas: HTMLCanvasElement, public look: Look) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: true, desynchronized: true } as CanvasRenderingContext2DSettings)!;
  }

  private get P1() { return this.look.p1 ?? '#00BFFF'; }
  private get P2() { return this.look.p2 ?? '#FF2BD6'; }

  setQuality(q: Quality) {
    this.quality = q;
    this.fx.setQuality(q);
    this.resize(true);
  }

  setLook(look: Look) {
    this.look = look;
    this.buildStatic();
  }

  /** Fit the table into the canvas' CSS box, preserving aspect ratio. */
  resize(force = false) {
    const r = this.canvas.getBoundingClientRect();
    const cap = this.quality === 'low' ? 1 : this.quality === 'medium' ? 1.5 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    if (!force && r.width === this.cssW && r.height === this.cssH && dpr === this.dpr) return;
    this.cssW = r.width; this.cssH = r.height; this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    const { top, bottom, left, right } = this.insets;
    const aw = Math.max(50, r.width - left - right), ah = Math.max(50, r.height - top - bottom);
    if (this.view === 'half') {
      // Own half fills the screen; the centre line sits exactly on the top edge.
      this.scale = Math.min(aw / (TABLE_W + MARGIN * 2), ah / (CENTER_Y + MARGIN));
      this.ox = left + (aw - TABLE_W * this.scale) / 2;
      this.oy = top - CENTER_Y * this.scale;
    } else if (this.view === 'rotate') {
      this.scale = Math.min(aw / (TABLE_H + MARGIN * 2), ah / (TABLE_W + MARGIN * 2));
      this.ox = left + (aw - TABLE_H * this.scale) / 2;
      this.oy = top + (ah - TABLE_W * this.scale) / 2;
    } else {
      this.scale = Math.min(aw / (TABLE_W + MARGIN * 2), ah / (TABLE_H + MARGIN * 2));
      this.ox = left + (aw - TABLE_W * this.scale) / 2;
      this.oy = top + (ah - TABLE_H * this.scale) / 2;
    }
    this.buildStatic();
  }

  /** Client (CSS px relative to canvas) -> table units. */
  toTable(cx: number, cy: number) {
    if (this.view === 'rotate') return { x: (cy - this.oy) / this.scale, y: TABLE_H - (cx - this.ox) / this.scale };
    return { x: (cx - this.ox) / this.scale, y: (cy - this.oy) / this.scale };
  }

  /** Table units -> CSS px relative to the canvas. */
  toScreen(x: number, y: number) {
    if (this.view === 'rotate') return { x: this.ox + (TABLE_H - y) * this.scale, y: this.oy + x * this.scale };
    return { x: this.ox + x * this.scale, y: this.oy + y * this.scale };
  }

  /** Table rect in CSS px (used to place DOM overlays). */
  tableRect() {
    if (this.view === 'rotate') return { x: this.ox, y: this.oy, w: TABLE_H * this.scale, h: TABLE_W * this.scale };
    return { x: this.ox, y: this.oy, w: TABLE_W * this.scale, h: TABLE_H * this.scale };
  }

  private setTableTransform(g: CanvasRenderingContext2D, shakeX = 0, shakeY = 0) {
    const k = this.scale * this.dpr;
    if (this.view === 'rotate') {
      g.setTransform(0, k, -k, 0, (this.ox + TABLE_H * this.scale + shakeX) * this.dpr, (this.oy + shakeY) * this.dpr);
    } else {
      g.setTransform(k, 0, 0, k, (this.ox + shakeX) * this.dpr, (this.oy + shakeY) * this.dpr);
    }
  }

  private buildStatic() {
    const c = this.staticLayer;
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    this.setTableTransform(g);
    const th = this.look.theme;
    const P1 = this.P1, P2 = this.P2;
    const rad = 36;

    // goal pockets (behind the border)
    for (const top of [true, false]) {
      const y = top ? -40 : TABLE_H;
      const grad = g.createLinearGradient(0, top ? -40 : TABLE_H + 40, 0, top ? 0 : TABLE_H);
      grad.addColorStop(0, '#000');
      grad.addColorStop(1, '#03040c');
      g.fillStyle = grad;
      g.fillRect(GOAL_X0, y, GOAL_W, 40);
    }

    // table surface (clipped to the rounded rect)
    g.save();
    roundRect(g, 0, 0, TABLE_W, TABLE_H, rad);
    g.clip();
    g.drawImage(img('table'), 0, 0, TABLE_W, TABLE_H);
    // player zones
    const zb = g.createLinearGradient(0, TABLE_H, 0, CENTER_Y);
    zb.addColorStop(0, hexA(P1, 0.16)); zb.addColorStop(1, hexA(P1, 0.0));
    g.fillStyle = zb; g.fillRect(0, CENTER_Y, TABLE_W, CENTER_Y);
    const zt = g.createLinearGradient(0, 0, 0, CENTER_Y);
    zt.addColorStop(0, hexA(P2, 0.16)); zt.addColorStop(1, hexA(P2, 0.0));
    g.fillStyle = zt; g.fillRect(0, 0, TABLE_W, CENTER_Y);
    // theme wash
    const wash = g.createRadialGradient(TABLE_W / 2, CENTER_Y, 50, TABLE_W / 2, CENTER_Y, 900);
    wash.addColorStop(0, hexA(th.primary, 0.08)); wash.addColorStop(1, hexA(th.secondary, 0.04));
    g.fillStyle = wash; g.fillRect(0, 0, TABLE_W, TABLE_H);
    // goal creases
    g.lineWidth = 4;
    for (const [y, col, a0, a1] of [[0, P2, 0, Math.PI], [TABLE_H, P1, Math.PI, Math.PI * 2]] as const) {
      g.strokeStyle = hexA(col, 0.18); g.lineWidth = 14;
      g.beginPath(); g.arc(TABLE_W / 2, y, 210, a0, a1); g.stroke();
      g.strokeStyle = hexA(col, 0.7); g.lineWidth = 3;
      g.beginPath(); g.arc(TABLE_W / 2, y, 210, a0, a1); g.stroke();
    }
    // centre line
    g.fillStyle = hexA(th.primary, 0.22); g.fillRect(0, CENTER_Y - 9, TABLE_W, 18);
    g.fillStyle = hexA(th.primary, 0.9); g.fillRect(0, CENTER_Y - 2.5, TABLE_W, 5);
    g.restore();

    // centre circle
    const cc = tinted('centerCircle', th.primary, 0.4);
    const ccs = (150 / ART.centerRing) * ART.centerSize;
    g.globalCompositeOperation = 'lighter';
    g.drawImage(cc, TABLE_W / 2 - ccs / 2, CENTER_Y - ccs / 2, ccs, ccs);
    // goal glows
    const gw = GOAL_W * 1.5, gh = gw / 2;
    g.drawImage(tinted('goalGlow', P2, 0.2), TABLE_W / 2 - gw / 2, -gh / 2, gw, gh);
    g.drawImage(tinted('goalGlow', P1, 0.2), TABLE_W / 2 - gw / 2, TABLE_H - gh / 2, gw, gh);
    // dual-tone border
    const [bw, bh] = this.borderSize();
    const pad = ART.borderPad * (TABLE_W / ART.table[0]);
    g.globalAlpha = 0.8;
    g.drawImage(tinted('border', th.secondary, 0), -pad - 6, -pad - 6, bw + 12, bh + 12);
    g.globalAlpha = 1;
    g.drawImage(tinted('border', th.primary, 0.55), -pad, -pad, bw, bh);
    g.globalCompositeOperation = 'source-over';
  }

  private borderSize() {
    const k = TABLE_W / ART.table[0];
    return [(ART.table[0] + ART.borderPad * 2) * k, (ART.table[1] + ART.borderPad * 2) * k];
  }

  private newPulse(randomY = false) {
    const col = Math.floor(Math.random() * 19) + 1;
    return { x: col * 50, y: randomY ? Math.random() * TABLE_H : -200, v: 260 + Math.random() * 420, dir: Math.random() < 0.5 ? 1 : -1 };
  }

  onHit(side: 0 | 1) { this.malletFlash[side] = 1; }
  onGoalGlow(scorer: 0 | 1) { this.goalGlow[scorer === 0 ? 1 : 0] = 1; }
  resetTrail() { this.trail.length = 0; }

  private drawOrb(g: CanvasRenderingContext2D, x: number, y: number, kind: PowerKind, ttl: number) {
    const c = POWER_COLORS[kind];
    const blink = ttl < 2 ? (Math.sin(this.time * 18) > 0 ? 1 : 0.35) : 1;
    const pulse = 1 + Math.sin(this.time * 5) * 0.07;
    g.save();
    g.globalAlpha = blink;
    g.globalCompositeOperation = 'lighter';
    const grad = g.createRadialGradient(x, y, ORB_R * 0.2, x, y, ORB_R * 1.9);
    grad.addColorStop(0, hexA(c, 0.55));
    grad.addColorStop(1, hexA(c, 0));
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, ORB_R * 1.9, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(8,10,24,0.85)';
    g.strokeStyle = c;
    g.lineWidth = 6;
    g.beginPath(); g.arc(x, y, ORB_R * pulse, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#ffffff';
    powerGlyph(g, kind, x, y, ORB_R * 0.8);
    g.restore();
  }

  draw(s: RenderState, dt: number) {
    this.time += dt;
    this.fx.update(dt);
    const g = this.g;
    const { theme } = this.look;
    const P1 = this.P1, P2 = this.P2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const sh = this.fx.shake;
    const sx = sh ? (Math.random() - 0.5) * sh * this.scale : 0;
    const sy = sh ? (Math.random() - 0.5) * sh * this.scale : 0;
    g.drawImage(this.staticLayer, sx * this.dpr, sy * this.dpr);
    this.setTableTransform(g, sx, sy);
    const hi = this.quality !== 'low';

    g.globalCompositeOperation = 'lighter';
    // border pulse + energy lines
    if (hi) {
      const [bw, bh] = this.borderSize();
      const pad = ART.borderPad * (TABLE_W / ART.table[0]);
      const beatBoost = s.beat !== undefined ? Math.max(0, 1 - s.beat * 3) * 0.6 : 0;
      g.globalAlpha = Math.min(1, 0.12 + 0.12 * Math.sin(this.time * 2.2) + Math.min(0.5, s.speed / 6000) + beatBoost);
      g.drawImage(tinted('border', theme.primary, 0.55), -pad, -pad, bw, bh);
      g.save();
      roundRect(g, 0, 0, TABLE_W, TABLE_H, 36);
      g.clip();
      for (const p of this.pulses) {
        p.y += p.v * p.dir * dt;
        if (p.y > TABLE_H + 200 || p.y < -200) {
          const np = this.newPulse();
          if (np.dir < 0) np.y = TABLE_H + 200;
          Object.assign(p, np);
        }
        const grad = g.createLinearGradient(0, p.y - 160 * p.dir, 0, p.y);
        grad.addColorStop(0, hexA(theme.primary, 0));
        grad.addColorStop(1, hexA(theme.primary, 0.35));
        g.globalAlpha = 1;
        g.fillStyle = grad;
        g.fillRect(p.x - 1.5, Math.min(p.y, p.y - 160 * p.dir), 3, 160);
      }
      g.restore();
    }
    // beat pulse ring from the centre circle
    if (s.beat !== undefined) {
      const k = s.beat;
      g.globalAlpha = Math.max(0, 1 - k) * 0.9;
      g.strokeStyle = theme.secondary;
      g.lineWidth = 10 * (1 - k) + 2;
      g.beginPath(); g.arc(TABLE_W / 2, CENTER_Y, 150 + k * 260, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = Math.max(0, 1 - k * 2) * 0.5;
      g.fillStyle = theme.primary;
      g.fillRect(0, CENTER_Y - 6, TABLE_W, 12);
    }
    // goal light pools flare on goals
    for (const side of [0, 1] as const) {
      if (this.goalGlow[side] <= 0) continue;
      const gw = GOAL_W * 2.2, gh = gw / 2;
      const y = side === 1 ? 0 : TABLE_H;
      g.globalAlpha = this.goalGlow[side];
      g.drawImage(tinted('goalGlow', side === 1 ? P2 : P1, 0.5), TABLE_W / 2 - gw / 2, y - gh / 2, gw, gh);
      this.goalGlow[side] = Math.max(0, this.goalGlow[side] - dt * 0.8);
    }
    g.globalAlpha = 1;

    if (s.mods) this.drawMods(g, s);

    // fog visibility of a point (0..1)
    const fogSeen = (x: number, y: number) => {
      if (!s.fog) return 1;
      const near = [s.mallets[0], ...(s.fogBoth ? [s.mallets[1]] : []), ...(s.more ?? []).filter((m) => m.side === 0 || s.fogBoth)];
      let best = Infinity;
      for (const m of near) best = Math.min(best, Math.hypot(m.x - x, m.y - y));
      return Math.max(0, Math.min(1, (FOG_R - best) / 140));
    };

    // puck trail
    const mainSeen = s.puckVisible ? fogSeen(s.puck.x, s.puck.y) : 0;
    if (s.puckVisible) {
      this.trail.push({ x: s.puck.x, y: s.puck.y, s: s.speed });
      const max = hi ? this.trailLen : Math.ceil(this.trailLen / 2);
      while (this.trail.length > max) this.trail.shift();
      if (mainSeen > 0) { g.globalAlpha = mainSeen; this.drawTrail(g, s, mainSeen); }
    } else this.trail.length = 0;

    // fog radar rings around the player's mallet
    if (s.fog) {
      g.globalCompositeOperation = 'lighter';
      const rings = [s.mallets[0], ...(s.fogBoth ? [s.mallets[1]] : [])];
      rings.forEach((m, i) => {
        g.globalAlpha = 0.25 + 0.1 * Math.sin(this.time * 3);
        g.strokeStyle = i ? P2 : P1;
        g.lineWidth = 3;
        g.setLineDash([18, 14]);
        g.beginPath(); g.arc(m.x, m.y, FOG_R, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
      });
      g.globalAlpha = 1;
    }

    // power-up orb
    const pw = s.power;
    if (pw?.orb) this.drawOrb(g, pw.orb.x, pw.orb.y, pw.orb.kind, pw.orb.ttl);

    // mallets
    g.globalCompositeOperation = 'source-over';
    const ms0 = MALLET_R * (ART.sprite / ART.malletBody);
    s.mallets.forEach((m, i) => {
      if (i === 1 && s.hideOpp) return;
      const im = malletImg(this.look.malletSkins[i]);
      const ms = pw && pw.big[i] > 0 ? ms0 * BIG_SCALE : ms0;
      if (pw && pw.magnet[i] > 0) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = POWER_COLORS.magnet;
        g.globalAlpha = 0.55;
        g.lineWidth = 5;
        g.setLineDash([20, 16]);
        g.lineDashOffset = -this.time * 90;
        g.beginPath(); g.arc(m.x, m.y, MALLET_R * 2.4, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
      g.drawImage(im, m.x - ms / 2, m.y - ms / 2, ms, ms);
      if (pw && pw.freeze[i] > 0) {
        g.save();
        g.fillStyle = 'rgba(160,240,255,0.42)';
        g.beginPath(); g.arc(m.x, m.y, MALLET_R * 1.08, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#e8fdff';
        powerGlyph(g, 'freeze', m.x, m.y, MALLET_R * 0.9);
        g.restore();
      }
      if (this.malletFlash[i] > 0) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = this.malletFlash[i];
        const fs = ms * (1.1 + (1 - this.malletFlash[i]) * 0.5);
        g.drawImage(tinted('spark', this.look.malletColors[i], 0.4), m.x - fs / 2, m.y - fs / 2, fs, fs);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        this.malletFlash[i] = Math.max(0, this.malletFlash[i] - dt * 6);
      }
    });
    s.more?.forEach((m) => {
      g.drawImage(malletImg(this.look.malletSkins[m.side]), m.x - ms0 / 2, m.y - ms0 / 2, ms0, ms0);
    });

    // puck(s)
    const ps = PUCK_R * (ART.sprite / ART.puckBody);
    if (s.puckVisible && mainSeen > 0) {
      this.angle += (s.spin * 0.6 + s.speed * 0.0012) * dt;
      this.drawPuck(g, s.puck.x, s.puck.y, s.speed, this.angle, ps, mainSeen);
    }
    if (s.puckVisible && s.extra) {
      s.extra.forEach((p, i) => {
        const seen = fogSeen(p.x, p.y);
        if (seen > 0) this.drawPuck(g, p.x, p.y, p.s, this.angle * (i % 2 ? -1.3 : 0.8), ps, seen);
      });
    }

    this.fx.draw(g);

    if (this.fx.flash > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = this.fx.flash * 0.4;
      g.fillStyle = theme.primary;
      g.fillRect(-MARGIN, -MARGIN, TABLE_W + MARGIN * 2, TABLE_H + MARGIN * 2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    if (this.caption) this.drawCaption(g);
  }

  private drawPuck(g: CanvasRenderingContext2D, x: number, y: number, speed: number, angle: number, ps: number, alpha: number) {
    g.globalCompositeOperation = 'lighter';
    const pulse = 0.55 + 0.2 * Math.sin(this.time * 6) + Math.min(0.45, speed / 5000);
    g.globalAlpha = pulse * alpha;
    const gs = PUCK_R * 6;
    g.drawImage(tinted('trail', this.look.puckColor, 0.2), x - gs / 2, y - gs / 2, gs, gs);
    g.globalAlpha = alpha;
    g.globalCompositeOperation = 'source-over';
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.drawImage(puckImg(this.look.puckSkin), -ps / 2, -ps / 2, ps, ps);
    g.restore();
    g.globalAlpha = 1;
  }

  /** Mutator / puzzle props: goal widths, wells, portals, blockers, gates. */
  private drawMods(g: CanvasRenderingContext2D, s: RenderState) {
    const m = s.mods!;
    const t = this.time;
    const { theme } = this.look;
    g.save();
    // custom goal mouths
    if (m.goalW) {
      ([[1, 0], [0, TABLE_H]] as const).forEach(([goal, y]) => {
        const w = m.goalW![goal];
        const x0 = (TABLE_W - w) / 2, x1 = (TABLE_W + w) / 2;
        const col = goal === 1 ? this.P2 : this.P1;
        g.globalCompositeOperation = 'source-over';
        if (w < GOAL_W) {
          // closed-off parts of the classic mouth become wall
          g.fillStyle = '#0b1130';
          g.fillRect(GOAL_X0, y - 9, x0 - GOAL_X0, 18);
          g.fillRect(x1, y - 9, GOAL_X1 - x1, 18);
        } else if (w > GOAL_W) {
          g.fillStyle = '#000';
          g.fillRect(x0, goal === 1 ? y - 30 : y, w, 30);
        }
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = col;
        g.globalAlpha = 0.9;
        g.fillRect(x0 - 6, y - 12, 12, 24);
        g.fillRect(x1 - 6, y - 12, 12, 24);
        g.globalAlpha = 0.25;
        g.fillRect(x0, y - 4, w, 8);
      });
    }
    g.globalCompositeOperation = 'lighter';
    // gravity wells
    m.wells?.forEach((w) => {
      for (let i = 0; i < 4; i++) {
        const k = ((t * 0.5 + i / 4) % 1);
        g.globalAlpha = 0.35 * k;
        g.strokeStyle = '#39FF88';
        g.lineWidth = 3;
        g.beginPath(); g.arc(w.x, w.y, w.r * (1 - k) + 40, 0, Math.PI * 2); g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      const core = g.createRadialGradient(w.x, w.y, 0, w.x, w.y, 70);
      core.addColorStop(0, 'rgba(0,0,0,0.95)'); core.addColorStop(0.7, 'rgba(0,0,0,0.6)'); core.addColorStop(1, 'rgba(57,255,136,0)');
      g.globalAlpha = 1;
      g.fillStyle = core;
      g.beginPath(); g.arc(w.x, w.y, 70, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = 'lighter';
    });
    // portals
    m.portals?.forEach((p, i) => {
      const col = i ? '#00E5FF' : '#A020F0';
      for (let k = 0; k < 3; k++) {
        g.globalAlpha = 0.8 - k * 0.22;
        g.strokeStyle = col;
        g.lineWidth = 6 - k * 1.5;
        g.setLineDash([26 - k * 6, 14]);
        g.lineDashOffset = (i ? -1 : 1) * t * 90 * (k + 1);
        g.beginPath(); g.arc(p.x, p.y, p.r - k * 16, 0, Math.PI * 2); g.stroke();
      }
      g.setLineDash([]);
      g.globalAlpha = 0.35;
      g.drawImage(tinted('trail', col, 0.2), p.x - p.r * 1.6, p.y - p.r * 1.6, p.r * 3.2, p.r * 3.2);
    });
    // obstacles and gates
    m.obstacles?.forEach((o, i) => {
      if (o.kind === 'gate') {
        const done = ((s.gatesDone ?? 0) >> i) & 1;
        const col = done ? '#39FF88' : '#FFC83D';
        g.globalAlpha = 0.85;
        g.strokeStyle = col;
        g.lineWidth = 5;
        g.setLineDash([20, 12]);
        g.lineDashOffset = -t * 40;
        g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.globalAlpha = done ? 0.35 : 0.18 + 0.08 * Math.sin(t * 4);
        g.fillStyle = col;
        g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2); g.fill();
        return;
      }
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.fillStyle = '#070b1e';
      g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2); g.fill();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = o.amp ? '#FFC83D' : theme.secondary;
      g.lineWidth = 6;
      g.globalAlpha = 0.95;
      g.beginPath(); g.arc(o.x, o.y, o.r - 3, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 0.3;
      g.lineWidth = 16;
      g.beginPath(); g.arc(o.x, o.y, o.r + 4, 0, Math.PI * 2); g.stroke();
      if (o.amp) {
        g.globalAlpha = 0.15;
        g.fillStyle = '#FFC83D';
        g.fillRect((o.cx ?? o.x) - o.amp, o.y - 3, o.amp * 2, 6);
      }
    });
    g.restore();
  }

  private drawCaption(g: CanvasRenderingContext2D) {
    const c = this.caption!;
    const w = this.canvas.width, hgt = this.canvas.height;
    const k = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.textAlign = 'center';
    g.shadowColor = this.look.theme.primary;
    g.shadowBlur = 14 * k;
    g.fillStyle = '#fff';
    if (c.top) {
      g.font = `900 ${Math.round(20 * k)}px Orbitron, sans-serif`;
      g.fillText(c.top, w / 2, 38 * k);
    }
    if (c.bottom) {
      g.font = `700 ${Math.round(13 * k)}px Orbitron, sans-serif`;
      g.globalAlpha = 0.85;
      g.fillText(c.bottom, w / 2, hgt - 20 * k);
    }
    if (c.badge) {
      g.globalAlpha = 0.6 + 0.4 * Math.abs(Math.sin(this.time * 3));
      g.font = `900 ${Math.round(12 * k)}px Orbitron, sans-serif`;
      g.textAlign = 'left';
      g.fillStyle = '#FF3B3B';
      g.beginPath(); g.arc(18 * k, 64 * k, 6 * k, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff';
      g.fillText(c.badge, 30 * k, 68 * k);
    }
    g.globalAlpha = 1;
    g.shadowBlur = 0;
  }

  private drawTrail(g: CanvasRenderingContext2D, s: RenderState, alpha = 1) {
    const style = this.look.trail;
    if (style === 'none' || this.trail.length < 2) return;
    const n = this.trail.length;
    const strength = Math.min(1, s.speed / 2200) * alpha;
    if (strength < 0.05) return;
    g.globalCompositeOperation = 'lighter';
    const base = tinted('trail', style === 'comet' ? '#FFC83D' : this.look.puckColor, 0.3);
    for (let i = 0; i < n - 1; i++) {
      const a = this.trail[i], b = this.trail[i + 1];
      const k = (i + 1) / n;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.min(6, Math.max(1, Math.floor(dist / 14)));
      for (let j = 0; j < steps; j++) {
        const t = j / steps;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        const kk = k - (1 - t) / n;
        if (style === 'pixel') {
          const size = 8 + 20 * kk;
          g.globalAlpha = strength * kk * 0.9;
          g.fillStyle = (i + j) % 2 ? '#39FF88' : this.look.puckColor;
          g.fillRect(Math.round(x / 12) * 12 - size / 2, Math.round(y / 12) * 12 - size / 2, size, size);
        } else {
          const size = PUCK_R * (style === 'comet' ? 3.6 : 2.6) * (0.3 + 0.7 * kk);
          g.globalAlpha = strength * kk * (style === 'comet' ? 0.7 : 0.55);
          const tex = style === 'rainbow'
            ? tinted('trail', RAINBOW[(i + Math.floor(this.time * 12)) % RAINBOW.length], 0.3)
            : base;
          g.drawImage(tex, x - size / 2, y - size / 2, size, size);
        }
      }
    }
    if (style === 'comet' && strength > 0.5 && Math.random() < 0.5) {
      this.fx.sparks(s.puck.x, s.puck.y, '#FFC83D', 1, 200, 16, 0.4);
    }
    g.globalAlpha = 1;
  }
}

const RAINBOW = ['#FF2BD6', '#A020F0', '#00BFFF', '#00E5FF', '#39FF88', '#FFC83D', '#FF6B2B'];

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const kmh = (speed: number) => Math.round(speed * 0.024);
