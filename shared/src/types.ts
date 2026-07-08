export interface InputSnapshot {
  seq: number;
  tick: number;
  dt: number;
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
  fire: boolean;
  altFire: boolean;
  reload: boolean;
  loadBullet: boolean;
  useItem: boolean;
  interact: boolean;        // E — pick up nearby item / open chest / use object
  switchWeapon: number;
  switchWeaponDelta: number;
}

export interface HitResult {
  sessionId: string;
  damage: number;
  weaponId: number;
  isSplash: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectileState {
  id: string;
  weaponId: number;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spawnedAtTick: number;
}

export interface TripBombState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number; // wire direction for trip sensor
  armed: boolean;
}
