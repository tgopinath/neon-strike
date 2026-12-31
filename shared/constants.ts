// Table geometry and physics tuning, shared by the client simulation and the
// authoritative multiplayer server. All units are "table units" (TU): the
// table is TABLE_W x TABLE_H regardless of screen size; the renderer scales.

export const TABLE_W = 1000;
export const TABLE_H = 1600;
export const CENTER_Y = TABLE_H / 2;

export const PUCK_R = 30;
export const MALLET_R = 72;
export const GOAL_W = 330;
export const GOAL_X0 = (TABLE_W - GOAL_W) / 2;
export const GOAL_X1 = (TABLE_W + GOAL_W) / 2;

/** Fixed physics timestep (120 Hz). Max puck travel per step < PUCK_R. */
export const PHYS_DT = 1 / 120;
export const MAX_PUCK_SPEED = 3400; // TU/s
export const MALLET_MAX_SPEED = 7200; // TU/s, caps teleporting fingers
export const FRICTION = 0.24; // exponential damping per second ("air cushion")
export const WALL_RESTITUTION = 0.9;
export const MALLET_RESTITUTION = 0.9;
export const HIT_BOOST = 1.04; // small speed gain on driven hits
export const SPIN_DECAY = 1.6;
export const SPIN_CURVE = 0.012; // how much spin bends the path
export const MAX_SPIN = 40;

export const DEFAULT_WIN_SCORE = 7;
export const WIN_SCORES = [5, 7, 10, 15] as const;
