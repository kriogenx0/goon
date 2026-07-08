/**
 * AudioEngine — synthesized game audio via Web Audio API.
 * No external sound files required — all sounds are generated procedurally.
 * Spatial audio for remote players via PannerNode.
 */

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private footstepTimer = 0;

  /** Must be called from a user gesture (click/keydown) */
  init() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.7;
    this.masterGain.connect(this.ctx.destination);
  }

  private get ac(): AudioContext {
    if (!this.ctx) this.init();
    return this.ctx!;
  }

  private get mg(): GainNode {
    if (!this.masterGain) this.init();
    return this.masterGain!;
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private noise(durationSec: number, gainVal: number, filterFreq: number, filterType: BiquadFilterType = "lowpass"): void {
    const ac = this.ac;
    const bufLen = ac.sampleRate * durationSec;
    const buf = ac.createBuffer(1, bufLen, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const src = ac.createBufferSource();
    src.buffer = buf;

    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterFreq;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(gainVal, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.mg);
    src.start();
  }

  private tone(freq: number, durationSec: number, gainVal: number, type: OscillatorType = "sine", decay = true): void {
    const ac = this.ac;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    if (decay) osc.frequency.exponentialRampToValueAtTime(freq * 0.3, ac.currentTime + durationSec);

    const gain = ac.createGain();
    gain.gain.setValueAtTime(gainVal, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + durationSec);

    osc.connect(gain);
    gain.connect(this.mg);
    osc.start();
    osc.stop(ac.currentTime + durationSec);
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /** Gunshot — varies by weapon category */
  shoot(category: string) {
    if (!this.ctx) return;
    const ac = this.ac;
    switch (category) {
      case "pistol": {
        this.noise(0.12, 0.6, 2800);
        this.tone(180, 0.08, 0.4, "sawtooth");
        break;
      }
      case "rifle":
      case "smg": {
        this.noise(0.15, 0.8, 2200);
        this.tone(120, 0.10, 0.5, "sawtooth");
        // Mechanical click
        this.noise(0.04, 0.3, 8000, "highpass");
        break;
      }
      case "sniper": {
        this.noise(0.28, 0.9, 1800);
        this.tone(80, 0.25, 0.6, "sawtooth");
        break;
      }
      case "shotgun": {
        this.noise(0.22, 1.0, 2000);
        this.tone(90, 0.18, 0.7, "sawtooth");
        // Multiple pellet pops
        for (let i = 0; i < 5; i++) {
          const g = ac.createGain();
          g.gain.setValueAtTime(0.15, ac.currentTime + i * 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + i * 0.01 + 0.04);
          const n = ac.createBufferSource();
          const buf = ac.createBuffer(1, 400, ac.sampleRate);
          const d = buf.getChannelData(0);
          for (let j = 0; j < 400; j++) d[j] = Math.random() * 2 - 1;
          n.buffer = buf;
          n.connect(g); g.connect(this.mg); n.start(ac.currentTime + i * 0.01);
        }
        break;
      }
      case "scifi": {
        this.tone(800, 0.08, 0.4, "square");
        this.tone(400, 0.12, 0.3, "square");
        break;
      }
      default: {
        this.noise(0.14, 0.7, 2500);
        this.tone(140, 0.09, 0.4, "sawtooth");
      }
    }
  }

  /** Bullet impact on wall/ground */
  bulletImpact() {
    if (!this.ctx) return;
    this.noise(0.07, 0.4, 5000, "highpass");
    this.tone(350, 0.06, 0.2, "triangle");
  }

  /** Bullet hit on a player — higher pitch than wall */
  playerHit() {
    if (!this.ctx) return;
    this.noise(0.06, 0.5, 6000, "highpass");
    this.tone(600, 0.05, 0.3, "sine");
  }

  /** Headshot — distinctive ping */
  headshot() {
    if (!this.ctx) return;
    this.tone(1200, 0.12, 0.5, "sine", false);
    this.tone(800,  0.08, 0.3, "sine", false);
  }

  /** Weapon empty click */
  emptyClick() {
    if (!this.ctx) return;
    this.noise(0.05, 0.25, 9000, "highpass");
  }

  /** Reload — magazine eject + insert */
  reload(durationMs: number) {
    if (!this.ctx) return;
    const ac = this.ac;
    // Magazine drop
    setTimeout(() => {
      this.noise(0.06, 0.3, 4000);
      this.tone(200, 0.06, 0.2, "triangle");
    }, durationMs * 0.3);
    // Magazine insert
    setTimeout(() => {
      this.noise(0.06, 0.35, 3500);
      this.tone(180, 0.05, 0.2, "triangle");
    }, durationMs * 0.7);
    // Slide rack
    setTimeout(() => {
      this.noise(0.04, 0.2, 7000, "highpass");
    }, durationMs * 0.9);
  }

  /** Footstep — call each step with isSprinting */
  footstep(isSprinting: boolean) {
    if (!this.ctx) return;
    const gain = isSprinting ? 0.22 : 0.12;
    const freq = isSprinting ? 280 : 220;
    this.noise(0.06, gain, freq);
    this.tone(freq * 0.4, 0.04, gain * 0.5, "triangle");
  }

  /** Tick footstep based on movement speed — call from render loop */
  tickFootstep(isMoving: boolean, isSprinting: boolean, dt: number) {
    if (!isMoving) { this.footstepTimer = 0; return; }
    const interval = isSprinting ? 0.30 : 0.48;
    this.footstepTimer += dt;
    if (this.footstepTimer >= interval) {
      this.footstep(isSprinting);
      this.footstepTimer = 0;
    }
  }

  /** Pickup sound */
  pickup(kind: "weapon" | "ammo" | "health" | "armor") {
    if (!this.ctx) return;
    switch (kind) {
      case "weapon":  this.tone(440, 0.15, 0.3, "sine", false); this.tone(660, 0.10, 0.2, "sine", false); break;
      case "ammo":    this.tone(330, 0.10, 0.25, "sine", false); break;
      case "health":  this.tone(550, 0.18, 0.3, "sine", false); this.tone(660, 0.12, 0.2, "sine", false); break;
      case "armor":   this.tone(400, 0.12, 0.25, "triangle", false); break;
    }
  }

  /** Zone damage — low rumble */
  zoneDamage() {
    if (!this.ctx) return;
    this.noise(0.15, 0.35, 150, "lowpass");
    this.tone(60, 0.15, 0.2, "sawtooth");
  }

  /** Kill confirmed */
  killConfirmed() {
    if (!this.ctx) return;
    this.tone(880, 0.08, 0.4, "sine", false);
    setTimeout(() => this.tone(1100, 0.08, 0.3, "sine", false), 80);
  }

  setVolume(v: number) {
    if (this.masterGain) this.masterGain.gain.value = Math.max(0, Math.min(1, v));
  }
}

// Singleton
export const audio = new AudioEngine();
