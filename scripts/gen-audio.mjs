// Synthesises every NEON STRIKE sound effect and both music loops from code.
// Output: 16-bit PCM WAV (plays on every mobile browser). All audio is
// original and released CC0 with the game. Run: node scripts/gen-audio.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'audio');
const TAU = Math.PI * 2;
let seed = 1234567;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;

function writeWav(path, data, rate) {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0.98 ? 0.98 / peak : 1;
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i] * g)) * 32767), 44 + i * 2);
  const full = join(ROOT, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, buf);
  console.log(path, (buf.length / 1024).toFixed(0) + 'KB');
}

const osc = {
  sine: (p) => Math.sin(p * TAU),
  saw: (p) => 2 * (p - Math.floor(p + 0.5)),
  square: (p) => (p % 1 < 0.5 ? 1 : -1) * 0.7,
  tri: (p) => 1 - 4 * Math.abs(Math.round(p) - p),
};
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

/** Render a voice into `out` at sample offset, with wrap-around for loops. */
function voice(out, rate, start, dur, { f0, f1 = f0, wave = 'sine', gain = 0.5, a = 0.003, d = dur, cutoff = 0, cutoff1 = cutoff, detune = 0, wrap = false }) {
  const n = Math.floor(dur * rate);
  const s0 = Math.floor(start * rate);
  let ph = 0, ph2 = 0.3, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const k = i / n;
    const f = f0 * (f1 / f0) ** k;
    ph += f / rate; ph2 += (f * (1 + detune)) / rate;
    let v = osc[wave](ph);
    if (detune) v = (v + osc[wave](ph2)) * 0.5;
    if (cutoff) {
      const c = cutoff * (cutoff1 / cutoff) ** k;
      const alpha = 1 - Math.exp((-TAU * c) / rate);
      lp += alpha * (v - lp); v = lp;
    }
    const env = Math.min(1, t / a) * Math.exp((-t / d) * 4);
    let idx = s0 + i;
    if (wrap) idx %= out.length; else if (idx >= out.length) break;
    out[idx] += v * env * gain;
  }
}

function noise(out, rate, start, dur, { gain = 0.4, d = dur, hp = 0, lp = 0, lp1 = lp, wrap = false, a = 0.001 }) {
  const n = Math.floor(dur * rate), s0 = Math.floor(start * rate);
  let l = 0, h = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, k = i / n;
    let v = rnd();
    if (lp) { const c = lp * (lp1 / lp) ** k; l += (1 - Math.exp((-TAU * c) / rate)) * (v - l); v = l; }
    if (hp) { const al = 1 / (1 + (TAU * hp) / rate); h = al * (h + v - prev); prev = v; v = h; }
    const env = Math.min(1, t / a) * Math.exp((-t / d) * 4);
    let idx = s0 + i;
    if (wrap) idx %= out.length; else if (idx >= out.length) break;
    out[idx] += v * env * gain;
  }
}

function echo(out, rate, time, fb, mix, wrap = false) {
  const dl = Math.floor(time * rate);
  const res = Float32Array.from(out);
  for (let i = 0; i < out.length + (wrap ? out.length : 0); i++) {
    const j = i % out.length;
    const src = (i - dl + out.length * 2) % out.length;
    if (!wrap && i - dl < 0) continue;
    if (i >= out.length && !wrap) break;
    res[j] += res[src] * fb * (i >= out.length ? 1 : 1);
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] * (1 - mix) + res[i] * mix;
}

function sfx(path, dur, fn, rate = 44100) {
  const out = new Float32Array(Math.floor(dur * rate));
  fn(out, rate);
  // fade the last 10ms to avoid clicks
  const f = Math.floor(0.01 * rate);
  for (let i = 0; i < f; i++) out[out.length - 1 - i] *= i / f;
  writeWav(path, out, rate);
}

// ------------------------------------------------------------------ SFX
sfx('sfx/wall-hit.wav', 0.12, (o, r) => {
  voice(o, r, 0, 0.12, { f0: 1500, f1: 900, gain: 0.35, d: 0.05 });
  voice(o, r, 0, 0.12, { f0: 420, f1: 300, wave: 'tri', gain: 0.4, d: 0.06 });
  noise(o, r, 0, 0.05, { gain: 0.5, d: 0.012, hp: 2000 });
});
sfx('sfx/puck-hit.wav', 0.2, (o, r) => {
  voice(o, r, 0, 0.2, { f0: 210, f1: 110, gain: 0.8, d: 0.09 });
  voice(o, r, 0, 0.2, { f0: 2300, f1: 2100, gain: 0.18, d: 0.05 });
  voice(o, r, 0, 0.2, { f0: 880, f1: 660, wave: 'tri', gain: 0.25, d: 0.05 });
  noise(o, r, 0, 0.04, { gain: 0.6, d: 0.01, hp: 1500 });
});
sfx('sfx/opponent-hit.wav', 0.2, (o, r) => {
  voice(o, r, 0, 0.2, { f0: 180, f1: 95, gain: 0.8, d: 0.09 });
  voice(o, r, 0, 0.2, { f0: 1700, f1: 1550, gain: 0.18, d: 0.05 });
  voice(o, r, 0, 0.2, { f0: 660, f1: 520, wave: 'tri', gain: 0.25, d: 0.05 });
  noise(o, r, 0, 0.04, { gain: 0.55, d: 0.01, hp: 1200 });
});
sfx('sfx/goal.wav', 2.0, (o, r) => {
  voice(o, r, 0, 1.2, { f0: 110, f1: 38, gain: 0.9, d: 0.5 });
  noise(o, r, 0, 1.0, { gain: 0.5, d: 0.35, lp: 6000, lp1: 300 });
  const notes = [72, 76, 79, 84, 88];
  notes.forEach((n, i) => voice(o, r, 0.08 + i * 0.07, 0.9, { f0: midi(n), wave: 'saw', gain: 0.18, d: 0.5, cutoff: 5000, cutoff1: 1200, detune: 0.006 }));
  voice(o, r, 0.45, 1.5, { f0: midi(84), wave: 'tri', gain: 0.15, d: 1.2 });
  echo(o, r, 0.16, 0.4, 0.5);
});
sfx('sfx/countdown.wav', 0.25, (o, r) => {
  voice(o, r, 0, 0.25, { f0: 880, wave: 'square', gain: 0.25, d: 0.15, cutoff: 3500 });
  voice(o, r, 0, 0.25, { f0: 1760, gain: 0.12, d: 0.08 });
});
sfx('sfx/countdown-go.wav', 0.7, (o, r) => {
  [88, 84, 79].forEach((n) => voice(o, r, 0, 0.7, { f0: midi(n), wave: 'square', gain: 0.16, d: 0.45, cutoff: 5000, cutoff1: 1500 }));
  noise(o, r, 0, 0.3, { gain: 0.2, d: 0.15, hp: 3000 });
});
sfx('sfx/match-start.wav', 1.0, (o, r) => {
  voice(o, r, 0, 1.0, { f0: 110, f1: 880, wave: 'saw', gain: 0.35, d: 0.9, cutoff: 300, cutoff1: 6000, detune: 0.01, a: 0.3 });
  noise(o, r, 0, 1.0, { gain: 0.25, d: 0.9, lp: 400, lp1: 9000, a: 0.6 });
});
sfx('sfx/victory.wav', 2.8, (o, r) => {
  const prog = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79, 84]];
  prog.forEach((ch, i) => ch.forEach((n) =>
    voice(o, r, i * 0.32, i === 3 ? 2.0 : 0.5, { f0: midi(n), wave: 'saw', gain: 0.12, d: i === 3 ? 1.6 : 0.4, cutoff: 4500, detune: 0.008 })));
  [72, 76, 79, 84, 88, 91].forEach((n, i) => voice(o, r, 0.96 + i * 0.06, 0.6, { f0: midi(n), wave: 'tri', gain: 0.14, d: 0.4 }));
  voice(o, r, 0.96, 1.5, { f0: 55, gain: 0.5, d: 0.6 });
  echo(o, r, 0.21, 0.35, 0.45);
});
sfx('sfx/defeat.wav', 2.4, (o, r) => {
  [[69, 0], [65, 0.35], [62, 0.7], [57, 1.05]].forEach(([n, t]) =>
    voice(o, r, t, 1.2, { f0: midi(n), f1: midi(n) * 0.985, wave: 'saw', gain: 0.18, d: 0.9, cutoff: 2500, cutoff1: 400, detune: 0.012 }));
  voice(o, r, 1.05, 1.3, { f0: 55, f1: 45, gain: 0.45, d: 1.0 });
  echo(o, r, 0.25, 0.3, 0.4);
});
sfx('sfx/button-click.wav', 0.06, (o, r) => {
  voice(o, r, 0, 0.06, { f0: 1300, f1: 1900, gain: 0.35, d: 0.03 });
  noise(o, r, 0, 0.01, { gain: 0.2, d: 0.004, hp: 4000 });
});
sfx('sfx/player-joined.wav', 0.8, (o, r) => {
  [[76, 0], [83, 0.12], [88, 0.24]].forEach(([n, t]) => {
    voice(o, r, t, 0.6, { f0: midi(n), gain: 0.3, d: 0.4 });
    voice(o, r, t, 0.6, { f0: midi(n) * 2.01, gain: 0.08, d: 0.2 });
  });
  echo(o, r, 0.12, 0.3, 0.3);
});
sfx('sfx/tick.wav', 0.05, (o, r) => {
  voice(o, r, 0, 0.05, { f0: 2600, gain: 0.3, d: 0.015 });
  noise(o, r, 0, 0.02, { gain: 0.25, d: 0.005, hp: 5000 });
});
sfx('sfx/reward.wav', 0.9, (o, r) => {
  [84, 88, 91, 96].forEach((n, i) => voice(o, r, i * 0.07, 0.6, { f0: midi(n), wave: 'tri', gain: 0.2, d: 0.35 }));
  noise(o, r, 0, 0.6, { gain: 0.08, d: 0.4, hp: 6000 });
  echo(o, r, 0.09, 0.35, 0.35);
});

// ------------------------------------------------------------------ MUSIC
function track(path, { bpm, bars, chords, rate = 24000, drive }) {
  const beat = 60 / bpm;
  const len = bars * 4 * beat;
  const o = new Float32Array(Math.round(len * rate));
  const W = { wrap: true };
  for (let bar = 0; bar < bars; bar++) {
    const ch = chords[bar % chords.length];
    const t0 = bar * 4 * beat;
    // pad: detuned saw chord, slow attack
    ch.forEach((n) => voice(o, rate, t0, 4 * beat + 0.6, { f0: midi(n + 12), wave: 'saw', gain: 0.055, a: 0.5, d: 6, cutoff: 1400, detune: 0.007, ...W }));
    // bass
    const steps = drive ? 16 : 8;
    for (let s = 0; s < steps; s++) {
      const st = t0 + s * (4 * beat / steps);
      const n = ch[0] - 12 + (drive && s % 4 === 3 ? 12 : 0);
      voice(o, rate, st, 4 * beat / steps, { f0: midi(n), wave: 'saw', gain: 0.16, d: 0.18, cutoff: drive ? 900 : 600, cutoff1: 250, ...W });
    }
    // arp
    const arp = [...ch, ch[1] + 12, ch[2] + 12, ch[1] + 12];
    for (let s = 0; s < 16; s++) {
      const st = t0 + s * (beat / 4);
      voice(o, rate, st, beat / 2, { f0: midi(arp[s % arp.length] + 12), wave: 'square', gain: drive ? 0.05 : 0.04, d: 0.12, cutoff: 3200, ...W });
    }
    // drums
    for (let b = 0; b < 4; b++) {
      const bt = t0 + b * beat;
      if (drive || b % 2 === 0) voice(o, rate, bt, 0.35, { f0: 150, f1: 42, gain: drive ? 0.55 : 0.35, d: 0.22, ...W });
      if (drive && b % 2 === 1) noise(o, rate, bt, 0.25, { gain: 0.22, d: 0.12, hp: 900, lp: 7000, ...W });
      for (let hh = 0; hh < 2; hh++) noise(o, rate, bt + hh * beat / 2 + beat / 4, 0.06, { gain: drive ? 0.07 : 0.045, d: 0.025, hp: 7000, ...W });
    }
  }
  // gentle sidechain pump on everything
  for (let i = 0; i < o.length; i++) {
    const ph = ((i / rate) % beat) / beat;
    o[i] *= 0.72 + 0.28 * Math.min(1, ph * 3.5);
  }
  echo(o, rate, beat * 0.75, 0.28, 0.25, true);
  writeWav(path, o, rate);
}

track('music/menu-theme.wav', { bpm: 96, bars: 8, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], drive: false });
track('music/gameplay-theme.wav', { bpm: 124, bars: 8, chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], drive: true });
