// Server tick rate (Hz)
export const TICK_RATE = 20;
export const SERVER_TICK_MS = 1000 / TICK_RATE;

// Player physics
export const GRAVITY = -20;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_RADIUS = 0.4;
export const WALK_SPEED = 5;   // m/s — was 10, halved
export const RUN_SPEED  = 12;  // m/s — was 24, halved
export const JUMP_FORCE = 10; // v²=2gh → 10²/(2×20)=2.5m, enough to reach 2.5m rooftops
export const CROUCH_HEIGHT = 1.0;
export const EYE_HEIGHT_RATIO = 0.88; // eye is 88% of player height

// Reconciliation
export const RECONCILE_THRESHOLD = 0.15; // units; snap if predicted pos diverges beyond this
export const LAG_COMP_TICKS = 32;        // ring buffer size for lag compensation
export const INTERP_DELAY_MS = 100;      // remote player render delay (2 server ticks)

// Pickup detection
export const PICKUP_RADIUS = 1.5;

// ── Arena dimensions (shared by client ArenaMap and server ArenaMap) ──────────
export const WALL_THICKNESS = 0.3;
export const CEILING_Y = 2.5;  // 8ft per floor in metres
export const FLOOR_Y = 0.0;
export const CORRIDOR_WIDTH = 3.5;
export const CORRIDOR_HEIGHT = CEILING_Y;

// Main hall
export const HALL = { x: 0, z: 0, w: 14, d: 12, h: CEILING_Y } as const;

// Spawn room A (west)
export const SPAWN_A = { x: -20, z: 0, w: 10, d: 10, h: CEILING_Y } as const;

// Spawn room B (east)
export const SPAWN_B = { x: 20, z: 0, w: 10, d: 10, h: CEILING_Y } as const;

// Corridor A (between spawn A and hall)
export const CORRIDOR_A = { x: -10.5, z: 0, w: 7, d: CORRIDOR_WIDTH, h: CEILING_Y } as const;

// Corridor B (between hall and spawn B)
export const CORRIDOR_B = { x: 10.5, z: 0, w: 7, d: CORRIDOR_WIDTH, h: CEILING_Y } as const;

// Side room (south of hall)
export const SIDE_ROOM = { x: 0, z: -13, w: 10, d: 10, h: CEILING_Y } as const;

// Vent tunnel (connecting side room further south)
export const VENT = { x: 0, z: -20, w: CORRIDOR_WIDTH, d: 4, h: 2.0 } as const;

// Spawn points (scattered around the open world for BR)
// Spawn points — placed at street intersections and block midpoints, clear of buildings
export const SPAWN_POINTS: Array<{ x: number; z: number }> = [
  // Street intersections (safe open asphalt)
  { x:   0, z:   0 }, { x:  40, z:   0 }, { x: -40, z:   0 },
  { x:   0, z:  40 }, { x:   0, z: -40 }, { x:  40, z:  40 },
  { x: -40, z:  40 }, { x:  40, z: -40 }, { x: -40, z: -40 },
  { x:  80, z:   0 }, { x: -80, z:   0 }, { x:   0, z:  80 },
  { x:   0, z: -80 }, { x:  80, z:  40 }, { x: -80, z:  40 },
  { x:  80, z: -40 }, { x: -80, z: -40 }, { x:  40, z:  80 },
  { x: -40, z:  80 }, { x:  40, z: -80 }, { x: -40, z: -80 },
  { x:  80, z:  80 }, { x: -80, z:  80 }, { x:  80, z: -80 },
  { x: -80, z: -80 }, { x:  20, z:   0 }, { x: -20, z:   0 },
  { x:   0, z:  20 }, { x:   0, z: -20 },
];

// Pickup spawn positions
export const PICKUP_SPAWN_POSITIONS: Array<{ x: number; z: number }> = [
  { x: 0,    z:  0 },   // centre of hall
  { x: 4,    z:  3 },
  { x: -4,   z: -3 },
  { x: -10,  z:  0 },   // corridor A
  { x:  10,  z:  0 },   // corridor B
  { x:  0,   z: -13 },  // side room centre
  { x: -20,  z:  0 },   // spawn A centre
  { x:  20,  z:  0 },   // spawn B centre
  { x:  3,   z: -10 },
  { x: -3,   z:  4 },
];

// ── Battle Royale ──────────────────────────────────────────────────────────────

// Zone phases: [waitMs, radiusStart, radiusEnd, shrinkSpeedMPS, damagePerSec]
export interface ZonePhase {
  waitMs: number;      // how long to wait at this radius before shrinking
  radius: number;      // radius when this phase starts (m)
  targetRadius: number;// radius this phase shrinks to
  shrinkSpeed: number; // m/s
  damagePerSec: number;// HP/s dealt outside zone
}

export const ZONE_PHASES: ZonePhase[] = [
  // Phase 0: full map, 60s warmup
  { waitMs: 60_000, radius: 200, targetRadius: 200, shrinkSpeed: 0, damagePerSec: 0 },
  // Phase 1: first shrink — 90s wait then shrinks over ~2 min
  { waitMs: 90_000, radius: 200, targetRadius: 120, shrinkSpeed: 0.6, damagePerSec: 1 },
  // Phase 2: second shrink
  { waitMs: 60_000, radius: 120, targetRadius: 60, shrinkSpeed: 0.5, damagePerSec: 3 },
  // Phase 3: third shrink
  { waitMs: 45_000, radius: 60, targetRadius: 25, shrinkSpeed: 0.4, damagePerSec: 6 },
  // Phase 4: tight squeeze
  { waitMs: 30_000, radius: 25, targetRadius: 10, shrinkSpeed: 0.3, damagePerSec: 10 },
  // Phase 5: final circle
  { waitMs: 20_000, radius: 10, targetRadius: 3, shrinkSpeed: 0.2, damagePerSec: 20 },
  // Phase 6: death zone
  { waitMs: 0, radius: 3, targetRadius: 0.1, shrinkSpeed: 0.1, damagePerSec: 50 },
];

export const ZONE_INITIAL_RADIUS = 200; // matches the open world map radius
export const WORLD_SIZE = 400;          // total world diameter (metres)
export const OPEN_FIELD_Y = 0;          // ground plane Y

// BR game flow
export const WARMUP_DURATION_MS = 30_000;  // lobby warmup before match starts
export const MIN_PLAYERS_TO_START = 2;

// Loot spawn density: weapon pickups scattered across the open world
export const LOOT_SPAWN_COUNT = 80;  // weapon pickups on the map at match start
