/**
 * InputMode — works out at runtime whether the player is on touch or on
 * keyboard + mouse, and switches live when they change (e.g. a tablet with a
 * Bluetooth keyboard, or a touchscreen laptop).
 *
 * Start: `?touch=1` / `?touch=0` forces a mode; otherwise a coarse primary
 * pointer with touch points means touch.
 * Then: any touch pointerdown → touch; any real key press or mouse movement
 * → keyboard/mouse.
 *
 * The current mode is mirrored on <body> as the `touch-mode` class so CSS can
 * swap menus and hints.
 */
export type InputKind = "touch" | "kbm";

type Listener = (kind: InputKind) => void;

class InputModeDetector {
  kind: InputKind;
  private listeners = new Set<Listener>();
  private lastTouchAt = 0;

  constructor() {
    const force = new URLSearchParams(window.location.search).get("touch");
    if (force === "1") this.kind = "touch";
    else if (force === "0") this.kind = "kbm";
    else {
      const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      const hasTouch = (navigator.maxTouchPoints ?? 0) > 0 || "ontouchstart" in window;
      this.kind = coarse && hasTouch ? "touch" : "kbm";
    }
    this.applyBodyClass();

    window.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" || e.pointerType === "pen") {
        this.lastTouchAt = performance.now();
        this.set("touch");
      } else if (e.pointerType === "mouse" && !this.recentTouch()) {
        this.set("kbm");
      }
    }, { capture: true, passive: true });

    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || this.kind === "kbm") return;
      // Browsers fire compatibility mouse events right after a tap — ignore
      // those, and need real movement before deciding a mouse is in use.
      if (this.recentTouch()) return;
      if (Math.abs(e.movementX) + Math.abs(e.movementY) < 2) return;
      this.set("kbm");
    }, { capture: true, passive: true });

    window.addEventListener("keydown", (e) => {
      // Modifier-only presses and OS media keys can come from on-screen
      // keyboards or remotes; a real game key means a physical keyboard.
      if (["Shift", "Control", "Alt", "Meta", "Unidentified", "Process"].includes(e.key)) return;
      if (e.key.startsWith("Audio") || e.key.startsWith("Media")) return;
      this.set("kbm");
    }, { capture: true });
  }

  get isTouch() { return this.kind === "touch"; }

  /** True right after a touch, while the browser may still emit synthetic mouse events. */
  recentTouch() { return performance.now() - this.lastTouchAt < 800; }

  onChange(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  private set(kind: InputKind) {
    if (kind === this.kind) return;
    this.kind = kind;
    this.applyBodyClass();
    for (const fn of this.listeners) fn(kind);
  }

  private applyBodyClass() {
    const apply = () => document.body.classList.toggle("touch-mode", this.kind === "touch");
    if (document.body) apply();
    else window.addEventListener("DOMContentLoaded", apply, { once: true });
  }
}

export const inputMode = new InputModeDetector();
