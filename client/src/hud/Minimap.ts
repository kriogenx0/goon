import {
  AdvancedDynamicTexture, Image as GUIImage, Rectangle, Control, TextBlock,
} from "@babylonjs/gui";
import { BUILDINGS, STREETS, WORLD_SIZE, STRUCTURE_BOXES, DIRT_ROADS, POIS } from "goon-shared";

const VIEW_RADIUS = 70;
const HALF_WORLD  = WORLD_SIZE / 2;
const SIZE = 160;
const FM   = 520;

export class Minimap {
  // Small minimap drawn on a real <canvas> element overlaid on the game canvas
  // — no data-URL round trip, no Babylon texture upload, no flash.
  private mmCanvas: HTMLCanvasElement;
  private mmCtx: CanvasRenderingContext2D;

  // Full-map overlay still uses GUIImage (throttled, so data-URL flash is invisible)
  private fmCanvas: HTMLCanvasElement;
  private fmCtx: CanvasRenderingContext2D;
  private fmContainer: Rectangle;
  private fmImage: GUIImage;
  private fmVisible = false;

  private frameCount = 0;

  playerX = 0; playerZ = 0; playerYaw = 0;
  zoneX = 0;   zoneZ = 0;   zoneRadius = 200;
  // Battle royale extras: where the zone is heading, the drop ship's line, crates
  nextZoneX = 0; nextZoneZ = 0; nextZoneRadius = 0;
  flightPath: { x1: number; z1: number; x2: number; z2: number } | null = null;
  supplyDrops: Array<{ x: number; z: number }> = [];
  remotePlayers: Array<{ x: number; z: number; dead?: boolean; ally?: boolean }> = [];

  constructor(adt: AdvancedDynamicTexture) {
    // ── Small minimap — plain DOM canvas (no texture upload, zero flash) ──────
    this.mmCanvas = document.createElement("canvas");
    this.mmCanvas.width  = SIZE;
    this.mmCanvas.height = SIZE;
    this.mmCtx = this.mmCanvas.getContext("2d")!;

    // Position it over the top-left of the game canvas using CSS
    Object.assign(this.mmCanvas.style, {
      position:     "fixed",
      top:          "12px",
      left:         "12px",
      width:        `${SIZE}px`,
      height:       `${SIZE}px`,
      borderRadius: `${SIZE / 2}px`,
      border:       "1.5px solid rgba(255,255,255,0.35)",
      opacity:      "0.85",
      pointerEvents:"none",
      zIndex:       "5",
    });
    document.body.appendChild(this.mmCanvas);

    // No Babylon border ring needed — CSS border handles it above

    // ── Full-map overlay ─────────────────────────────────────────────────────
    this.fmCanvas = document.createElement("canvas");
    this.fmCanvas.width  = FM;
    this.fmCanvas.height = FM;
    this.fmCtx = this.fmCanvas.getContext("2d")!;

    this.fmContainer = new Rectangle("fullMapBg");
    this.fmContainer.width  = `${FM + 24}px`;
    this.fmContainer.height = `${FM + 24}px`;
    this.fmContainer.background = "rgba(0,0,0,0.88)";
    this.fmContainer.color      = "rgba(255,255,255,0.30)";
    this.fmContainer.thickness  = 1.5;
    this.fmContainer.cornerRadius = 6;
    this.fmContainer.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.fmContainer.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.fmContainer.isVisible = false;
    adt.addControl(this.fmContainer);

    this.fmImage = new GUIImage("fullmap_img", "");
    this.fmImage.width  = `${FM}px`;
    this.fmImage.height = `${FM}px`;
    this.fmContainer.addControl(this.fmImage);

    const fmLabel = new TextBlock("fullMapLabel", "HOLD  M  —  FULL MAP");
    fmLabel.color      = "rgba(200,200,200,0.45)";
    fmLabel.fontSize   = 11;
    fmLabel.fontFamily = "monospace";
    fmLabel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    fmLabel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    fmLabel.paddingBottom = "6px";
    this.fmContainer.addControl(fmLabel);
  }

  setFullMap(show: boolean) {
    this.fmVisible = show;
    this.fmContainer.isVisible = show;
    if (show) this.renderFullMap();
  }

  update() {
    this.frameCount++;
    // Small minimap: draw every frame — it's a direct canvas paint, essentially free
    this.renderMinimap();
    // Full map: throttle since it's larger and uses data URL
    if (this.fmVisible && this.frameCount % 4 === 0) this.renderFullMap();
  }

  // ── Small minimap ──────────────────────────────────────────────────────────

  private renderMinimap() {
    const c = this.mmCtx;
    const S = SIZE;

    const toPixel = (wx: number, wz: number): [number, number] => [
      S / 2 + ((wx - this.playerX) / (VIEW_RADIUS * 2)) * S,
      S / 2 - ((wz - this.playerZ) / (VIEW_RADIUS * 2)) * S,
    ];

    c.clearRect(0, 0, S, S);

    // Circular clip
    c.save();
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    c.clip();

    // Background
    c.fillStyle = "rgba(10,16,10,0.92)";
    c.fillRect(0, 0, S, S);

    // Zone ring (BR only)
    if (this.zoneRadius > 0) {
      const [zx, zy] = toPixel(this.zoneX, this.zoneZ);
      const zr = (this.zoneRadius / (VIEW_RADIUS * 2)) * S;
      if (zr < S * 3) {
        c.beginPath(); c.arc(zx, zy, zr, 0, Math.PI * 2);
        c.fillStyle = "rgba(80,160,255,0.05)"; c.fill();
        c.strokeStyle = "rgba(80,180,255,0.65)"; c.lineWidth = 1.5; c.stroke();
      }
    }
    this.drawBROverlays(c, toPixel, S / (VIEW_RADIUS * 2), 1);

    // Subtle grid
    c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 0.5;
    for (let i = 1; i < 6; i++) {
      const p = (i / 6) * S;
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, S); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(S, p); c.stroke();
    }

    // Enemy/ally dots
    for (const rp of this.remotePlayers) {
      const [rx, ry] = toPixel(rp.x, rp.z);
      if (rx < -4 || rx > S + 4 || ry < -4 || ry > S + 4) continue;
      if (rp.dead) {
        c.fillStyle = "rgba(130,130,130,0.65)";
        c.beginPath(); c.arc(rx, ry, 2.5, 0, Math.PI * 2); c.fill();
      } else if (rp.ally) {
        // Team-mate: solid green
        c.fillStyle = "#115511";
        c.beginPath(); c.arc(rx, ry, 4.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#44cc44";
        c.beginPath(); c.arc(rx, ry, 3.2, 0, Math.PI * 2); c.fill();
      } else {
        // Enemy: solid red
        c.fillStyle = "#991111";
        c.beginPath(); c.arc(rx, ry, 4.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#ff3333";
        c.beginPath(); c.arc(rx, ry, 3.2, 0, Math.PI * 2); c.fill();
      }
    }

    // Player arrow
    c.save();
    c.translate(S / 2, S / 2);
    c.rotate(this.playerYaw);
    c.fillStyle = "#22ee66";
    c.strokeStyle = "rgba(0,60,0,0.8)";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -9); c.lineTo(5.5, 7); c.lineTo(0, 4); c.lineTo(-5.5, 7);
    c.closePath(); c.fill(); c.stroke();
    c.restore();

    c.restore(); // remove clip
  }

  // ── Full-map overlay ──────────────────────────────────────────────────────

  private fmBase: HTMLCanvasElement | null = null;

  private renderFullMapBase(S: number, wp: (x: number, z: number) => [number, number]): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = S; canvas.height = S;
    const c = canvas.getContext("2d")!;
    const px = (m: number) => (m / WORLD_SIZE) * S;
    c.fillStyle = "#0c120c";
    c.fillRect(0, 0, S, S);

    // Country roads
    c.strokeStyle = "rgba(92,84,66,1)";
    c.lineCap = "round"; c.lineJoin = "round";
    for (const r of DIRT_ROADS) {
      c.lineWidth = Math.max(2, px(r.width));
      c.beginPath();
      r.points.forEach(([x, z], i) => { const [a, b] = wp(x, z); if (i === 0) c.moveTo(a, b); else c.lineTo(a, b); });
      c.stroke();
    }

    // Streets
    c.fillStyle = "rgba(55,62,55,1)";
    for (const st of STREETS) {
      const len = px(st.length), wid = px(st.width);
      if (st.axis === "z") {
        const [x] = wp(st.pos, 0);
        c.fillRect(x - wid / 2, S / 2 - len / 2, wid, len);
      } else {
        const [, z] = wp(0, st.pos);
        c.fillRect(S / 2 - len / 2, z - wid / 2, len, wid);
      }
    }

    // Buildings and point-of-interest structures (walls, floors, roofs, containers)
    c.fillStyle = "rgba(210,210,200,0.75)";
    for (const b of BUILDINGS) {
      const [x, z] = wp(b.x, b.z);
      c.fillRect(x - px(b.w) / 2, z - px(b.d) / 2, px(b.w), px(b.d));
    }
    c.fillStyle = "rgba(200,196,184,0.45)";
    for (const s of STRUCTURE_BOXES) {
      if (s.mat === "hidden" || s.h < 0.5) continue;
      const [x, z] = wp(s.x, s.z);
      c.fillRect(x - px(s.w) / 2, z - px(s.d) / 2, Math.max(1, px(s.w)), Math.max(1, px(s.d)));
    }

    // Place names
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const p of POIS) {
      const [x, z] = wp(p.x, p.z);
      const inTown = p.radius < 15;
      c.font = inTown ? "bold 10px sans-serif" : "bold 12px sans-serif";
      const y = p.label === "below" ? z + px(p.radius) + 7 : z - px(p.radius) - (inTown ? 7 : 8);
      const label = p.name.toUpperCase();
      c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,0.85)"; c.strokeText(label, x, Math.max(10, y));
      c.fillStyle = p.tier === "high" ? "#ffcf6a" : "#e8e8e0"; c.fillText(label, x, Math.max(10, y));
    }
    return canvas;
  }

  private renderFullMap() {
    const c = this.fmCtx;
    const S = FM;

    const wp = (wx: number, wz: number): [number, number] => [
      Math.round((wx + HALF_WORLD) / WORLD_SIZE * S),
      Math.round((HALF_WORLD - wz) / WORLD_SIZE * S),
    ];

    c.clearRect(0, 0, S, S);
    // Streets, roads, buildings and place names never change: drawn once.
    if (!this.fmBase) this.fmBase = this.renderFullMapBase(S, wp);
    c.drawImage(this.fmBase, 0, 0);

    // Zone ring
    if (this.zoneRadius > 0) {
      const [zx, zy] = wp(this.zoneX, this.zoneZ);
      const zr = (this.zoneRadius / WORLD_SIZE) * S;
      c.beginPath(); c.arc(zx, zy, zr, 0, Math.PI * 2);
      c.fillStyle = "rgba(80,160,255,0.06)"; c.fill();
      c.strokeStyle = "rgba(80,180,255,0.75)"; c.lineWidth = 2; c.stroke();
    }
    this.drawBROverlays(c, wp, S / WORLD_SIZE, 2);

    // Remote players
    for (const rp of this.remotePlayers) {
      const [rx, ry] = wp(rp.x, rp.z);
      if (rp.dead) {
        c.fillStyle = "rgba(150,150,150,0.65)";
        c.beginPath(); c.arc(rx, ry, 3, 0, Math.PI * 2); c.fill();
      } else {
        c.fillStyle = "#991111";
        c.beginPath(); c.arc(rx, ry, 6, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#ff3333";
        c.beginPath(); c.arc(rx, ry, 4, 0, Math.PI * 2); c.fill();
      }
    }

    // Player arrow
    const [lx, ly] = wp(this.playerX, this.playerZ);
    c.save();
    c.translate(lx, ly);
    c.rotate(this.playerYaw);
    c.fillStyle = "#22ee66";
    c.strokeStyle = "rgba(0,60,0,0.8)";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -9); c.lineTo(5.5, 7); c.lineTo(0, 4); c.lineTo(-5.5, 7);
    c.closePath(); c.fill(); c.stroke();
    c.restore();

    // Compass N
    c.fillStyle = "rgba(220,220,220,0.55)";
    c.font = "bold 13px monospace";
    c.textAlign = "center";
    c.fillText("N", S / 2, 16);

    try { this.fmImage.source = this.fmCanvas.toDataURL("image/png"); } catch { /* */ }
  }

  /** Next-zone ring (white), drop ship line (dashed), supply crates (orange). */
  private drawBROverlays(
    c: CanvasRenderingContext2D,
    toPx: (x: number, z: number) => [number, number],
    pxPerMetre: number,
    scale: number,
  ) {
    if (this.nextZoneRadius > 0 && this.zoneRadius > 0 && this.nextZoneRadius < this.zoneRadius - 0.5) {
      const [nx, ny] = toPx(this.nextZoneX, this.nextZoneZ);
      c.beginPath(); c.arc(nx, ny, this.nextZoneRadius * pxPerMetre, 0, Math.PI * 2);
      c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1.2 * scale; c.stroke();
    }
    if (this.flightPath) {
      const [ax, ay] = toPx(this.flightPath.x1, this.flightPath.z1);
      const [bx, by] = toPx(this.flightPath.x2, this.flightPath.z2);
      c.save();
      c.setLineDash([4 * scale, 3 * scale]);
      c.strokeStyle = "rgba(255,230,120,0.9)"; c.lineWidth = 1.5 * scale;
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      c.restore();
    }
    for (const d of this.supplyDrops) {
      const [dx, dy] = toPx(d.x, d.z);
      const r = 3.5 * scale;
      c.fillStyle = "#ff9a1f"; c.strokeStyle = "rgba(0,0,0,0.7)"; c.lineWidth = 1;
      c.fillRect(dx - r, dy - r, r * 2, r * 2); c.strokeRect(dx - r, dy - r, r * 2, r * 2);
    }
  }
}
