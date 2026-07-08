/**
 * WeaponSlotsUI — PUBG-style 5-slot weapon bar at bottom-center.
 *
 * Slot layout:
 *   1 = Primary (rifles, SMGs, snipers, shotguns)
 *   2 = Secondary primary (same categories, second gun)
 *   3 = Pistol / handgun
 *   4 = Explosive (grenades, rockets, trip bombs)
 *   5 = Item (health kits, armor — not a real weapon slot; shows count)
 */

import { AdvancedDynamicTexture, Rectangle, TextBlock, Control, StackPanel } from "@babylonjs/gui";
import { WEAPONS, WeaponDef } from "goon-shared";

export type SlotCategory = "primary1" | "primary2" | "pistol" | "explosive" | "item";

interface SlotState {
  weaponName: string;
  bullets: number;
  capacity: number;
  active: boolean;
  empty: boolean;
}

const SLOT_LABELS = ["1", "2", "3", "4", "5"];
const SLOT_HINTS  = ["Primary", "Secondary", "Pistol", "Explosive", "Item"];

export class WeaponSlotsUI {
  private slotBoxes: Rectangle[] = [];
  private slotNames: TextBlock[] = [];
  private slotAmmo: TextBlock[] = [];
  private slotKeys: TextBlock[] = [];
  private slots: SlotState[] = [];

  activeSlotIndex = 0;

  constructor(adt: AdvancedDynamicTexture) {
    // Anchor to bottom CENTER
    const anchor = new Rectangle("weaponSlotsAnchor");
    anchor.width  = "384px";
    anchor.height = "72px";
    anchor.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    anchor.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    anchor.top    = "-8px";
    anchor.background = "transparent";
    anchor.color      = "transparent";
    anchor.thickness  = 0;
    adt.addControl(anchor);

    const panel = new StackPanel("weaponSlotsPanel");
    panel.isVertical = false;
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    panel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
    panel.spacing = 4;
    anchor.addControl(panel);

    for (let i = 0; i < 5; i++) {
      const box = new Rectangle(`slot_${i}`);
      box.width = "72px"; box.height = "64px";
      box.cornerRadius = 4;
      box.thickness = 1.5;
      box.color = "rgba(255,255,255,0.25)";
      box.background = "rgba(0,0,0,0.55)";

      // Slot number key hint (top-left)
      const keyLabel = new TextBlock(`slotKey_${i}`, SLOT_LABELS[i]);
      keyLabel.color = "rgba(255,255,180,0.7)"; keyLabel.fontSize = 10;
      keyLabel.fontFamily = "monospace"; keyLabel.height = "14px";
      keyLabel.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
      keyLabel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      keyLabel.paddingTop = "3px"; keyLabel.paddingLeft = "5px";
      box.addControl(keyLabel);
      this.slotKeys.push(keyLabel);

      // Weapon name (centre)
      const name = new TextBlock(`slotName_${i}`, SLOT_HINTS[i]);
      name.color = "rgba(200,200,200,0.5)"; name.fontSize = 10;
      name.fontFamily = "monospace"; name.height = "16px";
      name.textWrapping = true;
      name.verticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
      box.addControl(name);
      this.slotNames.push(name);

      // Ammo count (bottom)
      const ammo = new TextBlock(`slotAmmo_${i}`, "");
      ammo.color = "rgba(255,255,255,0.6)"; ammo.fontSize = 11;
      ammo.fontFamily = "monospace"; ammo.height = "16px";
      ammo.verticalAlignment   = Control.VERTICAL_ALIGNMENT_BOTTOM;
      ammo.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
      ammo.paddingBottom = "3px";
      box.addControl(ammo);
      this.slotAmmo.push(ammo);

      panel.addControl(box);
      this.slotBoxes.push(box);

      this.slots.push({ weaponName: "", bullets: 0, capacity: 0, active: false, empty: true });
    }
  }

  /** Update a single slot's display data. slotIdx = 0-4 */
  setSlot(slotIdx: number, weaponName: string, bullets: number, capacity: number) {
    if (slotIdx < 0 || slotIdx >= 5) return;
    this.slots[slotIdx] = { weaponName, bullets, capacity, active: slotIdx === this.activeSlotIndex, empty: !weaponName };
  }

  clearSlot(slotIdx: number) {
    if (slotIdx < 0 || slotIdx >= 5) return;
    this.slots[slotIdx] = { weaponName: "", bullets: 0, capacity: 0, active: false, empty: true };
  }

  setActive(slotIdx: number) {
    this.activeSlotIndex = slotIdx;
  }

  update() {
    for (let i = 0; i < 5; i++) {
      const s = this.slots[i];
      const active = i === this.activeSlotIndex;

      this.slotBoxes[i].color      = active ? "#f0c040" : s.empty ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.30)";
      this.slotBoxes[i].background = active ? "rgba(240,192,64,0.18)" : "rgba(0,0,0,0.55)";
      this.slotBoxes[i].thickness  = active ? 2 : 1.5;

      if (s.empty) {
        this.slotNames[i].text  = SLOT_HINTS[i];
        this.slotNames[i].color = "rgba(180,180,180,0.35)";
        this.slotAmmo[i].text   = "";
      } else {
        this.slotNames[i].text  = s.weaponName;
        this.slotNames[i].color = active ? "#fff" : "rgba(220,220,220,0.85)";
        this.slotAmmo[i].text   = s.capacity > 0 ? `${s.bullets}/${s.capacity}` : "";
        this.slotAmmo[i].color  = s.bullets === 0 ? "#f66" : "rgba(255,255,255,0.6)";
      }
    }
  }

  /** Get the UI slot index (0-4) for a weapon category */
  static slotForCategory(category: string): number {
    switch (category) {
      case "pistol":    return 2;
      case "melee":     return 2;  // melee shares pistol slot
      case "explosive": return 3;
      default:          return -1; // rifles/smg/sniper go to 0 or 1
    }
  }
}
