/**
 * The drop ship that carries everyone across the map at the start of a
 * battle royale match. Simple primitive mesh — a boxy cargo lifter.
 */
import { Scene, MeshBuilder, StandardMaterial, Color3, TransformNode, Mesh } from "@babylonjs/core";
import { DROP_ALTITUDE } from "goon-shared";

export class DropShip {
  private root: TransformNode;
  private rotors: Mesh[] = [];
  private visible = false;

  constructor(scene: Scene) {
    this.root = new TransformNode("dropShip", scene);

    const hullMat = new StandardMaterial("dropShipHull", scene);
    hullMat.diffuseColor = new Color3(0.32, 0.36, 0.30);
    hullMat.specularColor = new Color3(0.1, 0.1, 0.1);
    const accentMat = new StandardMaterial("dropShipAccent", scene);
    accentMat.diffuseColor = new Color3(0.9, 0.55, 0.1);
    accentMat.emissiveColor = new Color3(0.35, 0.18, 0.02);

    // Hull runs along +Z (forward)
    const hull = MeshBuilder.CreateBox("dropShipBody", { width: 4.5, height: 3.5, depth: 16 }, scene);
    hull.material = hullMat;
    hull.parent = this.root;

    const nose = MeshBuilder.CreateCylinder("dropShipNose", { diameterTop: 0, diameterBottom: 4.2, height: 3.5, tessellation: 6 }, scene);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 9.7;
    nose.material = hullMat;
    nose.parent = this.root;

    const wing = MeshBuilder.CreateBox("dropShipWing", { width: 22, height: 0.4, depth: 4 }, scene);
    wing.position.set(0, 1.2, 1);
    wing.material = hullMat;
    wing.parent = this.root;

    const tail = MeshBuilder.CreateBox("dropShipTail", { width: 0.4, height: 4, depth: 3 }, scene);
    tail.position.set(0, 3, -7);
    tail.material = accentMat;
    tail.parent = this.root;

    // Lift fans on the wing tips
    for (const side of [-1, 1]) {
      const pod = MeshBuilder.CreateCylinder(`dropShipPod${side}`, { diameter: 3, height: 1, tessellation: 16 }, scene);
      pod.position.set(side * 10, 1.4, 1);
      pod.material = accentMat;
      pod.parent = this.root;
      const rotor = MeshBuilder.CreateBox(`dropShipRotor${side}`, { width: 3.6, height: 0.08, depth: 0.3 }, scene);
      rotor.position.set(side * 10, 2.0, 1);
      rotor.material = hullMat;
      rotor.parent = this.root;
      this.rotors.push(rotor);
    }

    this.root.setEnabled(false);
  }

  /** Call every frame with the room's flight state. */
  update(active: boolean, sx: number, sz: number, ex: number, ez: number, progress: number, dt: number) {
    if (active !== this.visible) {
      this.visible = active;
      this.root.setEnabled(active);
    }
    if (!active) return;
    const t = Math.max(0, Math.min(1, progress));
    // Sit just above the riders so their camera looks out from the cargo bay
    this.root.position.set(sx + (ex - sx) * t, DROP_ALTITUDE + 4, sz + (ez - sz) * t);
    this.root.rotation.y = Math.atan2(ex - sx, ez - sz);
    for (const r of this.rotors) r.rotation.y += dt * 25;
  }
}
