/**
 * DropSystem — battle royale drop-in.
 *
 * At match start everyone boards a drop ship that flies a straight line
 * across the map. Press jump to bail out (or get pushed out at the end of
 * the line), glide down steering with WASD, look down to dive faster, and
 * land wherever you like.
 */
import {
  PlayerSchema, RoomState, InputSnapshot, getTerrainHeight, PLAYER_HEIGHT, PLAYER_RADIUS, WORLD_SIZE,
  DROP_ALTITUDE, DROP_SHIP_SPEED, DROP_STATE, BUILDINGS, WALL_THICKNESS,
  FlightPath, Rng, createFlightPath, flightPathLength, pointOnFlightPath, glideVelocity,
  structureTopAt,
} from "goon-shared";

export interface DropEntry {
  schema: PlayerSchema;
  lastInput: InputSnapshot | null;
}

export class DropSystem {
  private path: FlightPath | null = null;
  private length = 1;
  /** Bots bail out at a random point along the path. */
  private botJumpAt = new Map<string, number>();

  constructor(private state: RoomState) {}

  get active(): boolean {
    return this.state.dropActive;
  }

  begin(players: Map<string, DropEntry>, rng: Rng) {
    this.path = createFlightPath(rng);
    this.length = flightPathLength(this.path);
    this.state.dropActive = true;
    this.state.flightStartX = this.path.startX;
    this.state.flightStartZ = this.path.startZ;
    this.state.flightEndX = this.path.endX;
    this.state.flightEndZ = this.path.endZ;
    this.state.flightProgress = 0;
    this.botJumpAt.clear();

    const start = pointOnFlightPath(this.path, 0);
    for (const [id, entry] of players) {
      if (!entry.schema.alive) continue;
      entry.schema.dropState = DROP_STATE.IN_SHIP;
      entry.schema.x = start.x;
      entry.schema.z = start.z;
      entry.schema.y = DROP_ALTITUDE;
      if (id.startsWith("bot_")) this.botJumpAt.set(id, 0.12 + rng() * 0.76);
    }
  }

  /**
   * @param dt seconds
   * @param onLand called when a glider touches down so the caller can move
   *        their physics body to the landing spot
   */
  update(dt: number, players: Map<string, DropEntry>, onLand: (id: string, x: number, y: number, z: number) => void) {
    if (!this.path) return;

    if (this.state.dropActive) {
      this.state.flightProgress = Math.min(1, this.state.flightProgress + (DROP_SHIP_SPEED * dt) / this.length);
    }
    const shipPos = pointOnFlightPath(this.path, this.state.flightProgress);
    const shipDone = this.state.flightProgress >= 1;

    let anyoneAirborne = false;
    for (const [id, entry] of players) {
      const s = entry.schema;
      if (!s.alive || s.dropState === DROP_STATE.NONE) continue;
      anyoneAirborne = true;

      if (s.dropState === DROP_STATE.IN_SHIP) {
        s.x = shipPos.x;
        s.z = shipPos.z;
        s.y = DROP_ALTITUDE;
        if (entry.lastInput) s.rotY = entry.lastInput.yaw;
        const botJump = this.botJumpAt.get(id);
        const wantsOut = botJump !== undefined
          ? this.state.flightProgress >= botJump
          : !!(entry.lastInput?.jump || entry.lastInput?.interact);
        if (wantsOut || shipDone) s.dropState = DROP_STATE.GLIDING;
        continue;
      }

      // Gliding
      const input = this.botJumpAt.has(id) ? null : entry.lastInput;
      const pitch = input ? input.pitch : -0.6; // bots dive at a moderate angle
      const { fall, horizontal } = glideVelocity(pitch);
      if (input) {
        const sinY = Math.sin(input.yaw), cosY = Math.cos(input.yaw);
        const wx = input.moveX * cosY + input.moveZ * sinY;
        const wz = -input.moveX * sinY + input.moveZ * cosY;
        const mag = Math.hypot(wx, wz);
        if (mag > 0.01) {
          s.x += (wx / mag) * horizontal * dt;
          s.z += (wz / mag) * horizontal * dt;
        }
        s.rotY = input.yaw;
        s.pitchX = input.pitch;
      }
      const edge = WORLD_SIZE / 2 - 6;
      s.x = Math.max(-edge, Math.min(edge, s.x));
      s.z = Math.max(-edge, Math.min(edge, s.z));
      s.y -= fall * dt;

      const terrainY = getTerrainHeight(s.x, s.z);
      // Rooftops, towers and container stacks are landing spots too.
      const roofY = structureTopAt(s.x, s.z, s.y - PLAYER_HEIGHT / 2 + 0.5);
      const groundY = Math.max(terrainY, roofY) + PLAYER_HEIGHT / 2;
      if (s.y <= groundY) {
        const spot = roofY > terrainY + 0.3
          ? { x: s.x, y: roofY + PLAYER_HEIGHT / 2 + 0.05, z: s.z }
          : safeLandingSpot(s.x, s.z);
        s.x = spot.x;
        s.z = spot.z;
        s.y = spot.y;
        s.dropState = DROP_STATE.NONE;
        onLand(id, s.x, s.y, s.z);
      }
    }

    // The ship leaves once it reaches the end of the line and everyone is out
    if (shipDone && this.state.dropActive) this.state.dropActive = false;
    if (!anyoneAirborne && !this.state.dropActive) this.path = null;
  }
}

/**
 * Where a glider actually touches down: never inside a wall, and standing on
 * the floor slab (not sunk into it) when landing inside a house. Returns the
 * capsule-centre position.
 */
export function safeLandingSpot(x: number, z: number): { x: number; y: number; z: number } {
  const clearance = PLAYER_RADIUS + WALL_THICKNESS + 0.1;
  for (const b of BUILDINGS) {
    const hw = b.w / 2, hd = b.d / 2;
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > hw + clearance || Math.abs(dz) > hd + clearance) continue;
    const inside = Math.abs(dx) < hw && Math.abs(dz) < hd;
    if (inside) {
      // Keep clear of the walls from the inside
      x = b.x + Math.max(-(hw - clearance), Math.min(hw - clearance, dx));
      z = b.z + Math.max(-(hd - clearance), Math.min(hd - clearance, dz));
      return { x, y: getTerrainHeight(x, z) + WALL_THICKNESS + PLAYER_HEIGHT / 2 + 0.05, z };
    }
    // Just outside a wall: step out to clear it
    if (Math.abs(dx) > hw) x = b.x + Math.sign(dx) * (hw + clearance);
    if (Math.abs(dz) > hd) z = b.z + Math.sign(dz) * (hd + clearance);
  }
  return { x, y: getTerrainHeight(x, z) + PLAYER_HEIGHT / 2 + 0.05, z };
}
