import { PhysicsWorld } from "../world/PhysicsWorld";
import { PlayerSchema, getTerrainHeight, PLAYER_HEIGHT } from "goon-shared";
import { InputSnapshot } from "goon-shared";

export class MovementSystem {
  constructor(private physics: PhysicsWorld) {}

  update(
    players: Map<string, { schema: PlayerSchema; lastInput: InputSnapshot | null }>,
    tick: number,
  ) {
    for (const [sessionId, { schema, lastInput }] of players) {
      if (!schema.alive || !lastInput) continue;
      if (schema.dropState !== 0) continue; // DropSystem moves players in the ship / gliding

      const result = this.physics.movePlayer(
        sessionId,
        lastInput.moveX,
        lastInput.moveZ,
        lastInput.yaw,
        lastInput.jump,
        lastInput.crouch,
        lastInput.sprint,
        lastInput.dt,
        tick,
      );
      if (!result) continue;

      schema.x = result.x;
      schema.z = result.z;
      schema.rotY = lastInput.yaw;
      schema.pitchX = lastInput.pitch;

      // Clamp Y to terrain surface so players/bots follow terrain height
      const minY = getTerrainHeight(result.x, result.z) + PLAYER_HEIGHT / 2;
      schema.y = Math.max(result.y, minY);
    }
  }
}
