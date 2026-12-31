// AI rivals with personalities, plus the Shadow: an AI tuned from how YOU
// play (where you hold your mallet, how far you push up, how hard you hit,
// how often you bank). The Shadow profile updates after every match.
import { TABLE_H, CENTER_Y } from '../../shared/constants';
import { Store } from '../core/storage';
import { DIFFICULTIES, type AiLevel } from './ai';
import type { IconName } from '../ui/dom';

export interface Rival {
  id: string;
  name: string;
  title: string;
  desc: string;
  avatar: string;
  icon: IconName;
  color: string;
  tweak(base: AiLevel): AiLevel;
}

export const RIVALS: Rival[] = [
  {
    id: 'turtle', name: 'BASTION', title: 'The Turtle', avatar: 'a7', icon: 'shield', color: '#39FF88',
    desc: 'Parks in front of goal and blocks everything. Patience and banks beat it.',
    tweak: (b) => ({ ...b, name: 'Turtle', aggression: b.aggression * 0.2, bank: 0.02, error: b.error * 0.6, defY: 112, homeY: 135, miss: b.miss * 0.5 }),
  },
  {
    id: 'striker', name: 'BLITZ', title: 'The Striker', avatar: 'a9', icon: 'flame', color: '#FF6B2B',
    desc: 'All attack. Hits hard and early, but leaves its goal open.',
    tweak: (b) => ({ ...b, name: 'Striker', aggression: 1, speed: b.speed * 1.15, homeY: 340, defY: 185, miss: Math.min(0.5, b.miss * 1.4), error: b.error * 1.3 }),
  },
  {
    id: 'trickster', name: 'RICOCHET', title: 'The Trickster', avatar: 'a4', icon: 'mask', color: '#A020F0',
    desc: 'Loves bank shots off the rails. Watch the angles.',
    tweak: (b) => ({ ...b, name: 'Trickster', bank: 0.85, aggression: b.aggression * 0.85, homeX: 120 }),
  },
];

// ---------------------------------------------------------------- shadow
export interface ShadowProfile {
  matches: number;
  /** Running averages (exponential, newest match weighted 30%). */
  depth: number; // mean distance of your mallet from your goal line (TU)
  forward: number; // share of time you spend in the front half of your zone
  lateral: number; // mean |x - centre|
  handSpeed: number; // mallet speed at the moment of your hits (TU/s)
  shotSpeed: number; // puck speed after your hits
  bankRate: number; // share of your goals that were bank shots
  goalShare: number; // your goals / all goals
}

export const shadow = new Store<ShadowProfile>('shadow', {
  matches: 0, depth: 220, forward: 0.3, lateral: 160, handSpeed: 1800, shotSpeed: 1600, bankRate: 0.1, goalShare: 0.5,
});

export interface MatchStyleSample {
  depth: number; forward: number; lateral: number;
  handSpeed: number; shotSpeed: number;
  goals: number; bankGoals: number; goalsAgainst: number;
}

export function learnShadow(m: MatchStyleSample) {
  const s = shadow.value;
  const a = s.matches === 0 ? 1 : 0.3;
  const mix = (old: number, v: number) => old + (v - old) * a;
  const total = m.goals + m.goalsAgainst;
  shadow.set({
    matches: s.matches + 1,
    depth: mix(s.depth, m.depth),
    forward: mix(s.forward, m.forward),
    lateral: mix(s.lateral, m.lateral),
    handSpeed: m.handSpeed > 0 ? mix(s.handSpeed, m.handSpeed) : s.handSpeed,
    shotSpeed: m.shotSpeed > 0 ? mix(s.shotSpeed, m.shotSpeed) : s.shotSpeed,
    bankRate: m.goals ? mix(s.bankRate, m.bankGoals / m.goals) : s.bankRate,
    goalShare: total ? mix(s.goalShare, m.goals / total) : s.goalShare,
  });
}

/** 0..1 skill estimate used for reaction time, accuracy and mistakes. */
export function shadowSkill(s = shadow.value) {
  const fromGoals = Math.max(0, Math.min(1, (s.goalShare - 0.15) / 0.7));
  const fromPace = Math.max(0, Math.min(1, (s.shotSpeed - 900) / 2000));
  return Math.max(0.08, Math.min(0.97, fromGoals * 0.7 + fromPace * 0.3));
}

/** Build the Shadow AI from the stored profile (mirrored to the top half). */
export function shadowLevel(s = shadow.value): AiLevel {
  const k = shadowSkill(s);
  const lerp = (a: number, b: number) => a + (b - a) * k;
  return {
    name: 'Shadow',
    reaction: lerp(0.3, 0.045),
    speed: Math.max(900, Math.min(4800, s.handSpeed * 0.9 + lerp(300, 900))),
    error: lerp(140, 10),
    aggression: Math.max(0.1, Math.min(1, s.forward * 1.6)),
    miss: lerp(0.35, 0.02),
    bank: Math.max(0.02, Math.min(0.9, s.bankRate * 1.2)),
    // Your average depth from your own goal, mirrored to the top half.
    defY: Math.max(110, Math.min(260, s.depth * 0.7)),
    homeY: Math.max(130, Math.min(CENTER_Y - 120, s.depth)),
  };
}

export function shadowTraits(s = shadow.value) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return [
    { label: 'Style', value: s.forward > 0.45 ? 'Attacker' : s.forward < 0.2 ? 'Goalkeeper' : 'Balanced' },
    { label: 'Pushes up', value: pct(s.forward) },
    { label: 'Hand speed', value: `${Math.round(s.handSpeed * 0.024)} km/h` },
    { label: 'Shot speed', value: `${Math.round(s.shotSpeed * 0.024)} km/h` },
    { label: 'Bank shots', value: pct(s.bankRate) },
    { label: 'Skill', value: pct(shadowSkill(s)) },
  ];
}

export const rival = (id: string) => RIVALS.find((r) => r.id === id);

export function rivalLevel(id: string, difficulty: number): AiLevel {
  if (id === 'shadow') return shadowLevel();
  const r = rival(id);
  const base = DIFFICULTIES[Math.max(0, Math.min(5, difficulty))];
  return r ? r.tweak(base) : base;
}

export const TABLE_DEPTH = TABLE_H;
