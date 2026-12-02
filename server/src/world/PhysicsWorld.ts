import RAPIER from "@dimforge/rapier3d-compat";
import {
  GRAVITY, PLAYER_HEIGHT, PLAYER_RADIUS, WALK_SPEED, RUN_SPEED, JUMP_FORCE,
  CROUCH_HEIGHT, LAG_COMP_TICKS,
} from "goon-shared";

interface PhysicsBody {
  rigidBody: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  verticalVelocity: number;
  grounded: boolean;
  // Ring buffer for lag compensation
  posHistory: Array<{ x: number; y: number; z: number; tick: number }>;
}

export class PhysicsWorld {
  world!: RAPIER.World;
  private bodies = new Map<string, PhysicsBody>();
  private initialized = false;

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const pw = new PhysicsWorld();
    pw.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    pw.initialized = true;
    return pw;
  }

  addPlayerBody(sessionId: string, spawnX: number, spawnZ: number) {
    const spawnY = PLAYER_HEIGHT / 2 + 0.1;
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spawnX, spawnY, spawnZ);
    const rigidBody = this.world.createRigidBody(bodyDesc);

    const halfH = PLAYER_HEIGHT / 2 - PLAYER_RADIUS;
    const colDesc = RAPIER.ColliderDesc.capsule(halfH, PLAYER_RADIUS);
    const collider = this.world.createCollider(colDesc, rigidBody);

    const controller = this.world.createCharacterController(0.02);
    controller.setApplyImpulsesToDynamicBodies(false);
    controller.enableAutostep(0.5, 0.2, true);
    controller.enableSnapToGround(0.3);
    controller.setSlideEnabled(true);

    this.bodies.set(sessionId, {
      rigidBody,
      collider,
      controller,
      verticalVelocity: 0,
      grounded: false,
      posHistory: [],
    });
  }

  removePlayerBody(sessionId: string) {
    const body = this.bodies.get(sessionId);
    if (!body) return;
    this.world.removeCharacterController(body.controller);
    this.world.removeCollider(body.collider, false);
    this.world.removeRigidBody(body.rigidBody);
    this.bodies.delete(sessionId);
  }

  movePlayer(
    sessionId: string,
    moveX: number, moveZ: number,
    yaw: number, jump: boolean, crouch: boolean, sprint: boolean,
    dt: number, tick: number,
  ): { x: number; y: number; z: number } | null {
    const b = this.bodies.get(sessionId);
    if (!b) return null;

    b.grounded = b.controller.computedGrounded();
    if (b.grounded) {
      b.verticalVelocity = jump ? JUMP_FORCE : -0.1;
    } else {
      b.verticalVelocity += GRAVITY * dt;
    }

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const speed = sprint ? RUN_SPEED : WALK_SPEED;
    const worldDX = moveX * cosY + moveZ * sinY;
    const worldDZ = -moveX * sinY + moveZ * cosY;

    const desiredMove = {
      x: worldDX * speed * dt,
      y: b.verticalVelocity * dt,
      z: worldDZ * speed * dt,
    };

    b.controller.computeColliderMovement(b.collider, desiredMove);
    const computed = b.controller.computedMovement();
    const pos = b.rigidBody.translation();
    b.rigidBody.setNextKinematicTranslation({
      x: pos.x + computed.x,
      y: pos.y + computed.y,
      z: pos.z + computed.z,
    });

    const newPos = b.rigidBody.translation();
    const result = { x: newPos.x, y: newPos.y, z: newPos.z };

    // Store in lag comp history
    b.posHistory.push({ ...result, tick });
    if (b.posHistory.length > LAG_COMP_TICKS) b.posHistory.shift();

    return result;
  }

  // Returns historical position for lag compensation (RTT/2 ticks back)
  getHistoricalPos(sessionId: string, rewindTicks: number): { x: number; y: number; z: number } | null {
    const b = this.bodies.get(sessionId);
    if (!b || b.posHistory.length === 0) return null;
    const idx = Math.max(0, b.posHistory.length - 1 - rewindTicks);
    return b.posHistory[idx];
  }

  getCurrentPos(sessionId: string): { x: number; y: number; z: number } | null {
    const b = this.bodies.get(sessionId);
    if (!b) return null;
    return b.rigidBody.translation();
  }

  teleportPlayer(sessionId: string, x: number, y: number, z: number) {
    const b = this.bodies.get(sessionId);
    if (!b) return;
    b.rigidBody.setTranslation({ x, y, z }, true);
    b.verticalVelocity = 0;
  }

  addStaticBox(x: number, y: number, z: number, w: number, h: number, d: number) {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z);
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2);
    this.world.createCollider(colDesc, body);
  }

  /**
   * Add a heightfield collider. heights is a row-major flat array [nrows * ncols].
   * scale: { x, y, z } world-space extents of the field.
   */
  addHeightfield(heights: Float32Array, nrows: number, ncols: number, scaleX: number, scaleY: number, scaleZ: number) {
    const scale = new RAPIER.Vector3(scaleX, scaleY, scaleZ);
    const colDesc = RAPIER.ColliderDesc.heightfield(nrows - 1, ncols - 1, heights, scale);
    this.world.createCollider(colDesc);
  }

  /**
   * True if static world geometry (walls, roofs, ground, cliffs) lies on the
   * segment from `origin` along unit-ish `dir` for `maxDist` metres. Player
   * capsules are kinematic bodies and are ignored.
   */
  isRayBlocked(origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number): boolean {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const ray = new RAPIER.Ray(origin, { x: dir.x / len, y: dir.y / len, z: dir.z / len });
    const hit = this.world.castRay(
      ray, Math.max(0, maxDist - 0.3), true,
      undefined, undefined, undefined, undefined,
      (c) => !c.parent()?.isKinematic(),
    );
    return hit !== null;
  }

  step() {
    this.world.step();
  }
}
