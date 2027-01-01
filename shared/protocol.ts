// WebSocket message contract between the client and the authoritative server.
// The server owns the simulation; clients only send mallet targets.

import type { Side } from './types';

export const PROTOCOL_VERSION = 1;
export const SERVER_TICK_HZ = 120; // physics
export const SNAPSHOT_HZ = 30; // network
export const RECONNECT_GRACE_MS = 20000;

export interface PlayerInfo {
  id: string;
  name: string;
  avatar: string;
  rating: number;
  connected: boolean;
}

export type MatchState = 'waiting' | 'countdown' | 'playing' | 'goal' | 'paused' | 'over';

export type ClientMsg =
  | { t: 'hello'; v: number; playerId: string; name: string; avatar: string; resume?: string }
  | { t: 'quick' }
  | { t: 'cancelQuick' }
  | { t: 'create'; winScore: number; variant?: 'split'; powerups?: boolean }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | { t: 'input'; x: number; y: number }
  | { t: 'rematch' }
  | { t: 'ping'; ts: number };

/**
 * Compact event: [type, side, intensity, x, y]; type 0 wall 1 mallet 2 goal,
 * 3 power-up picked (intensity = index in POWER_KINDS).
 */
export type NetEvent = [number, number, number, number, number];

export type ServerMsg =
  | { t: 'welcome'; resume: string }
  | { t: 'queued'; size: number }
  | { t: 'room'; code: string; you: Side; players: (PlayerInfo | null)[]; winScore: number; state: MatchState; variant?: 'split' | 'nearby'; powerups?: boolean }
  | { t: 'joined'; side: Side; player: PlayerInfo }
  | { t: 'countdown'; n: number }
  | {
      t: 'snap'; tick: number; st: MatchState;
      p: [number, number, number, number]; // puck x y vx vy
      m: [number, number, number, number]; // mallet0 x y, mallet1 x y
      s: [number, number]; ev?: NetEvent[];
      /** Power-ups (see shared/powerups.ts powerSnap) and extra pucks [x, y, …]. */
      pw?: number[]; xp?: number[];
    }
  | { t: 'goal'; side: Side; score: [number, number] }
  | { t: 'paused'; who: Side; until: number }
  | { t: 'resumed' }
  | { t: 'over'; winner: Side | -1; score: [number, number]; duration: number; ratings: [number, number]; reason: 'score' | 'forfeit' }
  | { t: 'rematch'; side: Side }
  | { t: 'left'; side: Side }
  | { t: 'error'; code: 'room-not-found' | 'room-full' | 'bad-request' | 'version'; msg: string }
  | { t: 'pong'; ts: number };

export interface LeaderboardRow {
  id: string;
  name: string;
  avatar: string;
  rating: number;
  wins: number;
  losses: number;
  winRate: number;
}
