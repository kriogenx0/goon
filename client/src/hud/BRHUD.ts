/**
 * Battle royale HUD layer: big announcements (match start, zone closing,
 * supply drops), the drop-in prompt, and the attachments you're carrying.
 */
import { AdvancedDynamicTexture, TextBlock, Control } from "@babylonjs/gui";
import { ATTACHMENTS, ATTACHMENT_NAMES, DROP_STATE } from "goon-shared";

export class BRHUD {
  private banner: TextBlock;
  private subBanner: TextBlock;
  private dropPrompt: TextBlock;
  private attachmentsText: TextBlock;
  private bannerUntil = 0;

  dropState = 0;
  attachments = 0;

  constructor(adt: AdvancedDynamicTexture) {
    this.banner = new TextBlock("brBanner", "");
    this.banner.color = "#ffd36b";
    this.banner.fontSize = 34;
    this.banner.fontFamily = "monospace";
    this.banner.fontWeight = "bold";
    this.banner.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.banner.top = "150px";
    this.banner.height = "44px";
    this.banner.shadowColor = "rgba(0,0,0,0.9)";
    this.banner.shadowOffsetX = 2; this.banner.shadowOffsetY = 2;
    this.banner.isVisible = false;
    adt.addControl(this.banner);

    this.subBanner = new TextBlock("brSubBanner", "");
    this.subBanner.color = "rgba(255,255,255,0.9)";
    this.subBanner.fontSize = 16;
    this.subBanner.fontFamily = "monospace";
    this.subBanner.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.subBanner.top = "194px";
    this.subBanner.height = "24px";
    this.subBanner.shadowColor = "rgba(0,0,0,0.9)";
    this.subBanner.shadowOffsetX = 1; this.subBanner.shadowOffsetY = 1;
    this.subBanner.isVisible = false;
    adt.addControl(this.subBanner);

    this.dropPrompt = new TextBlock("brDropPrompt", "");
    this.dropPrompt.color = "white";
    this.dropPrompt.fontSize = 20;
    this.dropPrompt.fontFamily = "monospace";
    this.dropPrompt.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.dropPrompt.top = "-170px";
    this.dropPrompt.height = "30px";
    this.dropPrompt.shadowColor = "rgba(0,0,0,0.9)";
    this.dropPrompt.shadowOffsetX = 1; this.dropPrompt.shadowOffsetY = 1;
    this.dropPrompt.isVisible = false;
    adt.addControl(this.dropPrompt);

    this.attachmentsText = new TextBlock("brAttachments", "");
    this.attachmentsText.color = "rgba(180,220,255,0.9)";
    this.attachmentsText.fontSize = 12;
    this.attachmentsText.fontFamily = "monospace";
    this.attachmentsText.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.attachmentsText.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.attachmentsText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.attachmentsText.paddingRight = "24px";
    this.attachmentsText.top = "-118px";
    this.attachmentsText.height = "18px";
    this.attachmentsText.isVisible = false;
    adt.addControl(this.attachmentsText);
  }

  announce(title: string, subtitle = "", durationMs = 4000) {
    this.banner.text = title;
    this.subBanner.text = subtitle;
    this.banner.isVisible = true;
    this.subBanner.isVisible = !!subtitle;
    this.bannerUntil = performance.now() + durationMs;
  }

  update() {
    if (this.banner.isVisible && performance.now() > this.bannerUntil) {
      this.banner.isVisible = false;
      this.subBanner.isVisible = false;
    }

    if (this.dropState === DROP_STATE.IN_SHIP) {
      this.dropPrompt.text = "SPACE — jump out of the drop ship";
      this.dropPrompt.isVisible = true;
    } else if (this.dropState === DROP_STATE.GLIDING) {
      this.dropPrompt.text = "Gliding — WASD to steer, look down to dive";
      this.dropPrompt.isVisible = true;
    } else {
      this.dropPrompt.isVisible = false;
    }

    const owned = ATTACHMENT_NAMES.filter(n => (this.attachments & ATTACHMENTS[n].bit) !== 0);
    this.attachmentsText.isVisible = owned.length > 0;
    this.attachmentsText.text = owned.map(n => ATTACHMENTS[n].displayName).join(" · ");
  }
}
