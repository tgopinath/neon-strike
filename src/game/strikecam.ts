// Strike Cam: keeps the last few seconds of a match and plays the winning
// goal back in slow motion with a long neon trail. The replay can be recorded
// straight off the canvas (MediaRecorder) into a short clip for sharing.
import type { PhysEvent } from '../../shared/types';
import type { Renderer, RenderState } from './renderer';

interface Frame { t: number; s: RenderState; ev: PhysEvent[] }

const KEEP = 4.5; // seconds buffered
const CLIP = 3.2; // seconds shown

export class StrikeCam {
  private buf: Frame[] = [];

  push(t: number, s: RenderState, ev: PhysEvent[]) {
    this.buf.push({
      t,
      s: {
        ...s,
        puck: { ...s.puck },
        mallets: [{ ...s.mallets[0] }, { ...s.mallets[1] }],
        extra: s.extra?.map((p) => ({ ...p })),
        more: s.more?.map((m) => ({ ...m })),
        mods: s.mods ? { ...s.mods, obstacles: s.mods.obstacles?.map((o) => ({ ...o })) } : undefined,
      },
      ev: ev.slice(),
    });
    while (this.buf.length && t - this.buf[0].t > KEEP) this.buf.shift();
  }

  /** Freeze the buffer right after a goal. */
  capture(): Frame[] {
    const end = this.buf.length ? this.buf[this.buf.length - 1].t : 0;
    return this.buf.filter((f) => end - f.t <= CLIP);
  }

  clear() { this.buf = []; }
}

export interface PlayOpts {
  speed?: number; // playback rate (0.35 = slow motion)
  onEvent?: (e: PhysEvent) => void;
  onDone?: () => void;
}

/** Play captured frames through the renderer. Returns a stop function. */
export function playClip(renderer: Renderer, frames: Frame[], opts: PlayOpts = {}) {
  if (frames.length < 2) { opts.onDone?.(); return () => {}; }
  const speed = opts.speed ?? 0.35;
  const t0 = frames[0].t, t1 = frames[frames.length - 1].t;
  let tau = t0;
  let idx = 0;
  let last = performance.now();
  let raf = 0;
  let stopped = false;
  const oldTrail = renderer.trailLen;
  renderer.trailLen = 46;
  renderer.resetTrail();
  renderer.fx.clear();
  const tick = (now: number) => {
    if (stopped) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // Ease into extra-slow motion for the final half second.
    const nearEnd = t1 - tau < 0.5 ? 0.55 : 1;
    tau = Math.min(t1, tau + dt * speed * nearEnd);
    while (idx < frames.length - 1 && frames[idx + 1].t <= tau) {
      idx++;
      frames[idx].ev.forEach((e) => opts.onEvent?.(e));
    }
    const a = frames[idx], b = frames[Math.min(frames.length - 1, idx + 1)];
    const k = b.t === a.t ? 0 : (tau - a.t) / (b.t - a.t);
    const L = (u: number, v: number) => u + (v - u) * k;
    const s: RenderState = {
      ...a.s,
      puck: { x: L(a.s.puck.x, b.s.puck.x), y: L(a.s.puck.y, b.s.puck.y) },
      mallets: [
        { x: L(a.s.mallets[0].x, b.s.mallets[0].x), y: L(a.s.mallets[0].y, b.s.mallets[0].y) },
        { x: L(a.s.mallets[1].x, b.s.mallets[1].x), y: L(a.s.mallets[1].y, b.s.mallets[1].y) },
      ],
      puckVisible: true,
      fog: false,
    };
    renderer.draw(s, dt * speed);
    if (tau >= t1) {
      // Hold the last frame briefly for the goal explosion.
      let hold = 0.9;
      const holdTick = (n2: number) => {
        if (stopped) return;
        const d2 = Math.min(0.05, (n2 - last) / 1000);
        last = n2;
        hold -= d2;
        renderer.draw({ ...s, puckVisible: false }, d2);
        if (hold > 0) raf = requestAnimationFrame(holdTick);
        else finish();
      };
      raf = requestAnimationFrame(holdTick);
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  const finish = () => {
    if (stopped) return;
    stopped = true;
    renderer.trailLen = oldTrail;
    renderer.caption = null;
    opts.onDone?.();
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); finish(); };
}

/** Record whatever `play` draws onto the canvas into a video Blob. */
export function recordCanvas(canvas: HTMLCanvasElement, play: (done: () => void) => void): Promise<{ blob: Blob; ext: string } | null> {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = typeof MediaRecorder !== 'undefined' ? types.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
  if (!mime || !canvas.captureStream) return Promise.resolve(null);
  return new Promise((resolve) => {
    const stream = canvas.captureStream(60);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve({ blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' });
    };
    rec.start(100);
    play(() => setTimeout(() => rec.stop(), 150));
  });
}

export async function shareOrDownload(blob: Blob, name: string, text: string) {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'shared'; } catch { /* cancelled */ return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
