import { Scene, Mesh, TransformNode, Vector3, Color3 } from "@babylonjs/core";
import { AdvancedDynamicTexture, TextBlock } from "@babylonjs/gui";

/** Spawns a floating damage number that rises and fades over ~0.8s. */
export function showDamageNumber(
  scene: Scene,
  adt: AdvancedDynamicTexture,
  worldPos: Vector3,
  damage: number,
  isHeadshot: boolean,
) {
  const txt = new TextBlock(`dmg_${Date.now()}_${Math.random()}`);
  txt.text = isHeadshot ? `💀 ${damage}` : `${damage}`;
  txt.color = isHeadshot ? "#ff4444" : "#ffffff";
  txt.fontSize = isHeadshot ? 22 : 17;
  txt.fontFamily = "monospace";
  txt.shadowColor = "rgba(0,0,0,0.8)";
  txt.shadowOffsetX = 1; txt.shadowOffsetY = 1;

  // Link to a 3D billboard mesh so the text follows world position
  const anchor = new TransformNode(`dmgAnchor_${Date.now()}`, scene);
  anchor.position.copyFrom(worldPos).addInPlaceFromFloats(0, 2.2, 0);

  txt.linkWithMesh(anchor as any);
  txt.linkOffsetY = -10;
  adt.addControl(txt);

  const start = performance.now();
  const duration = 900; // ms

  const tick = () => {
    const elapsed = performance.now() - start;
    const t = Math.min(1, elapsed / duration);
    // Rise
    anchor.position.y = worldPos.y + 2.2 + t * 1.4;
    // Fade out in second half
    txt.alpha = t < 0.5 ? 1 : 1 - (t - 0.5) * 2;

    if (t < 1) {
      requestAnimationFrame(tick);
    } else {
      adt.removeControl(txt);
      anchor.dispose();
    }
  };
  requestAnimationFrame(tick);
}
