// Animated menu backdrop: a neon puck ricocheting with a trail over the
// synthwave background. Pauses itself while hidden or during gameplay.
import { puckImg, tinted } from '../game/assets';

export class MenuBackdrop {
  private g: CanvasRenderingContext2D;
  private raf = 0;
  private x = 120; private y = 200; private vx = 260; private vy = 340;
  private trail: { x: number; y: number }[] = [];
  private last = 0;
  private running = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    window.addEventListener('resize', () => this.size());
    this.size();
  }

  private size() {
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private tick(dt: number) {
    const W = innerWidth, H = innerHeight, r = Math.max(18, Math.min(W, H) * 0.035);
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.x < r || this.x > W - r) { this.vx *= -1; this.x = Math.max(r, Math.min(W - r, this.x)); }
    if (this.y < r || this.y > H - r) { this.vy *= -1; this.y = Math.max(r, Math.min(H - r, this.y)); }
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 22) this.trail.shift();
    const g = this.g;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const tex = tinted('trail', '#00E5FF', 0.2);
    this.trail.forEach((p, i) => {
      const k = (i + 1) / this.trail.length;
      const s = r * 3 * k;
      g.globalAlpha = 0.35 * k;
      g.drawImage(tex, p.x - s / 2, p.y - s / 2, s, s);
    });
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const s = r * (256 / 78);
    g.globalAlpha = 0.85;
    g.drawImage(puckImg('classic'), this.x - s / 2, this.y - s / 2, s, s);
    g.globalAlpha = 1;
  }
}
