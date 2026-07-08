import {
  Scene, PBRMetallicRoughnessMaterial, Color3, DynamicTexture, Texture,
} from "@babylonjs/core";
import { BrickProceduralTexture, WoodProceduralTexture } from "@babylonjs/procedural-textures";

/** Paint a bark-like texture using canvas 2D API */
function makeBarkTexture(name: string, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Base brown
  ctx.fillStyle = "#5a3a1a";
  ctx.fillRect(0, 0, 256, 256);

  // Vertical bark streaks
  for (let i = 0; i < 40; i++) {
    const x = (i * 7 + 3) % 256;
    const lightness = 30 + (i * 13) % 30;
    ctx.strokeStyle = `rgb(${70 + (i*11)%30}, ${40 + (i*7)%20}, ${15 + (i*5)%15})`;
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (i%5)-2, 64, x - (i%4)+1, 128, x + (i%3)-1, 256);
    ctx.stroke();
  }

  // Horizontal bark cracks
  for (let j = 0; j < 15; j++) {
    const y = (j * 19 + 5) % 256;
    ctx.strokeStyle = `rgba(30,15,5,${0.3 + (j%5)*0.1})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + (j%7)-3);
    ctx.stroke();
  }

  tex.update();
  return tex;
}

/** Paint a dense leaf canopy texture */
function makeLeafTexture(name: string, scene: Scene, hue: [number, number, number]): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const [r, g, b] = hue;

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);

  // Leaf cluster dots
  for (let i = 0; i < 800; i++) {
    const x = (i * 31 + 7) % 256;
    const y = (i * 47 + 13) % 256;
    const size = 2 + (i % 5);
    const dr = ((i * 17) % 30) - 15;
    const dg = ((i * 11) % 40) - 20;
    ctx.fillStyle = `rgb(${r + dr},${g + dg},${b})`;
    ctx.beginPath();
    ctx.ellipse(x, y, size, size * 1.4, (i * 0.6) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.update();
  return tex;
}

/** Grass texture */
function makeGrassTexture(name: string, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Base mid-green
  ctx.fillStyle = "#4a6a2a";
  ctx.fillRect(0, 0, 512, 512);

  // Grass blades / variation patches
  for (let i = 0; i < 2000; i++) {
    const x = (i * 41) % 512;
    const y = (i * 73) % 512;
    const g = 80 + (i * 17) % 50;
    const dark = (i % 7) < 2;
    ctx.strokeStyle = dark
      ? `rgb(${30 + (i%10)},${g - 20},${10 + (i%5)})`
      : `rgb(${50 + (i%20)},${g + 20},${15 + (i%10)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (i%5) - 2, y - 4 - (i % 6));
    ctx.stroke();
  }

  tex.update();
  return tex;
}

/** Concrete / wall texture */
function makeConcreteTexture(name: string, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Base grey
  ctx.fillStyle = "#8a8070";
  ctx.fillRect(0, 0, 512, 512);

  // Brick grid
  const brickW = 64, brickH = 24;
  for (let row = 0; row < 512 / brickH; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < 512 / brickW + 1; col++) {
      const bx = col * brickW + offset;
      const by = row * brickH;
      // Slight colour variation per brick
      const v = ((row * 7 + col * 13) % 20) - 10;
      ctx.fillStyle = `rgb(${140 + v},${130 + v},${115 + v})`;
      ctx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);
    }
  }

  // Mortar lines
  ctx.strokeStyle = "#6a6050";
  ctx.lineWidth = 2;
  for (let row = 0; row <= 512 / brickH; row++) {
    ctx.beginPath(); ctx.moveTo(0, row * brickH); ctx.lineTo(512, row * brickH); ctx.stroke();
  }

  tex.update();
  return tex;
}

export class PBRPresets {
  ground: PBRMetallicRoughnessMaterial;
  concrete: PBRMetallicRoughnessMaterial;
  concrete_dark: PBRMetallicRoughnessMaterial;
  roof: PBRMetallicRoughnessMaterial;
  wood: PBRMetallicRoughnessMaterial;
  metal: PBRMetallicRoughnessMaterial;
  rock: PBRMetallicRoughnessMaterial;
  bark: PBRMetallicRoughnessMaterial;
  leaf: (idx: number) => PBRMetallicRoughnessMaterial;

  constructor(private scene: Scene) {
    const grassTex   = makeGrassTexture("grassTex", scene);
    const concreteTex = makeConcreteTexture("concreteTex", scene);
    const barkTex    = makeBarkTexture("barkTex", scene);

    // Ground
    this.ground = new PBRMetallicRoughnessMaterial("mat_ground", scene);
    this.ground.baseTexture = grassTex;
    this.ground.metallic = 0; this.ground.roughness = 0.97;

    // Concrete walls
    this.concrete = new PBRMetallicRoughnessMaterial("mat_concrete", scene);
    this.concrete.baseTexture = concreteTex;
    this.concrete.metallic = 0; this.concrete.roughness = 0.88;

    // Dark concrete floor
    this.concrete_dark = new PBRMetallicRoughnessMaterial("mat_concrete_dark", scene);
    this.concrete_dark.baseColor = new Color3(0.28, 0.26, 0.23);
    this.concrete_dark.metallic = 0; this.concrete_dark.roughness = 0.95;

    // Roof (darker orange-brown tiles)
    this.roof = new PBRMetallicRoughnessMaterial("mat_roof", scene);
    this.roof.baseColor = new Color3(0.40, 0.28, 0.18);
    this.roof.metallic = 0; this.roof.roughness = 0.85;

    // Wood — for bark too
    this.wood = new PBRMetallicRoughnessMaterial("mat_wood", scene);
    const woodTex = new WoodProceduralTexture("woodTex", 512, scene);
    woodTex.woodColor = new Color3(0.45, 0.28, 0.10);
    woodTex.ampScale = 90;
    this.wood.baseTexture = woodTex;
    this.wood.metallic = 0; this.wood.roughness = 0.85;

    // Bark (tree trunks)
    this.bark = new PBRMetallicRoughnessMaterial("mat_bark", scene);
    this.bark.baseTexture = barkTex;
    this.bark.metallic = 0; this.bark.roughness = 0.95;

    // Metal
    this.metal = new PBRMetallicRoughnessMaterial("mat_metal", scene);
    this.metal.baseColor = new Color3(0.20, 0.21, 0.24);
    this.metal.metallic = 0.95; this.metal.roughness = 0.3;

    // Rock
    this.rock = new PBRMetallicRoughnessMaterial("mat_rock", scene);
    this.rock.baseColor = new Color3(0.38, 0.34, 0.28);
    this.rock.metallic = 0; this.rock.roughness = 0.97;

    // Leaf factory: returns a cached/new canopy material per index
    const leafMats: PBRMetallicRoughnessMaterial[] = [];
    const leafHues: Array<[number, number, number]> = [
      [35, 85, 18], [28, 75, 15], [42, 92, 20], [50, 80, 12],
    ];
    this.leaf = (idx: number) => {
      const slot = idx % 4;
      if (!leafMats[slot]) {
        leafMats[slot] = new PBRMetallicRoughnessMaterial(`mat_leaf_${slot}`, scene);
        leafMats[slot].baseTexture = makeLeafTexture(`leafTex_${slot}`, scene, leafHues[slot]);
        leafMats[slot].metallic = 0; leafMats[slot].roughness = 0.92;
      }
      return leafMats[slot];
    };
  }
}
