import { Scene, UniversalCamera, Vector3 } from "@babylonjs/core";
import RAPIER from "@dimforge/rapier3d-compat";
import { InputManager } from "../input/InputManager";
import { InputSnapshot } from "goon-shared";
import {
  GRAVITY, PLAYER_HEIGHT, PLAYER_RADIUS, WALK_SPEED, RUN_SPEED, JUMP_FORCE,
  CROUCH_HEIGHT, EYE_HEIGHT_RATIO, SPAWN_POINTS, getTerrainHeight, WORLD_SIZE,
} from "goon-shared";

export class LocalPlayer {
  camera: UniversalCamera;
  health = 100;
  dead = false;
  activeWeaponSlot = 0;
  weaponsOwnedLo = 0;
  weaponsOwnedHi = 0;
  powerupSprintSecs = 0;
  powerupFireRateSecs = 0;
  powerupJumpSecs = 0;
  /** Battle royale drop-in: while riding the ship or gliding, the server drives our position. */
  airborne = false;
  attachments = 0;
  private airTarget = { x: 0, y: 0, z: 0 };

  private world!: RAPIER.World;
  private body!: RAPIER.RigidBody;
  private collider!: RAPIER.Collider;
  private controller!: RAPIER.KinematicCharacterController;
  private grounded = false;
  private verticalVelocity = 0;
  private crouchFactor = 0;
  private smoothCamY = PLAYER_HEIGHT * EYE_HEIGHT_RATIO; // lerped camera Y

  // Viewbob
  private bobPhase = 0;
  private bobVelocity = 0;

  constructor(private scene: Scene, private input: InputManager) {
    const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
    this.camera = new UniversalCamera(
      "fpsCam",
      new Vector3(spawn.x, PLAYER_HEIGHT * EYE_HEIGHT_RATIO, spawn.z),
      scene,
    );
    this.camera.minZ = 0.05;
    this.camera.maxZ = 300;
    this.camera.fov = 1.05;
    this.camera.inputs.clear();
  }

  async init() {
    this.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });

    // Simple flat ground — avoids all heightfield complexity.
    // Camera Y is lifted to sit on terrain; physics stays flat and reliable.
    const groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(500, 0.1, 500).setTranslation(0, -0.1, 0),
      groundBody,
    );

    // Building colliders — match visuals exactly: door on E always, 2nd door on N or S every 3rd building
    const { BUILDINGS, WALL_THICKNESS } = await import("goon-shared");
    const t = WALL_THICKNESS;
    for (const b of BUILDINGS) {
      const { x, z, w, d, h } = b;
      const cy = h / 2;
      const doorH = 2.2, doorW = 1.0;
      const addBox = (bx: number, by: number, bz: number, bw: number, bh: number, bd: number) => {
        const bb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(bx, by, bz));
        this.world.createCollider(RAPIER.ColliderDesc.cuboid(bw/2, bh/2, bd/2), bb);
      };
      // addDoorX: cuts doorway along X axis (for N/S wide walls)
      const addDoorX = (wx: number, wy: number, wz: number, wallW: number, wallH: number, wallD: number) => {
        const dw = doorW, dh = Math.min(doorH, wallH - 0.05);
        const side = (wallW - dw) / 2;
        addBox(wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz, wallW, wallH - dh, wallD); // lintel
        addBox(wx - dw / 2 - side / 2, wy, wz, side, wallH, wallD);
        addBox(wx + dw / 2 + side / 2, wy, wz, side, wallH, wallD);
      };
      // addDoorZ: cuts doorway along Z axis (for E/W narrow walls)
      const addDoorZ = (wx: number, wy: number, wz: number, wallW: number, wallH: number, wallD: number) => {
        const dw = doorW, dh = Math.min(doorH, wallH - 0.05);
        const side = (wallD - dw) / 2;
        addBox(wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz, wallW, wallH - dh, wallD); // lintel
        addBox(wx, wy, wz - dw / 2 - side / 2, wallW, wallH, side);
        addBox(wx, wy, wz + dw / 2 + side / 2, wallW, wallH, side);
      };

      const idx = BUILDINGS.indexOf(b);
      const twoDoors = idx % 3 === 0;
      const secondFace = idx % 2 === 0 ? "N" : "S";

      // N wall
      if (twoDoors && secondFace === "N") addDoorX(x, cy, z + d/2, w, h, t);
      else addBox(x, cy, z + d/2, w, h, t);
      // S wall
      if (twoDoors && secondFace === "S") addDoorX(x, cy, z - d/2, w, h, t);
      else addBox(x, cy, z - d/2, w, h, t);
      // W wall — solid always
      addBox(x - w/2, cy, z, t, h, d);
      // E wall — always has door
      addDoorZ(x + w/2, cy, z, t, h, d);

      // Roof slab
      addBox(x, h + t/2, z, w, t, d);
    }

    const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
    const spawnY = getTerrainHeight(spawn.x, spawn.z) + PLAYER_HEIGHT / 2 + 0.2;

    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawnY, spawn.z),
    );
    const halfH = PLAYER_HEIGHT / 2 - PLAYER_RADIUS;
    this.collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfH, PLAYER_RADIUS),
      this.body,
    );

    this.controller = this.world.createCharacterController(0.01);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.controller.enableAutostep(0.4, 0.2, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setSlideEnabled(true);

    // Prime grounded state
    this.controller.computeColliderMovement(this.collider, { x: 0, y: -0.05, z: 0 });
    this.grounded = this.controller.computedGrounded();
    this.world.step();
  }

  applyInput(snap: InputSnapshot) {
    if (!this.world || this.dead) return;

    // Camera rotation
    this.camera.rotation.y = snap.yaw;
    this.camera.rotation.x = snap.pitch;

    // Drop-in: the server drives our position (see updateAirborne)
    if (this.airborne) return;

    // Crouch lerp
    const crouchTarget = snap.crouch ? 1 : 0;
    this.crouchFactor += (crouchTarget - this.crouchFactor) * Math.min(1, snap.dt * 5);
    const currentH = PLAYER_HEIGHT - this.crouchFactor * (PLAYER_HEIGHT - CROUCH_HEIGHT);
    const eyeH = currentH * EYE_HEIGHT_RATIO;

    // ── Movement direction ─────────────────────────────────────────────────
    // Camera faces +Z at yaw=0 in Babylon UniversalCamera.
    // W (moveZ=+1) → forward = +Z. No negation needed.
    const sinY = Math.sin(snap.yaw);
    const cosY = Math.cos(snap.yaw);
    const crouchSlow = this.crouchFactor * 0.5;
    const sprintMult = this.powerupSprintSecs > 0 ? 2.0 : 1.0; // double sprint powerup
    const speed = snap.sprint && this.crouchFactor < 0.3
      ? RUN_SPEED * sprintMult
      : WALK_SPEED * (1 - crouchSlow);
    const worldDX = snap.moveX * cosY + snap.moveZ * sinY;
    const worldDZ = -snap.moveX * sinY + snap.moveZ * cosY;

    // ── Vertical velocity ──────────────────────────────────────────────────
    this.grounded = this.controller.computedGrounded();

    if (this.grounded) {
      if (snap.jump) {
        this.verticalVelocity = JUMP_FORCE * (this.powerupJumpSecs > 0 ? 5 : 1);
      } else if (this.verticalVelocity < 0) {
        this.verticalVelocity = -0.5; // hold against ground
      }
    } else {
      this.verticalVelocity += GRAVITY * snap.dt;
    }

    // ── Apply movement ─────────────────────────────────────────────────────
    this.controller.computeColliderMovement(this.collider, {
      x: worldDX * speed * snap.dt,
      y: this.verticalVelocity * snap.dt,
      z: worldDZ * speed * snap.dt,
    });
    const c = this.controller.computedMovement();
    const pos = this.body.translation();
    this.body.setNextKinematicTranslation({
      x: pos.x + c.x,
      y: pos.y + c.y,
      z: pos.z + c.z,
    });
    this.world.step();
    this.grounded = this.controller.computedGrounded();

    // ── Snap camera to terrain surface ────────────────────────────────────
    // Physics uses flat ground; terrain height lifts the camera visually.
    const newPos = this.body.translation();
    const terrainY = getTerrainHeight(newPos.x, newPos.z);
    const physicsEyeY = newPos.y + eyeH - currentH / 2;
    const targetEyeY  = Math.max(physicsEyeY, terrainY + eyeH);

    // Smooth camera Y toward target — eliminates snap on terrain changes
    const lerpSpeed = 20; // units/s; fast enough to feel responsive
    this.smoothCamY += (targetEyeY - this.smoothCamY) * Math.min(1, snap.dt * lerpSpeed);

    // Viewbob
    const moving = (Math.abs(snap.moveX) + Math.abs(snap.moveZ)) > 0;
    if (moving && this.grounded) {
      this.bobPhase += snap.dt * (snap.sprint ? 14 : 9);
      this.bobVelocity = Math.sin(this.bobPhase) * (snap.sprint ? 0.055 : 0.035);
    } else {
      this.bobPhase = 0;
      this.bobVelocity *= 0.85;
    }

    this.camera.position.set(newPos.x, this.smoothCamY + this.bobVelocity, newPos.z);

    // Fall-off-edge: if below ground or outside map bounds, teleport to random spawn
    const EDGE = WORLD_SIZE / 2 - 2;
    if (newPos.y < -3 || Math.abs(newPos.x) > EDGE || Math.abs(newPos.z) > EDGE) {
      const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
      this.teleport(spawn.x, 2, spawn.z);
    }
  }

  /** Call every frame: glide the camera toward the server's ship/glide position. */
  updateAirborne(dt: number) {
    if (!this.airborne) return;
    const cam = this.camera.position;
    const k = Math.min(1, dt * 8);
    cam.x += (this.airTarget.x - cam.x) * k;
    cam.y += (this.airTarget.y + PLAYER_HEIGHT * EYE_HEIGHT_RATIO - cam.y) * k;
    cam.z += (this.airTarget.z - cam.z) * k;
    this.smoothCamY = cam.y;
  }

  /** Server position update while on the drop ship or gliding. */
  setAirborneTarget(x: number, y: number, z: number) {
    if (!this.airborne) {
      // First update: snap straight there so we don't fly across the map
      this.camera.position.set(x, y + PLAYER_HEIGHT * EYE_HEIGHT_RATIO, z);
    }
    this.airborne = true;
    this.airTarget = { x, y, z };
  }

  /** Touchdown: hand control back to local physics at the landing spot. */
  land(x: number, z: number) {
    this.airborne = false;
    this.teleport(x, PLAYER_HEIGHT / 2 + 0.1, z);
    this.smoothCamY = getTerrainHeight(x, z) + PLAYER_HEIGHT * EYE_HEIGHT_RATIO;
  }

  getPosition() {
    if (this.airborne) {
      return { x: this.airTarget.x, y: this.airTarget.y, z: this.airTarget.z };
    }
    const p = this.body.translation();
    return { x: p.x, y: p.y, z: p.z };
  }

  teleport(x: number, y: number, z: number) {
    const safeY = Math.max(y, getTerrainHeight(x, z) + PLAYER_HEIGHT / 2 + 0.1);
    this.body.setTranslation({ x, y: safeY, z }, true);
    this.verticalVelocity = 0;
  }
}
