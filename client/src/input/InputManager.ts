import { InputSnapshot } from "goon-shared";
import { inputMode } from "./InputMode";

/** Held buttons on the touch HUD. */
export type VirtualHold = "fire" | "ads" | "jump" | "crouch" | "sprint" | "use";
/** One-shot buttons on the touch HUD. */
export type VirtualPress = "reload" | "interact" | "nextWeapon" | "prevWeapon";

export class InputManager {
  locked = false;

  private keysDown = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private yaw = 0;
  private pitch = 0;
  private firePressed = false;
  private altFirePressed = false;
  private reloadPressed = false;
  private loadBulletHeld = false;
  private interactPressed = false;
  private switchWeapon = -1;
  private switchWeaponDelta = 0;

  // Touch HUD state (merged with keyboard/mouse in getSnapshot)
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private virtualHeld = new Set<VirtualHold>();

  private readonly MOUSE_SENSITIVITY = 0.002;
  /** Radians per screen pixel of finger drag. Higher than mouse: thumbs travel less. */
  private readonly TOUCH_SENSITIVITY = 0.0055;
  private readonly MAX_PITCH = Math.PI / 2 - 0.01;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      this.keysDown.add(e.code);
      if (e.code === "KeyR") this.reloadPressed = true;
      if (e.code === "KeyF") this.loadBulletHeld = true;
      if (e.code === "KeyE") this.interactPressed = true;
      if (e.code === "KeyQ") this.switchWeaponDelta = -1;
      // Keys 1-3 select weapon slot (max 3 weapons)
      const numMatch = e.code.match(/^Digit([1-3])$/);
      if (numMatch) this.switchWeapon = parseInt(numMatch[1]) - 1;
      // Tab = next weapon
      if (e.code === "Tab") { e.preventDefault(); this.switchWeaponDelta = 1; }
    });
    window.addEventListener("keyup", (e) => {
      this.keysDown.delete(e.code);
      if (e.code === "KeyF") this.loadBulletHeld = false;
    });
    canvas.addEventListener("mousedown", (e) => {
      // Taps produce compatibility mouse events — the touch HUD owns firing.
      if (inputMode.isTouch) return;
      if (e.button === 0) this.firePressed = true;
      if (e.button === 2) this.altFirePressed = true;
    });
    canvas.addEventListener("mouseup", (e) => {
      if (inputMode.isTouch) return;
      if (e.button === 0) this.firePressed = false;
      if (e.button === 2) this.altFirePressed = false;
    });
    canvas.addEventListener("mousemove", (e) => {
      if (!this.locked || inputMode.isTouch) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    // Scroll wheel = cycle weapons
    canvas.addEventListener("wheel", (e) => {
      this.switchWeaponDelta = e.deltaY > 0 ? 1 : -1;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  setLocked(locked: boolean) {
    this.locked = locked;
    if (!locked) {
      this.keysDown.clear();
      this.firePressed = false;
      this.altFirePressed = false;
      this.clearVirtual();
    }
  }

  // ── Touch HUD hooks ─────────────────────────────────────────────────────────

  /** Analog stick, each axis in [-1, 1]. +z = forward, +x = right. */
  setVirtualMove(x: number, z: number) {
    this.touchMoveX = x;
    this.touchMoveZ = z;
  }

  setVirtualHeld(button: VirtualHold, down: boolean) {
    if (down) this.virtualHeld.add(button);
    else this.virtualHeld.delete(button);
  }

  isVirtualHeld(button: VirtualHold) { return this.virtualHeld.has(button); }

  pressVirtual(button: VirtualPress) {
    if (button === "reload") this.reloadPressed = true;
    if (button === "interact") this.interactPressed = true;
    if (button === "nextWeapon") this.switchWeaponDelta = 1;
    if (button === "prevWeapon") this.switchWeaponDelta = -1;
  }

  selectWeaponSlot(slot: number) { this.switchWeapon = slot; }

  /** Finger drag in CSS pixels, applied at touch sensitivity. */
  addLookDelta(dx: number, dy: number) {
    const k = this.TOUCH_SENSITIVITY / this.MOUSE_SENSITIVITY;
    this.mouseDX += dx * k;
    this.mouseDY += dy * k;
  }

  clearVirtual() {
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.virtualHeld.clear();
  }

  getSnapshot(seq: number, tick: number, dt = 1 / 60): InputSnapshot {
    // Mouse delta is consumed once per render frame (not per physics step)
    // to avoid camera stutter when multiple steps run per frame.
    // Call consumeMouseDelta() once per frame before the accumulator loop.

    const v = this.virtualHeld;
    const snap: InputSnapshot = {
      seq, tick, dt,
      moveX: clampAxis(
               (this.keysDown.has("KeyD") || this.keysDown.has("ArrowRight") ? 1 : 0)
             - (this.keysDown.has("KeyA") || this.keysDown.has("ArrowLeft")  ? 1 : 0)
             + this.touchMoveX),
      moveZ: clampAxis(
               (this.keysDown.has("KeyW") || this.keysDown.has("ArrowUp")    ? 1 : 0)
             - (this.keysDown.has("KeyS") || this.keysDown.has("ArrowDown")  ? 1 : 0)
             + this.touchMoveZ),
      yaw: this.yaw,
      pitch: this.pitch,
      jump:        this.keysDown.has("Space") || v.has("jump"),
      // Matches the on-screen controls: Shift = sprint, C = crouch.
      // Shift used to be ADS and Ctrl sprint, so pressing Shift to run aimed
      // instead, and Ctrl+W (sprint forward) closed the browser tab.
      sprint:      this.keysDown.has("ShiftLeft") || this.keysDown.has("ShiftRight") || v.has("sprint"),
      crouch:      this.keysDown.has("KeyC") || v.has("crouch"),
      fire:        this.firePressed || v.has("fire"),
      altFire:     this.altFirePressed || v.has("ads"),
      reload:      this.reloadPressed,
      loadBullet:  this.loadBulletHeld || v.has("use"),
      useItem:     this.loadBulletHeld || v.has("use"),
      interact:    this.interactPressed,
      switchWeapon: this.switchWeapon,
      switchWeaponDelta: this.switchWeaponDelta,
    };

    this.reloadPressed    = false;
    this.switchWeapon     = -1;
    this.switchWeaponDelta = 0;
    this.interactPressed  = false;

    return snap;
  }

  /** Call once per render frame before the physics accumulator loop. */
  consumeMouseDelta() {
    this.yaw   += this.mouseDX * this.MOUSE_SENSITIVITY;
    this.pitch  += this.mouseDY * this.MOUSE_SENSITIVITY;
    this.pitch   = Math.max(-this.MAX_PITCH, Math.min(this.MAX_PITCH, this.pitch));
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  getYaw()   { return this.yaw; }
  getPitch() { return this.pitch; }
}

function clampAxis(v: number) { return Math.max(-1, Math.min(1, v)); }
