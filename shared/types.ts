/** 0 = bottom player (blue, P1). 1 = top player (pink, P2). */
export type Side = 0 | 1;

export interface Puck {
  x: number; y: number;
  vx: number; vy: number;
  spin: number;
  /** Portal cooldown (s) and gates currently overlapped (bitmask). */
  portalCd?: number;
  gates?: number;
}

export interface Mallet {
  x: number; y: number;
  vx: number; vy: number;
  /** Where the controller (finger, AI, network) wants the mallet to be. */
  tx: number; ty: number;
  /** Radius override (Big Mallet power-up). Absent = MALLET_R. */
  r?: number;
}

/** A circle the puck bounces off. Moving blockers sweep along x. */
export interface Obstacle {
  x: number; y: number; r: number;
  /** Optional sweep: x = cx + amp * sin(time * freq + phase). */
  cx?: number; amp?: number; freq?: number; phase?: number;
  /** 'gate' obstacles are not solid: they only report when the puck passes through. */
  kind?: 'block' | 'gate';
}

export interface Portal { x: number; y: number; r: number }
export interface Well { x: number; y: number; strength: number; r: number }

/** Arena mutators and puzzle props. Everything optional; absent = classic table. */
export interface Mods {
  /** Multiplier on table friction (0 = ice). */
  friction?: number;
  obstacles?: Obstacle[];
  /** Puck entering one portal leaves the other with the same velocity. */
  portals?: [Portal, Portal];
  wells?: Well[];
  /** Goal mouth width per goal: [bottom goal (side 0 defends), top goal (side 1 defends)]. */
  goalW?: [number, number];
  /** Puzzle mode: the top mallet is not on the table. */
  solo?: boolean;
}

export interface TeamMallet { m: Mallet; side: Side }

export interface World {
  puck: Puck;
  mallets: [Mallet, Mallet];
  /** Extra pucks (multi-puck chaos). */
  extraPucks?: Puck[];
  /** Extra mallets (2v2 party play). */
  more?: TeamMallet[];
  mods?: Mods;
  /** Simulated seconds (drives moving obstacles). */
  time?: number;
  /** When false the puck is frozen (countdown, goal celebration). */
  puckActive: boolean;
  /** Multiplier for puck max speed / hit response (practice mode). */
  speedScale: number;
}

export type PhysEventType = 'wall' | 'mallet' | 'goal' | 'portal' | 'gate';

export interface PhysEvent {
  type: PhysEventType;
  /** mallet: whose mallet hit. goal: who SCORED. */
  side?: Side;
  /** 0..1 normalised impact strength. */
  intensity: number;
  x: number; y: number;
  /** Which puck (0 = main, 1.. = extra). */
  puck?: number;
  /** Mallet index: 0,1 main; 2.. = world.more[i-2]. */
  who?: number;
  /** gate: index of the gate obstacle. */
  gate?: number;
}
