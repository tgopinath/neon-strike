// Pooled particles, shockwaves and camera shake. Coordinates are table units.
import { tinted, type ImageKey } from './assets';

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; grow: number; drag: number;
  tex: CanvasImageSource; alpha: number;
}
interface Wave { x: number; y: number; t: number; dur: number; size: number; tex: CanvasImageSource; alpha: number }
interface Sprite { x: number; y: number; t: number; dur: number; size: number; tex: CanvasImageSource; frames: number }

export class Effects {
  private parts: Particle[] = [];
  private waves: Wave[] = [];
  private sprites: Sprite[] = [];
  shake = 0;
  flash = 0; // full-table flash 0..1
  maxParticles = 500;

  setQuality(q: 'low' | 'medium' | 'high') {
    this.maxParticles = q === 'low' ? 140 : q === 'medium' ? 320 : 600;
  }

  private add(p: Particle) {
    if (this.parts.length >= this.maxParticles) this.parts.shift();
    this.parts.push(p);
  }

  sparks(x: number, y: number, color: string, n: number, speed: number, size = 26, life = 0.45, dir?: number) {
    const tex = tinted('spark', color, 0.5);
    for (let i = 0; i < n; i++) {
      const a = dir === undefined ? Math.random() * Math.PI * 2 : dir + (Math.random() - 0.5) * 1.6;
      const s = speed * (0.35 + Math.random() * 0.75);
      this.add({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.6), max: 0, size: size * (0.6 + Math.random() * 0.8),
        grow: -0.6, drag: 3.2, tex, alpha: 1,
      });
      this.parts[this.parts.length - 1].max = this.parts[this.parts.length - 1].life;
    }
  }

  wave(x: number, y: number, color: string, size: number, dur = 0.5, alpha = 0.9) {
    this.waves.push({ x, y, t: 0, dur, size, tex: tinted('wave', color, 0.3), alpha });
  }

  hitFlash(x: number, y: number, color: string) {
    this.sprites.push({ x, y, t: 0, dur: 0.16, size: 190, tex: tinted('sparks', color, 0.6), frames: 4 });
  }

  burst(key: ImageKey, x: number, y: number, color: string, size: number, dur: number) {
    this.sprites.push({ x, y, t: 0, dur, size, tex: tinted(key, color, 0.5), frames: 1 });
  }

  /** Goal celebration variants (cosmetic setting). */
  goal(x: number, y: number, color: string, style: string, accent: string) {
    this.shake = Math.max(this.shake, 26);
    this.flash = 0.55;
    const up = y < 800 ? 1 : -1; // spray back onto the table
    this.burst('explosion', x, y, color, 620, 0.7);
    this.wave(x, y, color, 900, 0.8);
    this.sparks(x, y, color, 70, 1900, 34, 0.9, up * Math.PI / 2);
    this.sparks(x, y, '#FFFFFF', 24, 1400, 18, 0.6, up * Math.PI / 2);
    if (style === 'shockwave') {
      for (let i = 0; i < 3; i++) setTimeout(() => this.wave(x, y, i % 2 ? accent : color, 1400, 0.9), i * 120);
    } else if (style === 'fireworks') {
      for (let i = 0; i < 5; i++) {
        setTimeout(() => {
          const fx = 200 + Math.random() * 600, fy = 500 + Math.random() * 600;
          const c = [color, accent, '#FFFFFF', '#FFC83D'][i % 4];
          this.burst('firework', fx, fy, c, 420, 0.8);
          this.sparks(fx, fy, c, 30, 900, 22, 0.9);
        }, 120 + i * 160);
      }
    } else if (style === 'glitch') {
      this.shake = 40;
      for (let i = 0; i < 4; i++) setTimeout(() => { this.flash = 0.35; this.shake = 30; }, i * 90);
      this.sparks(500, 800, accent, 40, 2400, 20, 0.5);
    }
  }

  fireworks(color: string, accent: string) {
    const c = [color, accent, '#FFFFFF', '#FFC83D', '#39FF88'];
    for (let i = 0; i < 9; i++) {
      setTimeout(() => {
        const x = 150 + Math.random() * 700, y = 250 + Math.random() * 1100;
        const k = c[i % c.length];
        this.burst('firework', x, y, k, 360 + Math.random() * 200, 0.9);
        this.sparks(x, y, k, 26, 800, 22, 1.0);
      }, i * 220);
    }
  }

  update(dt: number) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.size = Math.max(1, p.size * (1 + p.grow * dt));
    }
    for (let i = this.waves.length - 1; i >= 0; i--) {
      if ((this.waves[i].t += dt) >= this.waves[i].dur) this.waves.splice(i, 1);
    }
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      if ((this.sprites[i].t += dt) >= this.sprites[i].dur) this.sprites.splice(i, 1);
    }
    this.shake *= Math.exp(-9 * dt);
    if (this.shake < 0.3) this.shake = 0;
    this.flash = Math.max(0, this.flash - dt * 1.6);
  }

  draw(g: CanvasRenderingContext2D) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const w of this.waves) {
      const k = w.t / w.dur;
      const s = w.size * (0.15 + 0.85 * (1 - (1 - k) ** 3));
      g.globalAlpha = w.alpha * (1 - k);
      g.drawImage(w.tex, w.x - s / 2, w.y - s / 2, s, s);
    }
    for (const sp of this.sprites) {
      const k = sp.t / sp.dur;
      if (sp.frames > 1) {
        const f = Math.min(sp.frames - 1, Math.floor(k * sp.frames));
        const fw = (sp.tex as HTMLCanvasElement).width / sp.frames;
        const fh = (sp.tex as HTMLCanvasElement).height;
        g.globalAlpha = 1 - k * 0.5;
        g.drawImage(sp.tex, f * fw, 0, fw, fh, sp.x - sp.size / 2, sp.y - sp.size / 2, sp.size, sp.size);
      } else {
        const s = sp.size * (0.4 + 0.6 * Math.sqrt(k));
        g.globalAlpha = 1 - k;
        g.drawImage(sp.tex, sp.x - s / 2, sp.y - s / 2, s, s);
      }
    }
    for (const p of this.parts) {
      g.globalAlpha = p.alpha * Math.min(1, (p.life / p.max) * 1.6);
      g.drawImage(p.tex, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.restore();
  }

  clear() {
    this.parts.length = 0; this.waves.length = 0; this.sprites.length = 0;
    this.shake = 0; this.flash = 0;
  }
}

