import { SceneManager } from "./scene/SceneManager";
import { InputManager } from "./input/InputManager";
import { inputMode } from "./input/InputMode";
import { TouchControls } from "./hud/TouchControls";
import { enterFullscreen, exitFullscreen, isFullscreen, onFullscreenChange } from "./ui/Fullscreen";
import { LocalPlayer } from "./entities/LocalPlayer";
import { ArenaMap } from "./scene/ArenaMap";
import { ShootingRange } from "./scene/ShootingRange";
import { Lighting } from "./scene/Lighting";
import { PostProcessing } from "./scene/PostProcessing";
import { HUD } from "./hud/HUD";
import { NetworkManager } from "./network/NetworkManager";
import { WeaponController } from "./weapons/WeaponController";
import { audio } from "./scene/AudioEngine";
import { KillCam } from "./scene/KillCam";
import { Mesh } from "@babylonjs/core";
import { AutoQuality } from "./scene/Quality";
import type { LoadingScreen } from "./ui/LoadingScreen";

export class Game {
  private sceneManager!: SceneManager;
  private inputManager!: InputManager;
  private localPlayer!: LocalPlayer;
  private arenaMap: ArenaMap | null = null;
  private shootingRange: ShootingRange | null = null;
  private lighting!: Lighting;
  private postProcessing!: PostProcessing;
  private hud!: HUD;
  private network!: NetworkManager;
  private weaponController!: WeaponController;
  private killCam!: KillCam;
  private touchControls!: TouchControls;

  private seq = 0;
  private clientTick = 0;

  /** Build the world and start the render loop. The loader tracks the async loading work. */
  async start(loader: LoadingScreen) {
    const canvas = document.getElementById("renderCanvas") as unknown as HTMLCanvasElement;
    this.sceneManager = new SceneManager(canvas);
    const { engine, scene } = this.sceneManager;
    // Nothing reacts to the pointer hovering over meshes (shots use their own
    // ray), so skip the per-move pick through every mesh in the city.
    scene.skipPointerMovePicking = true;
    loader.watchScene(scene);
    loader.stage("Building the map…", 0.1, 0.2);
    // Let the bar paint before the synchronous map build blocks the thread.
    await new Promise((r) => requestAnimationFrame(r));

    this.inputManager = new InputManager(canvas);

    const urlMode = new URLSearchParams(window.location.search).get("mode") ?? "tdm";
    const isRange = urlMode === "range";

    let mapForLighting: { shadowCasters: Mesh[]; shadowReceivers: Mesh[] };
    if (isRange) {
      this.shootingRange = new ShootingRange(scene);
      mapForLighting = this.shootingRange;
    } else {
      this.arenaMap = new ArenaMap(scene);
      mapForLighting = this.arenaMap;
    }
    this.lighting = new Lighting(scene, mapForLighting);
    // Scatter terrain rocks async (non-blocking) — arena only
    if (this.arenaMap) {
      loader.track(this.arenaMap.init((m) => this.lighting.addDynamicShadowCaster(m)));
    }
    loader.stage("Loading models and textures…", 0.2, 0.85);
    this.localPlayer = new LocalPlayer(scene, this.inputManager);
    await this.localPlayer.init();

    this.postProcessing = new PostProcessing(scene, this.localPlayer.camera);
    // Handle for automated screenshots/tests (camera placement, scene stats).
    (window as any).__goon = { engine, scene, camera: this.localPlayer.camera };

    this.hud = new HUD(engine, scene, this.localPlayer);
    this.killCam = new KillCam(this.hud["adt"] as any, this.localPlayer);
    // WeaponController gets the effects instance for bullet holes
    const effects = new (await import("./scene/WeaponEffects")).WeaponEffects(scene);
    this.weaponController = new (await import("./weapons/WeaponController")).WeaponController(
      this.localPlayer, this.hud, scene,
      this.localPlayer.camera as import("@babylonjs/core").TargetCamera,
      effects,
    );

    if (this.shootingRange) {
      this.weaponController.setTargetHitCallback((meshName) => this.shootingRange!.onBulletHit(meshName));
    }

    this.network = new NetworkManager(scene, this.localPlayer, this.hud, this.lighting);
    this.network.killCam = this.killCam;
    this.network.postProcessing = this.postProcessing;
    this.network.connect().catch(() => {
      console.warn("Server unreachable — solo mode");
    });

    const overlay = document.getElementById("overlay")!;
    // A tap that pauses also produces a click a moment later, which would land
    // on the freshly shown overlay and resume at once; ignore that one.
    let overlayShownAt = 0;
    const showOverlay = () => { overlay.classList.remove("hidden"); overlayShownAt = performance.now(); };
    const hideOverlay = () => overlay.classList.add("hidden");

    // ── Touch play: no pointer lock — "locked" just means the game has input.
    const startTouchPlay = () => {
      hideOverlay();
      this.inputManager.setLocked(true);
      this.touchControls.setVisible(true);
    };
    const pauseTouchPlay = () => {
      this.inputManager.setLocked(false);
      this.touchControls.setVisible(false);
      showOverlay();
    };
    this.touchControls = new TouchControls(canvas, this.inputManager, this.hud, pauseTouchPlay);

    // Fullscreen + landscape: browsers only allow it from a tap, so try on
    // taps while playing. Leaving fullscreen (back gesture, the HUD button)
    // stops the auto retry until the player resumes or taps the button.
    let wantFullscreen = true;
    const goFullscreen = () => { wantFullscreen = true; void enterFullscreen(); };
    onFullscreenChange(() => {
      if (!isFullscreen()) wantFullscreen = false;
      this.touchControls.syncFullscreen();
      engine.resize();
    });
    const autoFullscreen = () => {
      if (wantFullscreen && inputMode.isTouch && this.inputManager.locked && !isFullscreen()) void enterFullscreen();
    };
    document.addEventListener("pointerup", autoFullscreen, true);
    document.addEventListener("touchend", autoFullscreen, true);
    this.touchControls.onToggleFullscreen = () => {
      if (isFullscreen()) { wantFullscreen = false; exitFullscreen(); }
      else goFullscreen();
    };

    const requestLock = () => {
      if (inputMode.isTouch) { goFullscreen(); startTouchPlay(); return; }
      if (document.pointerLockElement === (canvas as unknown as Element)) return;
      if (!document.hasFocus()) return;
      canvas.focus();
      // Request pointer lock with unadjustedMovement to suppress the browser
      // notification banner in Chrome/Edge (no-op in Firefox, still works)
      const lockOpts = { unadjustedMovement: true };
      (canvas as any).requestPointerLock(lockOpts as any)
        ?? canvas.requestPointerLock();
    };
    // Overlay click now only re-locks (game already running — user pressed Escape)
    overlay.addEventListener("click", () => {
      if (performance.now() - overlayShownAt < 450) return;
      audio.init();
      requestLock();
    });
    canvas.addEventListener("click", () => {
      audio.init();
      if (inputMode.isTouch) { goFullscreen(); return; } // already playing
      requestLock();
    });

    // Pause menu (touch): rearrange the on-screen controls
    document.getElementById("btnMoveControls")?.addEventListener("click", (e) => {
      e.stopPropagation();
      hideOverlay();
      this.touchControls.startEditing(() => startTouchPlay());
    });

    // Touch devices start playing straight away; there is no pointer to lock.
    if (inputMode.isTouch) startTouchPlay();

    // Live switch between touch and keyboard/mouse (e.g. a Bluetooth keyboard)
    inputMode.onChange((kind) => {
      const playing = this.inputManager.locked;
      if (kind === "touch") {
        if (document.pointerLockElement) document.exitPointerLock();
        if (playing || overlay.classList.contains("hidden")) startTouchPlay();
      } else {
        this.touchControls.setVisible(false);
        if (playing && !document.pointerLockElement) {
          // Keyboard/mouse needs pointer lock — ask for a click to resume
          this.inputManager.setLocked(false);
          showOverlay();
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !this.inputManager.locked) {
        e.preventDefault();
        requestLock();
      }
      // M = full map (hold to show)
      if (e.code === "KeyM") this.hud.minimap.setFullMap(true);
      if (e.code === "Tab") {
        e.preventDefault();
        if (!this.hud.scoreboard.visible) this.hud.scoreboard.show();
      }
      // B = buy menu (round mode only)
      if (e.code === "KeyB" && this.hud.roundPhase === 1) {
        this.hud.buyMenu.toggle();
      }
    });
    document.addEventListener("keyup", (e) => {
      if (e.code === "Tab") this.hud.scoreboard.hide();
      if (e.code === "KeyM") this.hud.minimap.setFullMap(false);
    });

    document.addEventListener("pointerlockchange", () => {
      if (inputMode.isTouch) return; // touch play doesn't use pointer lock
      const locked = document.pointerLockElement === (canvas as unknown as Element);
      this.inputManager.setLocked(locked);
      // Only show the overlay if lock was lost via Escape (document still has focus).
      // When the user switches tabs/windows, pointer lock releases but we don't
      // show the overlay — the game just unpauses on the next click.
      if (!locked && document.hasFocus()) {
        overlay.classList.remove("hidden");
      } else if (locked) {
        overlay.classList.add("hidden");
      }
    });
    document.addEventListener("pointerlockerror", () => {
      console.warn("Pointer lock failed — try clicking the canvas directly");
    });

    // Run one physics step per render frame using actual frameDt.
    // Accumulator approach caused 0-step frames (camera freezes) when
    // frameDt < FIXED_DT, producing visible stutter.
    // Network sends are throttled separately at 20Hz.
    let netAccum = 0;
    const NET_INTERVAL = 1 / 20; // send inputs to server at 20 Hz
    const autoQuality = new AutoQuality();

    engine.runRenderLoop(() => {
      autoQuality.tick(engine.getDeltaTime());
      const frameDt = Math.min(engine.getDeltaTime() / 1000, 0.05); // cap at 50ms
      this.network.interpolateRemotePlayers(frameDt);
      this.hud.update();
      this.touchControls.update();
      this.localPlayer.updateAirborne(frameDt);
      if (this.killCam.isActive()) this.killCam.tick(frameDt);

      if (this.inputManager.locked) {
        this.inputManager.consumeMouseDelta();
        this.clientTick++;
        const snapshot = this.inputManager.getSnapshot(this.seq++, this.clientTick, frameDt);
        this.localPlayer.applyInput(snapshot);
        this.weaponController.tick(snapshot);

        // Throttle network sends to 20 Hz
        netAccum += frameDt;
        if (netAccum >= NET_INTERVAL) {
          netAccum -= NET_INTERVAL;
          this.network.sendInput(snapshot);
        }

        const moving = (Math.abs(snapshot.moveX) + Math.abs(snapshot.moveZ)) > 0;
        audio.tickFootstep(moving, snapshot.sprint, frameDt);
      }

      scene.render();
    });

    window.addEventListener("resize", () => engine.resize());
    // iOS Safari: toolbars sliding in/out change the visual viewport, not always the window
    window.visualViewport?.addEventListener("resize", () => engine.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => engine.resize(), 250));
  }
}
