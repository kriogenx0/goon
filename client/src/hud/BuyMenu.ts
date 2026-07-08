/**
 * BuyMenu — CS-style weapon buy menu shown during buy_time phase.
 * Opened with B key. Shows weapons grouped by category with prices.
 * Sends "buy" message to server on purchase.
 */

import { AdvancedDynamicTexture, Rectangle, TextBlock, Control, StackPanel, Button } from "@babylonjs/gui";
import { WEAPONS, WeaponDef } from "goon-shared";

const PRICES: Record<string, number> = {
  knife:0, glock17:200, colt1911:300, deserteagle:700, sw29:650,
  mp5:1500, ump45:1200, p90:2350, skorpion:1000,
  ak47:2700, m4a1:3100, famas:2050, aug:3300, galil:2000, scarh:3500,
  awp:4750, m24:4500, barrettm82:5000,
  rem870:1800, spas12:1500,
  grenade:300, rocketlauncher:1500,
  plasmagun:3500, railgun:5000, lasergun:2800,
};

const CATEGORIES: Array<{ label: string; cats: string[] }> = [
  { label: "Pistols",   cats: ["pistol"] },
  { label: "SMGs",      cats: ["smg"] },
  { label: "Rifles",    cats: ["rifle"] },
  { label: "Snipers",   cats: ["sniper"] },
  { label: "Shotguns",  cats: ["shotgun"] },
  { label: "Explosives",cats: ["explosive"] },
  { label: "Sci-Fi",   cats: ["scifi"] },
];

export class BuyMenu {
  private container: Rectangle;
  visible = false;
  money = 800;
  onBuy?: (weaponName: string) => void;

  constructor(adt: AdvancedDynamicTexture) {
    this.container = new Rectangle("buyMenu");
    this.container.width = "720px"; this.container.height = "80%";
    this.container.background = "rgba(8,12,18,0.95)";
    this.container.color = "rgba(255,200,60,0.4)";
    this.container.cornerRadius = 6; this.container.thickness = 1.5;
    this.container.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.container.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.container.isVisible = false;
    adt.addControl(this.container);

    const title = new TextBlock("buyTitle", "BUY MENU  [B to close]");
    title.color = "#f0c040"; title.fontSize = 18; title.fontFamily = "monospace";
    title.fontWeight = "bold"; title.height = "36px";
    title.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    title.paddingTop = "8px";
    this.container.addControl(title);

    // Build a row per weapon (scrollable via StackPanel)
    const list = new StackPanel("buyList");
    list.width = "680px";
    list.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    list.top = "48px";
    list.spacing = 2;
    this.container.addControl(list);

    for (const group of CATEGORIES) {
      const weapons = WEAPONS.filter(w => group.cats.includes(w.category ?? ""));
      if (!weapons.length) continue;

      // Category header
      const hdr = new TextBlock();
      hdr.text = group.label.toUpperCase();
      hdr.color = "rgba(200,200,200,0.55)"; hdr.fontSize = 11; hdr.fontFamily = "monospace";
      hdr.height = "20px"; hdr.paddingLeft = "8px";
      hdr.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      list.addControl(hdr);

      for (const w of weapons) {
        const price = PRICES[w.name] ?? 1000;
        const row = Button.CreateSimpleButton(`buy_${w.name}`,
          `  ${w.displayName.padEnd(24)}  $${price}`);
        row.width = "680px"; row.height = "28px";
        row.fontSize = 13; row.fontFamily = "monospace";
        row.color = "#ddd"; row.background = "rgba(255,255,255,0.04)";
        row.thickness = 0;
        row.textBlock!.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
        row.onPointerClickObservable.add(() => {
          if (this.money >= price) this.onBuy?.(w.name);
        });
        row.onPointerEnterObservable.add(() => {
          row.background = "rgba(240,192,60,0.18)";
        });
        row.onPointerOutObservable.add(() => {
          row.background = "rgba(255,255,255,0.04)";
        });
        list.addControl(row);
      }
    }
  }

  show() { this.visible = true;  this.container.isVisible = true; }
  hide() { this.visible = false; this.container.isVisible = false; }
  toggle() { this.visible ? this.hide() : this.show(); }
}
