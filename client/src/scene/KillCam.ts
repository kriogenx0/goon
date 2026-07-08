/**
 * KillCam — when the local player is killed, briefly shows the killer's
 * perspective for 3 seconds then fades back to respawn/spectator.
 */

import { Scene, Vector3 } from "@babylonjs/core";
import { AdvancedDynamicTexture, Rectangle, TextBlock, Control } from "@babylonjs/gui";
import { LocalPlayer } from "../entities/LocalPlayer";
import { audio } from "../scene/AudioEngine";

export class KillCam {
  private panel: Rectangle;
  private killedByText: TextBlock;
  private timerText: TextBlock;
  private active = false;
  private elapsed = 0;
  private readonly DURATION = 3.5; // seconds

  constructor(
    private adt: AdvancedDynamicTexture,
    private localPlayer: LocalPlayer,
  ) {
    this.panel = new Rectangle("killCamPanel");
    this.panel.width = "340px"; this.panel.height = "80px";
    this.panel.background = "rgba(180,30,30,0.78)";
    this.panel.color = "rgba(255,100,100,0.5)";
    this.panel.cornerRadius = 6; this.panel.thickness = 1.5;
    this.panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.panel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.panel.top = "-80px"; // slightly above centre
    this.panel.isVisible = false;
    adt.addControl(this.panel);

    this.killedByText = new TextBlock("killedBy", "");
    this.killedByText.color = "white"; this.killedByText.fontSize = 20;
    this.killedByText.fontFamily = "monospace"; this.killedByText.fontWeight = "bold";
    this.killedByText.height = "30px";
    this.killedByText.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.killedByText.paddingTop = "10px";
    this.panel.addControl(this.killedByText);

    this.timerText = new TextBlock("killCamTimer", "");
    this.timerText.color = "rgba(255,200,200,0.8)"; this.timerText.fontSize = 13;
    this.timerText.fontFamily = "monospace"; this.timerText.height = "20px";
    this.timerText.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.timerText.paddingBottom = "8px";
    this.panel.addControl(this.timerText);
  }

  /** Called when the local player is killed. Show their killer's perspective. */
  activate(
    killerName: string,
    killerX: number, killerY: number, killerZ: number,
    killerYaw: number,
  ) {
    this.active = true;
    this.elapsed = 0;
    this.panel.isVisible = true;
    this.killedByText.text = `💀 Killed by ${killerName}`;

    // Move camera to killer position so player can see who killed them
    this.localPlayer.camera.position.set(killerX, killerY + 1.6, killerZ);
    this.localPlayer.camera.rotation.y = killerYaw;
    this.localPlayer.camera.rotation.x = 0;
  }

  /** Call from render loop. Returns true when kill cam finishes. */
  tick(dt: number): boolean {
    if (!this.active) return false;
    this.elapsed += dt;
    const remaining = Math.max(0, this.DURATION - this.elapsed);
    this.timerText.text = remaining > 0
      ? `Respawning in ${remaining.toFixed(1)}s…`
      : "Respawning…";
    if (this.elapsed >= this.DURATION) {
      this.active = false;
      this.panel.isVisible = false;
      return true; // signal: kill cam done
    }
    return false;
  }

  isActive() { return this.active; }
}
