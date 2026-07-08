/**
 * Scoreboard — Tab key overlay showing kills/deaths/damage/ping for all players.
 */

import { AdvancedDynamicTexture, Rectangle, TextBlock, Control, StackPanel, Grid } from "@babylonjs/gui";

export interface PlayerRow {
  name: string;
  kills: number;
  deaths: number;
  damage: number;
  ping: number;
  teamId: number;  // 0=no team, 1=red, 2=blue
  isLocal: boolean;
}

export class Scoreboard {
  private container: Rectangle;
  private rowPanel: StackPanel;
  private rows: Rectangle[] = [];
  visible = false;

  constructor(adt: AdvancedDynamicTexture) {
    this.container = new Rectangle("scoreboard");
    this.container.width = "680px"; this.container.height = "70%";
    this.container.background = "rgba(10,12,16,0.92)";
    this.container.color = "rgba(255,255,255,0.15)";
    this.container.cornerRadius = 8; this.container.thickness = 1;
    this.container.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.container.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
    this.container.isVisible = false;
    adt.addControl(this.container);

    // Header
    const header = new TextBlock("sbHeader", "SCOREBOARD");
    header.color = "#e8c440"; header.fontSize = 18; header.fontFamily = "monospace";
    header.fontWeight = "bold"; header.height = "32px";
    header.verticalAlignment   = Control.VERTICAL_ALIGNMENT_TOP;
    header.paddingTop = "10px";
    this.container.addControl(header);

    // Column labels
    const colRow = new Rectangle("sbCols");
    colRow.width = "640px"; colRow.height = "28px";
    colRow.background = "rgba(255,255,255,0.06)";
    colRow.color = "transparent"; colRow.thickness = 0;
    colRow.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    colRow.top = "44px";
    this.container.addControl(colRow);

    for (const [label, left] of [
      ["PLAYER", "12px"], ["KILLS", "260px"], ["DEATHS", "360px"],
      ["DAMAGE", "460px"], ["PING", "570px"],
    ] as [string, string][]) {
      const t = new TextBlock(`col_${label}`, label);
      t.color = "rgba(200,200,200,0.55)"; t.fontSize = 11; t.fontFamily = "monospace";
      t.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      t.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
      t.paddingLeft = left;
      colRow.addControl(t);
    }

    // Scrollable row area
    this.rowPanel = new StackPanel("sbRows");
    this.rowPanel.width = "640px";
    this.rowPanel.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.rowPanel.top = "76px";
    this.rowPanel.spacing = 2;
    this.container.addControl(this.rowPanel);
  }

  show() { this.visible = true;  this.container.isVisible = true;  }
  hide() { this.visible = false; this.container.isVisible = false; }
  toggle() { this.visible ? this.hide() : this.show(); }

  refresh(players: PlayerRow[]) {
    // Remove old rows
    this.rows.forEach(r => this.rowPanel.removeControl(r));
    this.rows = [];

    // Sort: by kills descending (then deaths ascending as tiebreaker)
    const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

    for (const p of sorted) {
      const row = new Rectangle(`sbRow_${p.name}`);
      row.width = "640px"; row.height = "28px";
      row.background = p.isLocal
        ? "rgba(240,192,64,0.14)"
        : p.teamId === 1 ? "rgba(220,60,60,0.12)"
        : p.teamId === 2 ? "rgba(60,100,220,0.12)"
        : "rgba(255,255,255,0.04)";
      row.color = "transparent"; row.thickness = 0;

      const teamDot = p.teamId === 1 ? "🔴" : p.teamId === 2 ? "🔵" : "";
      for (const [val, left, colour] of [
        [`${teamDot} ${p.name}`, "12px", p.isLocal ? "#f0c040" : "#e8e8e8"],
        [`${p.kills}`, "280px", "#88ff88"],
        [`${p.deaths}`, "378px", "#ff8888"],
        [`${p.damage}`, "478px", "#ffcc44"],
        [`${p.ping}ms`, "576px", p.ping > 150 ? "#ff6666" : "#888"],
      ] as [string, string, string][]) {
        const t = new TextBlock();
        t.text = val; t.color = colour; t.fontSize = 13; t.fontFamily = "monospace";
        t.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
        t.verticalAlignment   = Control.VERTICAL_ALIGNMENT_CENTER;
        t.paddingLeft = left;
        row.addControl(t);
      }

      this.rowPanel.addControl(row);
      this.rows.push(row);
    }
  }
}
