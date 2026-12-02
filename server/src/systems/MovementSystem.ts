import { PhysicsWorld } from "../world/PhysicsWorld";
import { PlayerSchema, TICK_RATE } from "goon-shared";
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
        // The server integrates once per tick. Clients send their latest
        // input at ~20 Hz with a per-frame dt (~16ms), so using lastInput.dt
        // here moved server-side players at roughly a third of their speed.
        1 / TICK_RATE,
        tick,
      );
      if (!result) continue;

      // Terrain is a real heightfield collider now, so physics Y is correct.
      schema.x = result.x;
      schema.y = result.y;
      schema.z = result.z;
      schema.rotY = lastInput.yaw;
      schema.pitchX = lastInput.pitch;
    }
  }
}
