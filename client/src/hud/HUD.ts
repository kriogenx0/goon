import { Engine, Scene } from "@babylonjs/core";
import { AdvancedDynamicTexture, TextBlock, Rectangle, Control, StackPanel } from "@babylonjs/gui";
import { LocalPlayer } from "../entities/LocalPlayer";
import { WEAPONS, AMMO_TYPES } from "goon-shared";
import { Minimap } from "./Minimap";
import { WeaponSlotsUI } from "./WeaponSlotsUI";
import { Scoreboard, PlayerRow } from "./Scoreboard";
import { BuyMenu } from "./BuyMenu";
import { RoundHUD } from "./RoundHUD";
import { BRHUD } from "./BRHUD";

interface KillFeedEntry { killer: string; victim: string; weapon: string; time: number }

export interface MagazineEntry {
  weaponType: string;
  currentBullets: number;
  capacity: number;
  isEquipped: boolean;
}

// Accent colour per ammo-type category
const AMMO_COLORS: Record<string, string> = {
  "9mm":       "#ddd",  "45acp":   "#cdb",  "50ae":  "#fa8",
  "44mag":     "#fc6",  "556nato": "#8df",  "762x39":"#f96",
  "762x51":    "#f86",  "3006":    "#fd8",  "338lapua":"#d6f",
  "50bmg":     "#f44",  "12gauge": "#ec8",  "musketball":"#ba9",
  "grenade":   "#fa4",  "rocket":  "#f84",  "trip":  "#ff4",
  "plasma":    "#4df",  "rail":    "#6ef",  "laser": "#f44",
  "quark":     "#a8f",  "antimatter":"#f6f",
};

export class HUD {
  private adt: AdvancedDynamicTexture;

  private ammoText!: TextBlock;
  private weaponName!: TextBlock;
  private loadBarFill!: Rectangle;
  private pickupPrompt!: TextBlock;
  private hitMarker!: Rectangle;
  private armorBar!: Rectangle;
  private armorText!: TextBlock;
  private crosshairContainer!: Rectangle;
  minimap!: Minimap;
  weaponSlots!: WeaponSlotsUI;
  scoreboard!: Scoreboard;
  buyMenu!: BuyMenu;
  roundHUD!: RoundHUD;
  brHud!: BRHUD;
  gameMode = "br";
  // Round state (synced from server)
  roundPhase = 0; roundNumber = 0; tScore = 0; ctScore = 0;
  maxRounds = 15; roundTimer = 0; buyTimer = 0; money = 800;
  roundWinner = ""; roundEndReason = "";
  armor = 0;
  private looseText!: TextBlock;

  private magInventoryPanel!: StackPanel;
  private ammoPanel!: StackPanel;
  private brPanel!: StackPanel;
  private magRows: Array<{ row: Rectangle; fill: Rectangle; label: TextBlock }> = [];

  private healthText!: TextBlock;
  private healthBar!: Rectangle;

  private aliveCountText!: TextBlock;
  private matchTimerText!: TextBlock;
  private phaseText!: TextBlock;
  private killsText!: TextBlock;
  private placementText!: TextBlock;
  private zoneWarning!: TextBlock;
  private dmTimerText!: TextBlock;
  private gameModeLabel!: TextBlock;

  private killFeedPanel!: StackPanel;
  private killFeedEntries: Array<{ block: TextBlock; time: number }> = [];

  // Public state (set by NetworkManager)
  equippedBullets = 0;
  equippedCapacity = 0;
  looseBullets = 0;
  loadProgress = 0;
  isLoading = false;
  isInsideZone = true;
  magazines: MagazineEntry[] = [];
  aliveCount = 0;
  nearbyPickupLabel = "";
  sprintHideCrosshair = false;
  matchTimeRemaining = 0;
  phase = 0;
  kills = 0;
  placement = 0;

  constructor(engine: Engine, scene: Scene, private player: LocalPlayer) {
    this.adt = AdvancedDynamicTexture.CreateFullscreenUI("HUD", true, scene);
    this.buildCrosshair();
    this.buildAmmoPanel();
    this.buildMagInventory();
    this.buildHealthPanel();
    this.buildBRPanel();
    this.buildKillFeed();
    this.buildZoneWarning();
    this.buildPickupPrompt();
    this.buildPowerupDisplay();
    this.minimap    = new Minimap(this.adt);
    this.weaponSlots = new WeaponSlotsUI(this.adt);
    this.scoreboard  = new Scoreboard(this.adt);
    this.buyMenu     = new BuyMenu(this.adt);
    this.roundHUD    = new RoundHUD(this.adt);
    this.brHud       = new BRHUD(this.adt);
  }

  private buildCrosshair() {
    // Wrap bars in a container so we can hide all at once during sprint
    this.crosshairContainer = new Rectangle("xhairWrap");
    this.crosshairContainer.width = "30px"; this.crosshairContainer.height = "30px";
    this.crosshairContainer.color = "transparent"; this.crosshairContainer.background = "transparent";
    this.crosshairContainer.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.crosshairContainer.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.adt.addControl(this.crosshairContainer);

    const bar = (w: number, h: number) => {
      const r = new Rectangle();
      r.width = `${w}px`; r.height = `${h}px`;
      r.background = "rgba(255,255,255,0.85)"; r.color = "transparent";
      r.cornerRadius = 1;
      r.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
      r.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
      this.crosshairContainer.addControl(r); return r;
    };
    bar(2, 14); bar(14, 2);
    const dot = new Rectangle();
    dot.width = "3px"; dot.height = "3px";
    dot.background = "rgba(255,255,255,0.7)"; dot.color = "transparent"; dot.cornerRadius = 2;
    dot.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    dot.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.crosshairContainer.addControl(dot);

    // Hit marker — red X flash when a shot connects
    this.hitMarker = new Rectangle("hitMarker");
    this.hitMarker.width = "22px"; this.hitMarker.height = "22px";
    this.hitMarker.background = "transparent"; this.hitMarker.color = "transparent";
    this.hitMarker.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.hitMarker.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.hitMarker.isVisible = false;
    this.adt.addControl(this.hitMarker);
    // Two diagonal bars forming an X
    for (const angle of [45, -45]) {
      const bar2 = new Rectangle();
      bar2.width = "2px"; bar2.height = "16px";
      bar2.background = "#ff3333"; bar2.color = "transparent";
      bar2.rotation = angle * Math.PI / 180;
      this.hitMarker.addControl(bar2);
    }
  }

  showHitMarker() {
    this.hitMarker.isVisible = true;
    setTimeout(() => { this.hitMarker.isVisible = false; }, 150);
  }

  showGameOver(title = "GAME OVER", subtitle = "", titleColor = "#e33") {
    const banner = document.createElement("div");
    Object.assign(banner.style, {
      position:   "fixed", inset: "0",
      display:    "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      background: "rgba(0,0,0,0.70)",
      color: "#fff", fontFamily: "monospace",
      zIndex: "50", cursor: "pointer",
    });
    banner.innerHTML = `
      <div style="font-size:64px;letter-spacing:12px;color:${titleColor};margin-bottom:16px">${title}</div>
      ${subtitle ? `<div style="font-size:22px;color:#ddd;margin-bottom:18px">${subtitle}</div>` : ""}
      <div style="font-size:18px;color:#aaa">Click or press Escape to dismiss</div>
    `;

    const dismiss = () => {
      banner.remove();
      document.removeEventListener("keydown", onKey);
      // Navigate back to main menu (strip ?mode= param)
      window.location.href = window.location.pathname;
    };
    const onKey = (e: KeyboardEvent) => { if (e.code === "Escape") dismiss(); };

    banner.addEventListener("click", dismiss);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(banner);
  }

  /** Flash a red directional indicator at the edge of the screen showing where the shot came from.
   *  relAngle: 0 = front, PI/2 = right, PI = back, 3PI/2 = left */
  showDirectionalHit(relAngle: number) {
    // Use an absolutely-positioned DOM element for the flash (no Babylon texture overhead)
    const el = document.createElement("div");
    const size = 120;
    // Map angle to screen edge position
    // We draw a gradient arc on a fixed-position canvas
    const cvs = document.createElement("canvas");
    cvs.width  = window.innerWidth;
    cvs.height = window.innerHeight;
    Object.assign(cvs.style, {
      position: "fixed", inset: "0", pointerEvents: "none", zIndex: "15",
    });
    const ctx2 = cvs.getContext("2d")!;
    const cx = cvs.width / 2, cy = cvs.height / 2;
    const r = Math.max(cx, cy) * 1.1;
    // relAngle: canvas "up" = front (0), clockwise. Canvas angle for "front" = -PI/2.
    const canvasAngle = relAngle - Math.PI / 2;
    const spread = Math.PI / 3; // 60° arc
    const grad = ctx2.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    grad.addColorStop(0, "rgba(200,0,0,0)");
    grad.addColorStop(1, "rgba(200,0,0,0.50)");
    ctx2.fillStyle = grad;
    ctx2.beginPath();
    ctx2.moveTo(cx, cy);
    ctx2.arc(cx, cy, r, canvasAngle - spread / 2, canvasAngle + spread / 2);
    ctx2.closePath();
    ctx2.fill();
    document.body.appendChild(cvs);
    setTimeout(() => { document.body.removeChild(cvs); }, 350);
  }

  private buildAmmoPanel() {
    const panel = new StackPanel();
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    panel.width = "220px";
    panel.paddingRight  = "20px";
    panel.paddingBottom = "20px";
    this.adt.addControl(panel);
    this.ammoPanel = panel;

    this.weaponName = new TextBlock("weaponName", "");
    this.weaponName.color = "#999"; this.weaponName.fontSize = 12; this.weaponName.height = "17px";
    this.weaponName.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.weaponName);

    this.ammoText = new TextBlock("ammo", "—");
    this.ammoText.color = "white"; this.ammoText.fontSize = 32;
    this.ammoText.fontFamily = "monospace"; this.ammoText.height = "40px";
    this.ammoText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.ammoText);

    this.looseText = new TextBlock("loose", "");
    this.looseText.color = "#888"; this.looseText.fontSize = 12; this.looseText.height = "17px";
    this.looseText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.looseText);

    // F-key bullet load bar
    const barBg = new Rectangle("loadBg");
    barBg.width = "120px"; barBg.height = "5px";
    barBg.background = "#222"; barBg.color = "transparent";
    barBg.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(barBg);

    this.loadBarFill = new Rectangle("loadFill");
    this.loadBarFill.width = "0px"; this.loadBarFill.height = "5px";
    this.loadBarFill.background = "#3af"; this.loadBarFill.color = "transparent";
    this.loadBarFill.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    barBg.addControl(this.loadBarFill);
  }

  /**
   * Touch layout: the thumb buttons own the bottom-right corner and the
   * utility buttons the top-right, so move ammo above the weapon slots,
   * drop the BR counter below the utility row, and hide the mag list.
   */
  setTouchLayout(on: boolean) {
    const p = this.ammoPanel;
    p.horizontalAlignment = on ? Control.HORIZONTAL_ALIGNMENT_CENTER : Control.HORIZONTAL_ALIGNMENT_RIGHT;
    p.paddingRight  = on ? "0px" : "20px";
    p.paddingBottom = on ? "80px" : "20px";
    const align = on ? Control.HORIZONTAL_ALIGNMENT_CENTER : Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.weaponName.textHorizontalAlignment = align;
    this.ammoText.textHorizontalAlignment = align;
    this.looseText.textHorizontalAlignment = align;
    this.ammoText.fontSize = on ? 24 : 32;
    this.ammoText.height = on ? "30px" : "40px";
    this.brPanel.paddingTop = on ? "64px" : "16px";
    this.magInventoryPanel.isVisible = !on;
  }

  /** Magazine inventory: shows all carried mags with bullet fill bars. */
  private buildMagInventory() {
    this.magInventoryPanel = new StackPanel("magInventory");
    this.magInventoryPanel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.magInventoryPanel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.magInventoryPanel.width = "220px";
    this.magInventoryPanel.paddingRight  = "20px";
    this.magInventoryPanel.paddingBottom = "130px";
    this.adt.addControl(this.magInventoryPanel);
  }

  private syncMagRows(mags: MagazineEntry[]) {
    // Remove old rows
    while (this.magRows.length > 0) {
      const r = this.magRows.pop()!;
      this.magInventoryPanel.removeControl(r.row);
    }

    // Add rows from bottom to top (most-full first)
    const sorted = [...mags].sort((a, b) => b.currentBullets - a.currentBullets);

    for (const mag of sorted) {
      const row = new Rectangle(`magRow_${mag.weaponType}`);
      row.width = "200px"; row.height = "14px";
      row.background = mag.isEquipped ? "rgba(255,220,100,0.12)" : "rgba(255,255,255,0.06)";
      row.color = "transparent"; row.cornerRadius = 2;
      row.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;

      const fillPct = mag.capacity > 0 ? mag.currentBullets / mag.capacity : 0;
      const accentCol = AMMO_COLORS[mag.weaponType] ?? "#aaa";

      // Background fill bar
      const fill = new Rectangle(`magFill_${mag.weaponType}`);
      fill.width  = `${Math.round(fillPct * 200)}px`;
      fill.height = "14px";
      fill.background = mag.isEquipped
        ? `rgba(255,220,80,0.25)`
        : `rgba(100,160,255,0.18)`;
      fill.color = "transparent";
      fill.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      row.addControl(fill);

      // Label: weapon type + count
      const weapDef = WEAPONS.find(w => w.ammoType === mag.weaponType);
      const shortName = weapDef ? weapDef.displayName.substring(0, 12) : mag.weaponType;
      const label = new TextBlock(`magLabel_${mag.weaponType}`,
        `${mag.isEquipped ? "▶ " : "   "}${shortName.padEnd(13)}${mag.currentBullets}/${mag.capacity}`
      );
      label.color = mag.isEquipped ? "#ffd" : accentCol;
      label.fontSize = 11;
      label.fontFamily = "monospace";
      label.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      label.paddingLeft = "4px";
      row.addControl(label);

      this.magInventoryPanel.addControl(row);
      this.magRows.push({ row, fill, label });
    }
  }

  private buildHealthPanel() {
    const panel = new StackPanel();
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    panel.width = "180px";
    panel.paddingLeft   = "20px";
    panel.paddingBottom = "20px";
    this.adt.addControl(panel);

    this.healthText = new TextBlock("health", "100");
    this.healthText.color = "#e44"; this.healthText.fontSize = 32;
    this.healthText.fontFamily = "monospace"; this.healthText.height = "40px";
    this.healthText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(this.healthText);

    const barBg = new Rectangle("hpBg");
    barBg.width = "140px"; barBg.height = "5px";
    barBg.background = "#333"; barBg.color = "transparent";
    barBg.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(barBg);

    this.healthBar = new Rectangle("hpBar");
    this.healthBar.width = "140px"; this.healthBar.height = "5px";
    this.healthBar.background = "#e33"; this.healthBar.color = "transparent";
    this.healthBar.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    barBg.addControl(this.healthBar);

    // Armor bar (blue, shown below health when armor > 0)
    const armorBg = new Rectangle("armorBg");
    armorBg.width = "140px"; armorBg.height = "4px";
    armorBg.background = "#223"; armorBg.color = "transparent";
    armorBg.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(armorBg);

    this.armorBar = new Rectangle("armorBar");
    this.armorBar.width = "0px"; this.armorBar.height = "4px";
    this.armorBar.background = "#48f"; this.armorBar.color = "transparent";
    this.armorBar.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    armorBg.addControl(this.armorBar);

    this.armorText = new TextBlock("armorText", "");
    this.armorText.color = "#88f"; this.armorText.fontSize = 11; this.armorText.height = "16px";
    this.armorText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(this.armorText);

    this.killsText = new TextBlock("kills", "");
    this.killsText.color = "#ffd"; this.killsText.fontSize = 12; this.killsText.height = "18px";
    this.killsText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(this.killsText);
  }

  private buildBRPanel() {
    const panel = new StackPanel();
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    panel.width = "200px";
    panel.paddingRight = "16px"; panel.paddingTop = "16px";
    this.adt.addControl(panel);
    this.brPanel = panel;

    this.aliveCountText = new TextBlock("alive", "");
    this.aliveCountText.color = "white"; this.aliveCountText.fontSize = 18;
    this.aliveCountText.fontFamily = "monospace"; this.aliveCountText.height = "26px";
    this.aliveCountText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.aliveCountText);

    this.matchTimerText = new TextBlock("timer", "");
    this.matchTimerText.color = "#ffd"; this.matchTimerText.fontSize = 14;
    this.matchTimerText.fontFamily = "monospace"; this.matchTimerText.height = "20px";
    this.matchTimerText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.matchTimerText);

    this.phaseText = new TextBlock("phase", "");
    this.phaseText.color = "#aaa"; this.phaseText.fontSize = 12; this.phaseText.height = "18px";
    this.phaseText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.addControl(this.phaseText);

    this.placementText = new TextBlock("placement", "");
    this.placementText.color = "#ffd700"; this.placementText.fontSize = 22; this.placementText.height = "30px";
    this.placementText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.placementText.isVisible = false;
    panel.addControl(this.placementText);

    // Top-center timer for DM/TDM modes
    const centerPanel = new StackPanel("centerTimerPanel");
    centerPanel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    centerPanel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    centerPanel.width = "200px";
    centerPanel.paddingTop = "12px";
    this.adt.addControl(centerPanel);

    this.dmTimerText = new TextBlock("dmTimer", "");
    this.dmTimerText.color = "white";
    this.dmTimerText.fontSize = 28;
    this.dmTimerText.fontFamily = "monospace";
    this.dmTimerText.height = "36px";
    this.dmTimerText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.dmTimerText.isVisible = false;
    centerPanel.addControl(this.dmTimerText);

    this.gameModeLabel = new TextBlock("gameModeLabel", "");
    this.gameModeLabel.color = "rgba(200,200,200,0.55)";
    this.gameModeLabel.fontSize = 12;
    this.gameModeLabel.fontFamily = "monospace";
    this.gameModeLabel.height = "16px";
    this.gameModeLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    centerPanel.addControl(this.gameModeLabel);
  }

  private buildKillFeed() {
    this.killFeedPanel = new StackPanel("killFeed");
    this.killFeedPanel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.killFeedPanel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    this.killFeedPanel.width = "280px";
    this.killFeedPanel.paddingRight = "16px"; this.killFeedPanel.paddingTop = "100px";
    this.killFeedPanel.isHitTestVisible = false;
    this.adt.addControl(this.killFeedPanel);
  }

  private buildZoneWarning() {
    this.zoneWarning = new TextBlock("zoneWarning", "⚠ OUTSIDE SAFE ZONE");
    this.zoneWarning.color = "#ff4444"; this.zoneWarning.fontSize = 18;
    this.zoneWarning.fontFamily = "monospace";
    this.zoneWarning.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.zoneWarning.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    this.zoneWarning.paddingTop = "120px";
    this.zoneWarning.isVisible = false;
    this.adt.addControl(this.zoneWarning);
  }

  addKillFeedEntry(killer: string, victim: string, weapon: string) {
    const txt = new TextBlock(`kf_${Date.now()}`, `${killer} [${weapon}] ${victim}`);
    txt.color = "rgba(255,255,220,0.9)"; txt.fontSize = 13; txt.height = "18px";
    txt.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.killFeedPanel.addControl(txt);
    this.killFeedEntries.push({ block: txt, time: Date.now() });
    while (this.killFeedEntries.length > 5) {
      const old = this.killFeedEntries.shift()!;
      this.killFeedPanel.removeControl(old.block);
    }
  }

  setLoadProgress(progress: number, loading: boolean) {
    this.loadProgress = Math.max(0, Math.min(1, progress));
    this.isLoading = loading;
  }

  private buildPickupPrompt() {
    // Small icon + text just below the crosshair — shown when near a pickup
    this.pickupPrompt = new TextBlock("pickupPrompt", "");
    this.pickupPrompt.color = "rgba(255,255,255,0.92)";
    this.pickupPrompt.fontSize = 16;
    this.pickupPrompt.fontFamily = "monospace";
    this.pickupPrompt.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.pickupPrompt.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.pickupPrompt.top = "52px"; // below crosshair
    this.pickupPrompt.isVisible = false;
    this.pickupPrompt.shadowColor = "rgba(0,0,0,0.8)";
    this.pickupPrompt.shadowOffsetX = 1;
    this.pickupPrompt.shadowOffsetY = 1;
    this.adt.addControl(this.pickupPrompt);
  }

  private powerupEl!: HTMLDivElement;

  private buildPowerupDisplay() {
    this.powerupEl = document.createElement("div");
    Object.assign(this.powerupEl.style, {
      position: "fixed", left: "12px", bottom: "96px",
      display: "flex", flexDirection: "column", gap: "4px",
      fontFamily: "monospace", fontSize: "13px",
      pointerEvents: "none", zIndex: "6",
    });
    document.body.appendChild(this.powerupEl);
  }

  private updatePowerupDisplay() {
    const items: string[] = [];
    if (this.player.powerupSprintSecs > 0) {
      const s = Math.ceil(this.player.powerupSprintSecs);
      items.push(`<div style="background:rgba(0,180,255,0.7);padding:3px 8px;border-radius:4px;color:#fff">⚡ DOUBLE SPRINT ${s}s</div>`);
    }
    if (this.player.powerupFireRateSecs > 0) {
      const s = Math.ceil(this.player.powerupFireRateSecs);
      items.push(`<div style="background:rgba(255,120,0,0.7);padding:3px 8px;border-radius:4px;color:#fff">🔥 RAPID FIRE ${s}s</div>`);
    }
    if (this.player.powerupJumpSecs > 0) {
      const s = Math.ceil(this.player.powerupJumpSecs);
      items.push(`<div style="background:rgba(180,0,255,0.7);padding:3px 8px;border-radius:4px;color:#fff">🚀 SUPER JUMP ${s}s</div>`);
    }
    this.powerupEl.innerHTML = items.join("");
  }

  update() {
    this.brHud.update();
    const def = WEAPONS.find(w => w.id === this.player.activeWeaponSlot);

    // Ammo display
    if (def && def.category === "melee") {
      this.weaponName.text = def.displayName.toUpperCase();
      this.ammoText.text   = "∞"; // ∞
      this.ammoText.color  = "white";
      this.looseText.text  = "";
    } else if (def && this.equippedCapacity > 0) {
      this.weaponName.text = def.displayName.toUpperCase();
      this.ammoText.text   = `${this.equippedBullets} / ${this.equippedCapacity}`;
      this.ammoText.color  = this.equippedBullets === 0 ? "#f55" : this.equippedBullets < 5 ? "#fa3" : "white";
      this.looseText.text  = this.looseBullets > 0
        ? `${this.looseBullets} loose rounds  · Hold F to load`
        : "no loose ammo";
    } else {
      this.weaponName.text = "unarmed";
      this.ammoText.text   = "—";
      this.looseText.text  = "find a weapon";
    }

    const fillPx = Math.round(this.loadProgress * 120);
    this.loadBarFill.width     = `${fillPx}px`;
    this.loadBarFill.background = this.isLoading ? "#3af" : "#1a3a5a";

    // Magazine inventory panel
    this.syncMagRows(this.magazines);

    // Health
    this.healthText.text = `${this.player.health}`;
    const hpPct = this.player.health / 100;
    this.healthText.color = hpPct <= 0.3 ? "#f44" : hpPct <= 0.6 ? "#fa3" : "#e44";
    this.healthBar.width  = `${Math.round(140 * hpPct)}px`;
    this.healthBar.background = hpPct <= 0.3 ? "#f33" : hpPct <= 0.6 ? "#fa3" : "#e44";

    // Armor
    const armorPct = Math.min(1, this.armor / 100);
    this.armorBar.width = `${Math.round(140 * armorPct)}px`;
    if (this.armor > 0) {
      this.armorText.text = `🛡 ${this.armor}`;
      this.armorText.isVisible = true;
    } else {
      this.armorText.isVisible = false;
    }

    this.killsText.text = this.kills > 0 ? `${this.kills} kill${this.kills !== 1 ? "s" : ""}` : "";

    // BR panel
    if (this.aliveCount > 0) this.aliveCountText.text = `★ ${this.aliveCount} alive`;
    if (this.matchTimeRemaining > 0) {
      const m = Math.floor(this.matchTimeRemaining / 60);
      const s = this.matchTimeRemaining % 60;
      this.matchTimerText.text = `${m}:${String(s).padStart(2, "0")}`;
    }
    if (this.gameMode === "dm" || this.gameMode === "tdm") {
      const m = Math.floor(this.matchTimeRemaining / 60);
      const s = Math.floor(this.matchTimeRemaining % 60);
      const timeStr = `${m}:${String(s).padStart(2, "0")}`;
      this.dmTimerText.text = timeStr;
      this.dmTimerText.isVisible = true;
      // Color red when under 30 seconds
      this.dmTimerText.color = this.matchTimeRemaining < 30 ? "#ff4444" : "white";
    } else {
      this.dmTimerText.isVisible = false;
    }
    const modeLabels: Record<string, string> = {
      dm: "DEATHMATCH", tdm: "TEAM DEATHMATCH", br: "BATTLE ROYALE",
      squads: "BR SQUADS", range: "SHOOTING RANGE",
    };
    this.gameModeLabel.text = modeLabels[this.gameMode] ?? this.gameMode.toUpperCase();
    this.gameModeLabel.isVisible = true;
    const phaseLabel = (this.gameMode === "br" || this.gameMode === "squads")
      ? (["", "warmup — match starts in", "zone shrinks in", "zone closing", "", ""][this.phase] ?? "")
      : (["", "warmup", "live", "zone", "zone", "game over"][this.phase] ?? "");
    this.phaseText.text = phaseLabel;

    // Placement banner — only show when match is over (phase 4)
    if (this.placement > 0 && this.phase === 4) {
      this.placementText.isVisible = true;
      this.placementText.text = this.placement === 1 ? "LAST ONE STANDING #1" : `#${this.placement}`;
    } else {
      this.placementText.isVisible = false;
    }

    this.zoneWarning.isVisible = !this.isInsideZone;

    // Hide crosshair when sprinting
    this.crosshairContainer.isVisible = !this.sprintHideCrosshair;

    // Pickup proximity prompt
    if (this.nearbyPickupLabel) {
      this.pickupPrompt.isVisible = true;
      this.pickupPrompt.text = `⬤  E — Pick up ${this.nearbyPickupLabel}`;
    } else {
      this.pickupPrompt.isVisible = false;
    }

    // Update minimap
    this.minimap.playerX   = this.player.camera.position.x;
    this.minimap.playerZ   = this.player.camera.position.z;
    this.minimap.playerYaw = this.player.camera.rotation.y;
    this.minimap.update();
    this.updatePowerupDisplay();

    // Sync weapon slot highlight to active weapon
    // Weapon slot UI: active slot determined by player's activeWeaponSlot
    // Clear all slots then repopulate from owned weapons
    for (let i = 0; i < 5; i++) this.weaponSlots.clearSlot(i);
    const usedSlots = new Set<number>();
    let activeSlotIdx = 0;
    for (let wid = 0; wid < 64; wid++) {
      const owned = wid < 32
        ? (this.player.weaponsOwnedLo & (1 << wid)) !== 0
        : (this.player.weaponsOwnedHi & (1 << (wid - 32))) !== 0;
      if (!owned) continue;
      const def = WEAPONS.find(w => w.id === wid);
      if (!def) continue;
      let slotIdx = WeaponSlotsUI.slotForCategory(def.category ?? "");
      if (slotIdx < 0) slotIdx = usedSlots.has(0) ? 1 : 0;
      if (usedSlots.has(slotIdx)) slotIdx = slotIdx === 0 ? 1 : slotIdx;
      usedSlots.add(slotIdx);
      const isActive = wid === this.player.activeWeaponSlot;
      if (isActive) activeSlotIdx = slotIdx;
      const bullets = isActive ? this.equippedBullets : 0;
      const capacity = isActive ? this.equippedCapacity : 0;
      this.weaponSlots.setSlot(slotIdx, def.displayName, bullets, capacity);
    }
    this.weaponSlots.setActive(activeSlotIdx);
    this.weaponSlots.update();
    if (this.gameMode === "round") {
      this.roundHUD.update(
        this.roundPhase, this.roundNumber, this.tScore, this.ctScore,
        this.maxRounds, this.roundTimer, this.buyTimer, this.money,
        this.roundWinner, this.roundEndReason,
      );
    }

    // Expire kill feed
    const now = Date.now();
    this.killFeedEntries = this.killFeedEntries.filter(e => {
      if (now - e.time > 5000) { this.killFeedPanel.removeControl(e.block); return false; }
      return true;
    });
  }
}
