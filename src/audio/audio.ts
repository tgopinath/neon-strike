// Web Audio manager: decoded buffers, master/music/sfx buses, per-sound voice
// limits and rate limiting so rapid collisions never pile up, impact-based
// pitch/volume, and mobile unlock on the first gesture.
import { settings } from '../core/settings';

export type Sfx =
  | 'wall' | 'hit' | 'oppHit' | 'goal' | 'countdown' | 'go' | 'start'
  | 'victory' | 'defeat' | 'click' | 'joined' | 'tick' | 'reward';
export type Track = 'menu' | 'game';

const SFX_FILES: Record<Sfx, string> = {
  wall: 'wall-hit', hit: 'puck-hit', oppHit: 'opponent-hit', goal: 'goal', countdown: 'countdown',
  go: 'countdown-go', start: 'match-start', victory: 'victory', defeat: 'defeat', click: 'button-click',
  joined: 'player-joined', tick: 'tick', reward: 'reward',
};
const TRACKS: Record<Track, string> = { menu: 'menu-theme', game: 'gameplay-theme' };

// Max simultaneous voices and min gap (ms) per sound.
const LIMITS: Partial<Record<Sfx, [number, number]>> = {
  wall: [3, 45], hit: [3, 40], oppHit: [3, 40], tick: [1, 80], click: [2, 30],
};

class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private raw = new Map<string, ArrayBuffer>();
  private active = new Map<Sfx, { n: number; last: number }>();
  private music: { track: Track; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wantTrack: Track | null = null;

  constructor() {
    settings.subscribe(() => this.applyVolumes());
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else this.ctx.resume();
    });
  }

  /** Fetch files early (no AudioContext needed yet). */
  async preload(onProgress?: () => void) {
    const files = [
      ...Object.values(SFX_FILES).map((f) => `sfx/${f}.wav`),
      ...Object.values(TRACKS).map((f) => `music/${f}.wav`),
    ];
    await Promise.all(files.map(async (f) => {
      const res = await fetch(`assets/audio/${f}`);
      if (!res.ok) throw new Error(`Missing audio ${f}`);
      this.raw.set(f, await res.arrayBuffer());
      onProgress?.();
    }));
    return files.length;
  }

  /** Must run inside a user gesture on iOS/Android. Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(comp).connect(this.ctx.destination);
      this.applyVolumes();
      this.decodeAll();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  private async decodeAll() {
    const ctx = this.ctx!;
    await Promise.all([...this.raw].map(async ([f, data]) => {
      try {
        this.buffers.set(f, await ctx.decodeAudioData(data.slice(0)));
      } catch (e) {
        console.warn('decode failed', f, e);
      }
    }));
    if (this.wantTrack) this.playMusic(this.wantTrack, true);
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const s = settings.value;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music ? s.musicVolume * 0.55 : 0, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(s.sfx ? s.sfxVolume : 0, t, 0.02);
  }

  /** intensity 0..1 scales volume and pitch for collisions. */
  play(name: Sfx, intensity = 1, pitchJitter = 0.04) {
    if (!this.ctx || !settings.value.sfx) return;
    const buf = this.buffers.get(`sfx/${SFX_FILES[name]}.wav`);
    if (!buf) return;
    const now = performance.now();
    const lim = LIMITS[name];
    const st = this.active.get(name) ?? { n: 0, last: 0 };
    if (lim && (st.n >= lim[0] || now - st.last < lim[1])) return;
    st.n++; st.last = now;
    this.active.set(name, st);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const i = Math.max(0.05, Math.min(1, intensity));
    const collision = name === 'wall' || name === 'hit' || name === 'oppHit';
    src.playbackRate.value = (collision ? 0.82 + i * 0.4 : 1) * (1 + (Math.random() - 0.5) * pitchJitter);
    const g = this.ctx.createGain();
    g.gain.value = collision ? 0.25 + i * 0.75 : 1;
    src.connect(g).connect(this.sfxBus);
    src.onended = () => { st.n--; };
    src.start();
  }

  playMusic(track: Track, force = false) {
    this.wantTrack = track;
    if (!this.ctx) return;
    if (this.music?.track === track && !force) return;
    const buf = this.buffers.get(`music/${TRACKS[track]}.wav`);
    if (!buf) return; // will start after decode
    this.stopMusic(0.6);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.4);
    src.connect(gain).connect(this.musicBus);
    src.start();
    this.music = { track, src, gain };
  }

  stopMusic(fade = 0.4) {
    if (!this.music || !this.ctx) return;
    const { src, gain } = this.music;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
    src.stop(this.ctx.currentTime + fade + 0.1);
    this.music = null;
  }

  /** Duck the music (e.g. during pause/results). */
  duck(on: boolean) {
    if (!this.music || !this.ctx) return;
    this.music.gain.gain.setTargetAtTime(on ? 0.35 : 1, this.ctx.currentTime, 0.2);
  }
}

export const audio = new AudioManager();
export const audioFileCount = () => Object.keys(SFX_FILES).length + Object.keys(TRACKS).length;

// ---------------------------------------------------------------- beat mode
// A small synth groove scheduled ahead on the Web Audio clock, so gameplay can
// judge hits against exact beat times. 124 BPM: kick on beats, hats on
// off-beats, a minor bassline and a soft arpeggio.
const BASS = [45, 45, 48, 43]; // A2 A2 C3 G2 (MIDI), one per bar
const ARP = [0, 3, 7, 10, 12, 10, 7, 3];
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

class BeatMachine {
  readonly bpm = 124;
  readonly spb = 60 / 124;
  private start0 = 0;
  private next = 0; // next 16th to schedule (index)
  private timer = 0;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  running = false;

  private get ctx() { return audio.ctx; }

  start() {
    const ctx = this.ctx;
    if (!ctx || this.running) return;
    audio.stopMusic(0.3);
    this.bus = ctx.createGain();
    this.bus.gain.value = settings.value.music ? Math.max(0.35, settings.value.musicVolume) : 0.25;
    this.bus.connect(ctx.destination);
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.start0 = ctx.currentTime + 0.15;
    this.next = 0;
    this.running = true;
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    const ctx = this.ctx;
    if (ctx && this.bus) {
      this.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      const b = this.bus;
      setTimeout(() => b.disconnect(), 600);
    }
    this.bus = null;
  }

  /** Audio time the player is hearing right now. */
  private heard() {
    const ctx = this.ctx!;
    const lat = (ctx as AudioContext & { outputLatency?: number }).outputLatency || ctx.baseLatency || 0;
    return ctx.currentTime - lat;
  }

  /** Signed seconds from the nearest beat (negative = early). */
  offset(): number {
    if (!this.running || !this.ctx) return 99;
    const t = (this.heard() - this.start0) / this.spb;
    return (t - Math.round(t)) * this.spb;
  }

  /** 0..1 progress through the current beat (for visuals). */
  phase(): number {
    if (!this.running || !this.ctx) return 1;
    const t = (this.heard() - this.start0) / this.spb;
    return t < 0 ? 1 : t - Math.floor(t);
  }

  /** Whole beats elapsed. */
  count(): number {
    if (!this.running || !this.ctx) return 0;
    return Math.floor((this.heard() - this.start0) / this.spb);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    const step = this.spb / 4;
    while (this.start0 + this.next * step < ctx.currentTime + 0.12) {
      const t = this.start0 + this.next * step;
      const i = this.next % 16; // 16ths in a bar
      const bar = Math.floor(this.next / 16) % BASS.length;
      if (i % 4 === 0) this.kick(t);
      if (i % 4 === 2) this.hat(t, 0.16);
      else if (i % 2 === 1) this.hat(t, 0.05);
      if (i % 2 === 0) this.bass(t, BASS[bar] + (i === 6 || i === 14 ? 12 : 0), step * 1.6);
      if (i % 2 === 1) this.arp(t, BASS[bar] + 24 + ARP[(this.next >> 1) % ARP.length], step);
      this.next++;
    }
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(0.95, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(this.bus!);
    o.start(t); o.stop(t + 0.3);
  }

  private hat(t: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f).connect(g).connect(this.bus!);
    src.start(t); src.stop(t + 0.06);
  }

  private bass(t: number, note: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.value = midi(note);
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.bus!);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private arp(t: number, note: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = midi(note);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.9);
    o.connect(g).connect(this.bus!);
    o.start(t); o.stop(t + dur);
  }
}

export const beat = new BeatMachine();
