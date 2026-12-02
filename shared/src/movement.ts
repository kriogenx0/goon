/**
 * shared/src/movement.ts
 * Player movement model shared by the client (prediction) and server
 * (authority) so both sides integrate velocity the same way.
 */

/** How fast the player reaches target speed on the ground (m/s²). */
export const GROUND_ACCEL = 70;
/** How fast the player stops on the ground when there is no input (m/s²). */
export const GROUND_DECEL = 55;
/** Limited steering while airborne (m/s²). */
export const AIR_ACCEL = 14;
/** Terminal fall speed (m/s). */
export const MAX_FALL_SPEED = 40;
/** Seconds after leaving a ledge during which a jump still counts. */
export const COYOTE_TIME = 0.1;
/** Seconds a jump press is remembered before landing. */
export const JUMP_BUFFER = 0.12;

/**
 * Converts raw WASD input into a world-space unit direction.
 * Diagonals are normalised so strafing forward is not ~41% faster.
 * Camera faces +Z at yaw = 0.
 */
export function wishDirection(moveX: number, moveZ: number, yaw: number): { x: number; z: number } {
  const len = Math.hypot(moveX, moveZ);
  if (len < 1e-4) return { x: 0, z: 0 };
  const mx = moveX / Math.max(1, len);
  const mz = moveZ / Math.max(1, len);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  return {
    x: mx * cosY + mz * sinY,
    z: -mx * sinY + mz * cosY,
  };
}

/**
 * Moves the horizontal velocity (vx, vz) towards the wished velocity with a
 * bounded acceleration. Gives responsive but non-instant starts and stops,
 * and keeps momentum through the air.
 */
export function accelerateHorizontal(
  vel: { x: number; z: number },
  wishX: number, wishZ: number, speed: number,
  grounded: boolean, dt: number,
): void {
  const targetX = wishX * speed;
  const targetZ = wishZ * speed;
  const hasInput = wishX !== 0 || wishZ !== 0;
  const rate = grounded ? (hasInput ? GROUND_ACCEL : GROUND_DECEL) : AIR_ACCEL;
  // In the air without input, keep momentum.
  if (!grounded && !hasInput) return;
  const dx = targetX - vel.x;
  const dz = targetZ - vel.z;
  const dist = Math.hypot(dx, dz);
  const maxStep = rate * dt;
  if (dist <= maxStep || dist < 1e-5) {
    vel.x = targetX;
    vel.z = targetZ;
  } else {
    vel.x += (dx / dist) * maxStep;
    vel.z += (dz / dist) * maxStep;
  }
}
