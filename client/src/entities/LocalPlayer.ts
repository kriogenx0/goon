import { Scene, UniversalCamera, Vector3 } from "@babylonjs/core";
import RAPIER from "@dimforge/rapier3d-compat";
import { InputManager } from "../input/InputManager";
import { InputSnapshot } from "goon-shared";
import {
  GRAVITY, PLAYER_HEIGHT, PLAYER_RADIUS, WALK_SPEED, RUN_SPEED, JUMP_FORCE,
  CROUCH_HEIGHT, EYE_HEIGHT_RATIO, SPAWN_POINTS, getTerrainHeight, WORLD_SIZE,
  buildTerrainHeightfield, TREE_POSITIONS, TREE_TRUNK_RADIUS, COVER_PROPS, SIDEWALK_RECTS, SIDEWALK_TOP, poiColliderBoxes,
  wishDirection, accelerateHorizontal, MAX_FALL_SPEED, COYOTE_TIME, JUMP_BUFFER,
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
  private vel = { x: 0, z: 0 };
  private crouchFactor = 0;
  private smoothCamY = PLAYER_HEIGHT * EYE_HEIGHT_RATIO; // camera Y, smoothed only on step-ups
  private airTime = 0;          // seconds since last grounded (coyote time)
  private jumpBufferTimer = 0;  // seconds a jump press stays queued
  private landDip = 0;          // camera dip on landing (m), springs back

  // Viewbob
  private bobPhase = 0;
  private bobAmount = 0;

  constructor(private scene: Scene, private input: InputManager) {
    const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
    this.camera = new UniversalCamera(
      "fpsCam",
      new Vector3(spawn.x, PLAYER_HEIGHT * EYE_HEIGHT_RATIO, spawn.z),
      scene,
    );
    this.camera.minZ = 0.05;
    this.camera.maxZ = 1200;
    this.camera.fov = 1.05;
    this.camera.inputs.clear();
  }

  async init() {
    this.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });

    // Terrain heightfield — the exact surface the ground mesh renders, so the
    // player walks on the hills instead of a flat plane hidden beneath them.
    const hf = buildTerrainHeightfield(WORLD_SIZE, 200);
    this.world.createCollider(RAPIER.ColliderDesc.heightfield(
      hf.nrows - 1, hf.ncols - 1, hf.heights, new RAPIER.Vector3(hf.scale.x, hf.scale.y, hf.scale.z),
    ));
    const fixedBox = (x: number, y: number, z: number, w: number, h: number, d: number) => {
      const bb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2), bb);
    };
    // Safety floor, map-edge walls, sidewalk kerbs and tree trunks
    fixedBox(0, -6, 0, WORLD_SIZE, 1, WORLD_SIZE);
    const half = WORLD_SIZE / 2, cw = 4, wallH = 40;
    fixedBox(0, wallH / 2 - 5,  half + cw / 2, WORLD_SIZE + cw * 2, wallH, cw);
    fixedBox(0, wallH / 2 - 5, -half - cw / 2, WORLD_SIZE + cw * 2, wallH, cw);
    fixedBox( half + cw / 2, wallH / 2 - 5, 0, cw, wallH, WORLD_SIZE);
    fixedBox(-half - cw / 2, wallH / 2 - 5, 0, cw, wallH, WORLD_SIZE);
    for (const r of SIDEWALK_RECTS) fixedBox(r.x, SIDEWALK_TOP / 2, r.z, r.w, SIDEWALK_TOP, r.d);
    for (const tp of TREE_POSITIONS) {
      fixedBox(tp.x, getTerrainHeight(tp.x, tp.z) + 2, tp.z, TREE_TRUNK_RADIUS * 2, 4, TREE_TRUNK_RADIUS * 2);
    }
    for (const c of poiColliderBoxes(getTerrainHeight)) fixedBox(c.x, c.y, c.z, c.w, c.h, c.d);
    for (const c of COVER_PROPS) {
      fixedBox(c.x, getTerrainHeight(c.x, c.z) + c.base + c.h / 2, c.z, c.w, c.h, c.d);
    }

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

    this.controller = this.world.createCharacterController(0.02);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.controller.enableAutostep(0.4, 0.2, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setSlideEnabled(true);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((55 * Math.PI) / 180);
    this.smoothCamY = spawnY - PLAYER_HEIGHT / 2 + PLAYER_HEIGHT * EYE_HEIGHT_RATIO;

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

    const dt = Math.max(0, snap.dt);
    const sprintMult = this.powerupSprintSecs > 0 ? 2.0 : 1.0; // double sprint powerup
    const speed = snap.sprint && this.crouchFactor < 0.3
      ? RUN_SPEED * sprintMult
      : WALK_SPEED * (1 - this.crouchFactor * 0.5);

    // ── Jump: buffered press + coyote time so jumps never get "eaten" ───────
    // Holding jump keeps it queued (hop on landing), matching the server.
    if (snap.jump) this.jumpBufferTimer = JUMP_BUFFER;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    const canJump = this.grounded || this.airTime < COYOTE_TIME;
    if (this.jumpBufferTimer > 0 && canJump && this.verticalVelocity <= 0.01) {
      this.verticalVelocity = JUMP_FORCE * (this.powerupJumpSecs > 0 ? 5 : 1);
      this.jumpBufferTimer = 0;
      this.airTime = COYOTE_TIME; // consume coyote window
      this.grounded = false;
    } else if (this.grounded) {
      this.verticalVelocity = Math.min(this.verticalVelocity, 0);
    } else {
      this.verticalVelocity = Math.max(-MAX_FALL_SPEED, this.verticalVelocity + GRAVITY * dt);
    }

    // ── Horizontal: accelerate toward wished velocity (normalised diagonals)
    const wish = wishDirection(snap.moveX, snap.moveZ, snap.yaw);
    accelerateHorizontal(this.vel, wish.x, wish.z, speed, this.grounded, dt);

    // ── Apply movement through the character controller ───────────────────
    const desired = {
      x: this.vel.x * dt,
      // A small downward bias while grounded keeps snap-to-ground engaged on slopes
      y: (this.grounded && this.verticalVelocity <= 0 ? -2 : this.verticalVelocity) * dt,
      z: this.vel.z * dt,
    };
    this.controller.computeColliderMovement(this.collider, desired);
    const c = this.controller.computedMovement();
    if (dt > 0) {
      // Bleed velocity into walls instead of storing it up
      this.vel.x = c.x / dt;
      this.vel.z = c.z / dt;
      // Bonk head on ceilings
      if (this.verticalVelocity > 0 && c.y < desired.y - 1e-4) this.verticalVelocity = 0;
    }
    const pos = this.body.translation();
    this.body.setNextKinematicTranslation({ x: pos.x + c.x, y: pos.y + c.y, z: pos.z + c.z });
    this.world.step();

    const wasGrounded = this.grounded;
    const fallSpeed = -this.verticalVelocity;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded) {
      if (!wasGrounded && fallSpeed > 4) {
        // Landing: dip the camera proportional to impact speed
        this.landDip = Math.min(0.18, fallSpeed * 0.012);
      }
      this.airTime = 0;
      if (this.verticalVelocity < 0) this.verticalVelocity = 0;
    } else {
      this.airTime += dt;
    }

    // ── Camera ─────────────────────────────────────────────────────────────
    const newPos = this.body.translation();
    const feetY = newPos.y - PLAYER_HEIGHT / 2;
    const targetEyeY = feetY + eyeH;
    // Follow exactly, except smooth out sudden step-ups (kerbs, stairs) while grounded.
    if (this.grounded && targetEyeY > this.smoothCamY && targetEyeY - this.smoothCamY < 0.5) {
      this.smoothCamY += (targetEyeY - this.smoothCamY) * Math.min(1, dt * 18);
    } else {
      this.smoothCamY = targetEyeY;
    }
    this.landDip += (0 - this.landDip) * Math.min(1, dt * 9);

    // Viewbob scales with actual ground speed and fades in/out smoothly
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    const bobTarget = this.grounded ? Math.min(1, hSpeed / RUN_SPEED) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 8);
    this.bobPhase += dt * (6 + hSpeed * 0.9);
    const bob = Math.sin(this.bobPhase) * 0.045 * this.bobAmount;

    this.camera.position.set(newPos.x, this.smoothCamY + bob - this.landDip, newPos.z);

    // Fell out of the world or left the map: respawn somewhere safe
    const EDGE = WORLD_SIZE / 2 - 2;
    if (newPos.y < -4 || Math.abs(newPos.x) > EDGE || Math.abs(newPos.z) > EDGE) {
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
    this.vel.x = 0;
    this.vel.z = 0;
    this.smoothCamY = safeY - PLAYER_HEIGHT / 2 + PLAYER_HEIGHT * EYE_HEIGHT_RATIO;
    this.landDip = 0;
  }
}
