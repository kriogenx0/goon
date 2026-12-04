/**
 * TouchControls — on-screen controls for phones and tablets.
 *
 *  Left half of the screen   floating move stick (push to the rim to sprint)
 *  Right half of the screen  drag to look / aim
 *  Right thumb cluster       fire (drag on it to aim while firing), aim, jump,
 *                            crouch, reload, swap weapon, use
 *  Centre                    pick-up button, lit when loot is in reach
 *  Top right                 pause, map, scoreboard, buy (round mode)
 *
 * The controls are plain DOM over the canvas. Only the buttons take pointer
 * events; every other touch falls through to the canvas, where this class
 * turns it into stick or look input. Visible only in touch mode.
 *
 * Players can rearrange the controls (pause menu → Move controls). Each
 * control's offset from its default spot is saved in localStorage.
 */
import { canFullscreen, isFullscreen } from "../ui/Fullscreen";
import type { InputManager, VirtualHold, VirtualPress } from "../input/InputManager";
import type { HUD } from "./HUD";

type Role =
  | { kind: "stick"; originX: number; originY: number }
  | { kind: "look"; lastX: number; lastY: number };

const STICK_RADIUS = 56;     // px of thumb travel for full deflection
const STICK_DEADZONE = 0.12;
const SPRINT_THRESHOLD = 0.92; // push this far forward to sprint
const ADS_LOOK_SCALE = 0.55;   // finer aim while aiming down sights
const LAYOUT_KEY = "goon.touchLayout.v1";

type Offsets = Record<string, [number, number]>;

function loadOffsets(): Offsets {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch { return {}; }
}

const ICONS: Record<string, string> = {
  fire:     `<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>`,
  ads:      `<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>`,
  jump:     `<path d="M12 20V5M6 11l6-6 6 6"/>`,
  crouch:   `<path d="M12 4v15M6 13l6 6 6-6"/><path d="M4 21h16"/>`,
  reload:   `<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>`,
  swap:     `<path d="M4 8h14l-3-3M20 16H6l3 3"/>`,
  use:      `<rect x="8" y="3" width="8" height="18" rx="1.5"/><path d="M8 9h8M8 13h8"/>`,
  interact: `<path d="M12 3v10M8 9l4 4 4-4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>`,
  pause:    `<path d="M9 5v14M15 5v14"/>`,
  map:      `<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>`,
  score:    `<path d="M4 6h16M4 12h16M4 18h16"/>`,
  buy:      `<path d="M5 7h14l-1.4 12H6.4z"/><path d="M9 7a3 3 0 0 1 6 0"/>`,
  fullscreen: `<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`,
  exitFullscreen: `<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>`,
};

const STYLE = `
#touchHud { position: fixed; inset: 0; z-index: 8; pointer-events: none;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  font-family: "Helvetica Neue", Arial, sans-serif; display: none; }
#touchHud.on { display: block; }
#touchHud .tb { position: absolute; pointer-events: auto; touch-action: none;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px;
  border-radius: 50%; color: rgba(236,238,232,0.92);
  background: radial-gradient(circle at 50% 35%, rgba(58,62,56,0.55), rgba(18,20,18,0.55));
  border: 1.5px solid rgba(220,224,214,0.28);
  box-shadow: 0 2px 6px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.06);
  -webkit-tap-highlight-color: transparent; transition: background 0.08s, border-color 0.08s, transform 0.08s; }
#touchHud .tb svg { width: 46%; height: 46%; fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: round; stroke-linejoin: round; }
#touchHud .tb span { font-size: 8.5px; letter-spacing: 1.2px; text-transform: uppercase; opacity: 0.7; }
#touchHud .tb.down { background: radial-gradient(circle at 50% 40%, rgba(120,126,110,0.6), rgba(40,44,38,0.6));
  border-color: rgba(240,240,230,0.65); transform: scale(0.94); }
#touchHud .tb.toggled { border-color: rgba(214,170,74,0.95); color: #f0d08a;
  background: radial-gradient(circle at 50% 40%, rgba(110,86,36,0.55), rgba(36,28,12,0.6)); }
#touchHud .tb.fire { border-color: rgba(200,70,56,0.65); color: #f3d6cf;
  background: radial-gradient(circle at 50% 35%, rgba(120,40,32,0.5), rgba(40,12,10,0.55)); }
#touchHud .tb.fire.down { background: radial-gradient(circle at 50% 40%, rgba(190,62,48,0.7), rgba(70,18,14,0.7));
  border-color: rgba(255,140,120,0.9); }
#touchHud .tb.small { border-radius: 10px; }
#touchHud .tb.pill { border-radius: 22px; flex-direction: row; gap: 8px; padding: 0 16px; }
#touchHud .tb.pill span { font-size: 12px; opacity: 0.95; letter-spacing: 1.5px; }
#touchHud .tb.pill svg { width: 20px; height: 20px; }
#touchHud .tb.hidden { display: none; }
#touchHud .tb.dim { opacity: 0.4; }
#touchHud .tb.lit { opacity: 1; border-color: rgba(214,170,74,0.95); color: #f0d08a; }
#touchHud .stick-base { position: absolute; width: ${STICK_RADIUS * 2 + 28}px; height: ${STICK_RADIUS * 2 + 28}px;
  margin: -${STICK_RADIUS + 14}px 0 0 -${STICK_RADIUS + 14}px; border-radius: 50%;
  border: 1.5px solid rgba(220,224,214,0.22); background: rgba(14,16,14,0.22);
  transition: opacity 0.15s; opacity: 0.55; }
#touchHud .stick-base.active { opacity: 1; }
#touchHud .stick-base.sprint { border-color: rgba(214,170,74,0.85); }
#touchHud .stick-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px;
  margin: -26px 0 0 -26px; border-radius: 50%;
  background: radial-gradient(circle at 50% 35%, rgba(150,154,144,0.55), rgba(50,54,48,0.55));
  border: 1.5px solid rgba(230,232,224,0.45); }
#touchHud .stick-hint { position: absolute; left: 50%; top: -18px; transform: translateX(-50%);
  font-size: 9px; letter-spacing: 1.5px; color: rgba(240,208,138,0.9); opacity: 0; transition: opacity 0.15s; }
#touchHud .stick-base.sprint .stick-hint { opacity: 1; }
/* Layout editor */
#touchHud.editing .tb, #touchHud.editing .stick-base { pointer-events: auto; cursor: move;
  outline: 1.5px dashed rgba(240,208,138,0.85); outline-offset: 3px; touch-action: none; }
#touchHud.editing .tb.hidden { display: flex; opacity: 0.5; }
#touchHud.editing .tb.dragging { outline-color: #fff; }
#touchHud.editing .stick-base { opacity: 1; }
#touchEditBar { display: none; position: absolute; left: 50%; top: calc(env(safe-area-inset-top, 0px) + 12px);
  transform: translateX(-50%); pointer-events: auto; align-items: center; gap: 10px;
  background: rgba(12,13,12,0.85); border: 1px solid rgba(220,224,214,0.3); border-radius: 10px;
  padding: 8px 10px 8px 14px; color: #dcdcd2; font-size: 13px; letter-spacing: 0.5px; white-space: nowrap; }
#touchHud.editing #touchEditBar { display: flex; }
#touchEditBar button { font: inherit; font-size: 13px; padding: 8px 14px; border-radius: 6px; cursor: pointer;
  background: rgba(255,255,255,0.1); color: #eee; border: 1px solid rgba(255,255,255,0.25); }
#touchEditBar button.primary { background: rgba(214,170,74,0.85); color: #1a1408; border-color: transparent; font-weight: bold; }
#rotateHint { display: none; }
@media (orientation: portrait) {
  body.touch-mode #rotateHint { display: flex; position: fixed; inset: 0; z-index: 300;
    align-items: center; justify-content: center; flex-direction: column; gap: 14px;
    background: rgba(8,9,8,0.92); color: #dcdcd2; font: 15px "Helvetica Neue", Arial, sans-serif;
    letter-spacing: 1px; text-align: center; padding: 24px; pointer-events: none; }
}
`;

interface ButtonSpec {
  id: string;
  label: string;
  icon: string;
  size: number;
  /** CSS position (right/bottom/left/top), safe-area aware via calc(). */
  pos: Partial<Record<"right" | "bottom" | "left" | "top", string>>;
  extraClass?: string;
}

const safe = (side: "right" | "bottom" | "left" | "top", px: number) =>
  `calc(env(safe-area-inset-${side}, 0px) + ${px}px)`;

export class TouchControls {
  private root: HTMLDivElement;
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private buttons = new Map<string, HTMLDivElement>();
  private pointers = new Map<number, Role>();
  private visible = false;

  private adsOn = false;
  private crouchOn = false;

  private offsets: Offsets = loadOffsets();
  private editing = false;
  private onEditDone: (() => void) | null = null;

  /** Set by Game: the fullscreen button calls this. */
  onToggleFullscreen: (() => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private input: InputManager,
    private hud: HUD,
    private onPause: () => void,
  ) {
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.appendChild(style);

    const rotate = document.createElement("div");
    rotate.id = "rotateHint";
    rotate.innerHTML = `<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M2 14a8 8 0 0 0 5 6M22 10a8 8 0 0 0-5-6"/></svg><div>Turn your device sideways to play</div>`;
    document.body.appendChild(rotate);

    this.root = document.createElement("div");
    this.root.id = "touchHud";
    document.body.appendChild(this.root);

    this.stickBase = document.createElement("div");
    this.stickBase.className = "stick-base";
    this.stickBase.innerHTML = `<div class="stick-hint">SPRINT</div>`;
    this.stickKnob = document.createElement("div");
    this.stickKnob.className = "stick-knob";
    this.stickBase.appendChild(this.stickKnob);
    this.root.appendChild(this.stickBase);
    this.restStick();

    this.buildButtons();
    this.buildEditBar();
    this.bindCanvas();
    this.bindDrag(this.stickBase, "stick");
    this.applyAllOffsets();
    this.syncFullscreen();
    window.addEventListener("resize", () => {
      if (!this.pointers.size) this.restStick();
      // Rotating or resizing can push a moved control off screen
      requestAnimationFrame(() => this.applyAllOffsets());
    });
  }

  /** Show the right fullscreen icon; hide the button where the browser can't do it (iPhone). */
  syncFullscreen() {
    const b = this.buttons.get("fullscreen");
    if (!b) return;
    b.classList.toggle("hidden", !canFullscreen());
    b.querySelector("svg")!.innerHTML = ICONS[isFullscreen() ? "exitFullscreen" : "fullscreen"];
  }

  setVisible(on: boolean) {
    if (!on && this.editing) this.stopEditing(false);
    if (on === this.visible) return;
    this.visible = on;
    this.root.classList.toggle("on", on);
    this.hud.setTouchLayout(on);
    if (!on) this.releaseAll();
  }

  /** Per-frame: reflect game state on the buttons. */
  update() {
    if (!this.visible) return;
    const interact = this.buttons.get("interact")!;
    const near = !!this.hud.nearbyPickupLabel;
    interact.classList.toggle("lit", near);
    interact.classList.toggle("dim", !near);
    const label = interact.querySelector("span")!;
    const want = near ? `Pick up ${this.hud.nearbyPickupLabel}` : "Pick up";
    if (label.textContent !== want) label.textContent = want;
    this.buttons.get("buy")!.classList.toggle("hidden", this.hud.roundPhase !== 1);
  }

  // ── Layout ──────────────────────────────────────────────────────────────────

  private buildButtons() {
    const specs: ButtonSpec[] = [
      // Right thumb cluster, arranged around the fire button
      { id: "fire",   label: "Fire",   icon: "fire",   size: 92, pos: { right: safe("right", 34),  bottom: safe("bottom", 96) }, extraClass: "fire" },
      { id: "ads",    label: "Aim",    icon: "ads",    size: 62, pos: { right: safe("right", 142), bottom: safe("bottom", 150) } },
      { id: "jump",   label: "Jump",   icon: "jump",   size: 62, pos: { right: safe("right", 146), bottom: safe("bottom", 66) } },
      { id: "crouch", label: "Crouch", icon: "crouch", size: 56, pos: { right: safe("right", 52),  bottom: safe("bottom", 22) } },
      { id: "reload", label: "Reload", icon: "reload", size: 54, pos: { right: safe("right", 44),  bottom: safe("bottom", 206) } },
      { id: "swap",   label: "Swap",   icon: "swap",   size: 52, pos: { right: safe("right", 226), bottom: safe("bottom", 22) } },
      { id: "use",    label: "Use",    icon: "use",    size: 50, pos: { right: safe("right", 236), bottom: safe("bottom", 98) } },
      // Second trigger above the stick, so you can fire while turning
      { id: "fire2",  label: "Fire",   icon: "fire",   size: 58, pos: { left: safe("left", 196), bottom: safe("bottom", 176) }, extraClass: "fire" },
      // Contextual pick-up under the crosshair
      { id: "interact", label: "Pick up", icon: "interact", size: 44, pos: { left: "50%", bottom: "28%" }, extraClass: "pill dim" },
      // Top-right utilities (minimap sits top-left)
      { id: "pause", label: "",      icon: "pause", size: 40, pos: { right: safe("right", 14),  top: safe("top", 12) }, extraClass: "small" },
      { id: "score", label: "",      icon: "score", size: 40, pos: { right: safe("right", 62),  top: safe("top", 12) }, extraClass: "small" },
      { id: "map",   label: "",      icon: "map",   size: 40, pos: { right: safe("right", 110), top: safe("top", 12) }, extraClass: "small" },
      { id: "fullscreen", label: "", icon: "fullscreen", size: 40, pos: { right: safe("right", 158), top: safe("top", 12) }, extraClass: "small" },
      { id: "buy",   label: "",      icon: "buy",   size: 40, pos: { right: safe("right", 206), top: safe("top", 12) }, extraClass: "small hidden" },
    ];

    for (const s of specs) {
      const el = document.createElement("div");
      el.className = `tb ${s.extraClass ?? ""}`;
      el.dataset.id = s.id;
      if (s.extraClass?.includes("pill")) {
        el.style.height = `${s.size}px`;
        el.style.transform = "translateX(-50%)";
      } else {
        el.style.width = `${s.size}px`;
        el.style.height = `${s.size}px`;
      }
      Object.assign(el.style, s.pos);
      el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[s.icon]}</svg>${s.label ? `<span>${s.label}</span>` : ""}`;
      this.root.appendChild(el);
      this.buttons.set(s.id, el);
      this.bindButton(el, s.id);
    }
  }

  // ── Buttons ─────────────────────────────────────────────────────────────────

  private bindButton(el: HTMLDivElement, id: string) {
    let lastX = 0, lastY = 0;
    const active = new Set<number>();

    this.bindDrag(el, id);
    el.addEventListener("pointerdown", (e) => {
      if (this.editing) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      active.add(e.pointerId);
      lastX = e.clientX; lastY = e.clientY;
      el.classList.add("down");
      this.onButtonDown(id);
    });
    // Dragging on a fire button steers the aim, so you can track while shooting.
    el.addEventListener("pointermove", (e) => {
      if (!active.has(e.pointerId) || (id !== "fire" && id !== "fire2")) return;
      this.look(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX; lastY = e.clientY;
    });
    const up = (e: PointerEvent) => {
      if (!active.delete(e.pointerId)) return;
      if (active.size) return;
      el.classList.remove("down");
      this.onButtonUp(id);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  private hold(b: VirtualHold, down: boolean) { this.input.setVirtualHeld(b, down); }
  private press(b: VirtualPress) { this.input.pressVirtual(b); }

  private onButtonDown(id: string) {
    switch (id) {
      case "fire": case "fire2": this.hold("fire", true); break;
      case "jump":   this.hold("jump", true); break;
      case "use":    this.hold("use", true); break;
      case "reload": this.press("reload"); break;
      case "swap":   this.press("nextWeapon"); break;
      case "interact": this.press("interact"); break;
      case "ads":
        this.adsOn = !this.adsOn;
        this.hold("ads", this.adsOn);
        this.buttons.get("ads")!.classList.toggle("toggled", this.adsOn);
        break;
      case "crouch":
        this.crouchOn = !this.crouchOn;
        this.hold("crouch", this.crouchOn);
        this.buttons.get("crouch")!.classList.toggle("toggled", this.crouchOn);
        break;
      case "map":   this.hud.minimap.setFullMap(true); break;
      case "score": this.hud.scoreboard.show(); break;
      case "buy":   if (this.hud.roundPhase === 1) this.hud.buyMenu.toggle(); break;
      case "pause": this.onPause(); break;
      case "fullscreen": this.onToggleFullscreen?.(); break;
    }
  }

  private onButtonUp(id: string) {
    switch (id) {
      case "fire": case "fire2":
        // Keep firing while the other trigger is still held
        if (!this.buttons.get(id === "fire" ? "fire2" : "fire")!.classList.contains("down")) this.hold("fire", false);
        break;
      case "jump":  this.hold("jump", false); break;
      case "use":   this.hold("use", false); break;
      case "map":   this.hud.minimap.setFullMap(false); break;
      case "score": this.hud.scoreboard.hide(); break;
    }
  }

  // ── Stick + look (touches on the bare canvas) ───────────────────────────────

  private bindCanvas() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (!this.visible || this.editing || e.pointerType === "mouse") return;
      const hasStick = [...this.pointers.values()].some((r) => r.kind === "stick");
      if (e.clientX < window.innerWidth * 0.42 && !hasStick) {
        this.pointers.set(e.pointerId, { kind: "stick", originX: e.clientX, originY: e.clientY });
        this.stickBase.style.left = `${e.clientX}px`;
        this.stickBase.style.top = `${e.clientY}px`;
        this.stickBase.style.translate = "";
        this.stickBase.classList.add("active");
        this.moveStick(0, 0);
      } else {
        this.pointers.set(e.pointerId, { kind: "look", lastX: e.clientX, lastY: e.clientY });
      }
      c.setPointerCapture?.(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      const role = this.pointers.get(e.pointerId);
      if (!role) return;
      if (role.kind === "stick") {
        this.moveStick(e.clientX - role.originX, e.clientY - role.originY);
      } else {
        this.look(e.clientX - role.lastX, e.clientY - role.lastY);
        role.lastX = e.clientX; role.lastY = e.clientY;
      }
    });
    const end = (e: PointerEvent) => {
      const role = this.pointers.get(e.pointerId);
      if (!role) return;
      this.pointers.delete(e.pointerId);
      if (role.kind === "stick") this.restStick();
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
  }

  private look(dx: number, dy: number) {
    const k = this.adsOn ? ADS_LOOK_SCALE : 1;
    this.input.addLookDelta(dx * k, dy * k);
  }

  private moveStick(dx: number, dy: number) {
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, STICK_RADIUS);
    const nx = dist > 0 ? (dx / dist) * clamped : 0;
    const ny = dist > 0 ? (dy / dist) * clamped : 0;
    this.stickKnob.style.transform = `translate(${nx}px, ${ny}px)`;

    let mag = clamped / STICK_RADIUS;
    mag = mag < STICK_DEADZONE ? 0 : (mag - STICK_DEADZONE) / (1 - STICK_DEADZONE);
    const x = dist > 0 ? (dx / dist) * mag : 0;
    const z = dist > 0 ? (-dy / dist) * mag : 0;
    this.input.setVirtualMove(x, z);

    // Push the stick to the rim, mostly forward, to sprint (like holding Shift)
    const sprint = mag >= SPRINT_THRESHOLD && z > 0.7 && !this.crouchOn;
    this.hold("sprint", sprint);
    this.stickBase.classList.toggle("sprint", sprint);
  }

  /** Park the stick at its resting spot, bottom-left. */
  private restStick() {
    this.stickBase.classList.remove("active", "sprint");
    this.stickBase.style.left = `calc(env(safe-area-inset-left, 0px) + ${STICK_RADIUS + 64}px)`;
    this.stickBase.style.top = `calc(100% - env(safe-area-inset-bottom, 0px) - ${STICK_RADIUS + 52}px)`;
    this.applyOffset(this.stickBase, "stick");
    this.stickKnob.style.transform = "translate(0px, 0px)";
    this.input.setVirtualMove(0, 0);
    this.hold("sprint", false);
  }

  // ── Layout editor ───────────────────────────────────────────────────────────

  /** Let the player drag the controls around. `onDone` runs when they tap Done. */
  startEditing(onDone: () => void) {
    this.setVisible(true);
    this.releaseAll();
    this.editing = true;
    this.onEditDone = onDone;
    this.root.classList.add("editing");
  }

  private stopEditing(notify: boolean) {
    if (!this.editing) return;
    this.editing = false;
    this.root.classList.remove("editing");
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(this.offsets)); } catch { /* private mode */ }
    const done = this.onEditDone;
    this.onEditDone = null;
    if (notify) done?.();
  }

  private resetLayout() {
    this.offsets = {};
    this.applyAllOffsets();
  }

  private buildEditBar() {
    const bar = document.createElement("div");
    bar.id = "touchEditBar";
    bar.innerHTML = `<span>Drag controls to move them</span><button data-a="reset">Reset</button><button data-a="done" class="primary">Done</button>`;
    bar.addEventListener("pointerdown", (e) => e.stopPropagation());
    bar.querySelector('[data-a="reset"]')!.addEventListener("click", () => this.resetLayout());
    bar.querySelector('[data-a="done"]')!.addEventListener("click", () => this.stopEditing(true));
    this.root.appendChild(bar);
  }

  /** In edit mode, dragging a control moves it (and stores the offset). */
  private bindDrag(el: HTMLDivElement, id: string) {
    let drag: { pid: number; x: number; y: number; ox: number; oy: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (!this.editing) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      const [ox, oy] = this.offsets[id] ?? [0, 0];
      drag = { pid: e.pointerId, x: e.clientX, y: e.clientY, ox, oy };
      el.classList.add("dragging");
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag || drag.pid !== e.pointerId) return;
      this.offsets[id] = [drag.ox + e.clientX - drag.x, drag.oy + e.clientY - drag.y];
      this.applyOffset(el, id);
    });
    const end = (e: PointerEvent) => {
      if (!drag || drag.pid !== e.pointerId) return;
      drag = null;
      el.classList.remove("dragging");
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  private applyAllOffsets() {
    for (const [id, el] of this.buttons) this.applyOffset(el, id);
    if (!this.stickBase.classList.contains("active")) this.applyOffset(this.stickBase, "stick");
  }

  /** Move a control by its saved offset, kept inside the screen. */
  private applyOffset(el: HTMLDivElement, id: string) {
    const off = this.offsets[id];
    if (!off) { el.style.translate = ""; return; }
    let [dx, dy] = off;
    // Measure the control at its default spot to clamp against the screen edges
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) {
      const cur = (el.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
      const baseL = rect.left - cur[0], baseT = rect.top - (cur[1] ?? 0);
      dx = Math.max(-baseL, Math.min(window.innerWidth - rect.width - baseL, dx));
      dy = Math.max(-baseT, Math.min(window.innerHeight - rect.height - baseT, dy));
      this.offsets[id] = [dx, dy];
    }
    el.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
  }

  private releaseAll() {
    this.pointers.clear();
    this.restStick();
    for (const el of this.buttons.values()) el.classList.remove("down");
    this.hold("fire", false);
    this.hold("jump", false);
    this.hold("use", false);
    this.hud.minimap.setFullMap(false);
    this.hud.scoreboard.hide();
    this.adsOn = false;
    this.crouchOn = false;
    this.hold("ads", false);
    this.hold("crouch", false);
    this.buttons.get("ads")!.classList.remove("toggled");
    this.buttons.get("crouch")!.classList.remove("toggled");
  }
}
