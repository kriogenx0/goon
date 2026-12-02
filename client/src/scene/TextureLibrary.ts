/**
 * TextureLibrary — procedural DynamicTexture generators for all map surfaces.
 * Each function paints a tiling texture using the canvas 2D API.
 * Textures are cached by name so each type is only generated once.
 */

import { Scene, DynamicTexture, Texture } from "@babylonjs/core";

const cache = new Map<string, DynamicTexture>();

function cached(key: string, scene: Scene, fn: () => DynamicTexture): DynamicTexture {
  if (cache.has(key)) return cache.get(key)!;
  const tex = fn();
  // DynamicTexture defaults to CLAMP; these are all tiling surfaces.
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  // Ground-level surfaces are seen at grazing angles — without anisotropic
  // filtering they shimmer into moiré noise a few metres away.
  tex.anisotropicFilteringLevel = 8;
  cache.set(key, tex);
  return tex;
}

function ctx2d(tex: DynamicTexture) {
  return tex.getContext() as unknown as CanvasRenderingContext2D;
}

// ── Grass ──────────────────────────────────────────────────────────────────────
export function grassTexture(scene: Scene): DynamicTexture {
  return cached("grass", scene, () => {
    const tex = new DynamicTexture("grassTex", { width: 512, height: 512 }, scene, true);
    const c = ctx2d(tex);
    c.fillStyle = "#4a7a28"; c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 120; i++) {
      const [px, pz, r] = [(i*173+11)%512, (i*241+37)%512, 14+(i%18)];
      c.globalAlpha = 0.55+(i%4)*0.1;
      c.fillStyle = ["#3a6018","#5c9c32","#4f8824","#426e20"][i%4];
      c.beginPath(); c.ellipse(px,pz,r*1.8,r*0.8,(i*0.7)%Math.PI,0,Math.PI*2); c.fill();
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 22; i++) {
      const [px,pz,r] = [(i*97+53)%512,(i*137+71)%512,6+(i%9)];
      c.fillStyle="#7a5530"; c.globalAlpha=0.8;
      c.beginPath(); c.ellipse(px,pz,r*1.3,r*0.7,(i*0.4)%Math.PI,0,Math.PI*2); c.fill();
      c.fillStyle="#a07848"; c.globalAlpha=0.5;
      c.beginPath(); c.ellipse(px,pz,r*0.7,r*0.35,(i*0.4)%Math.PI,0,Math.PI*2); c.fill();
    }
    c.globalAlpha=1;
    for (let i = 0; i < 1400; i++) {
      const [bx,by,h] = [(i*53+7)%512,(i*79+13)%512,3+(i%5)];
      c.strokeStyle=i%5===0?"#3a6018":"#44720e"; c.lineWidth=0.6; c.globalAlpha=0.5;
      c.beginPath(); c.moveTo(bx,by); c.lineTo(bx+((i%7)-3)*1.2,by-h); c.stroke();
    }
    for (let i = 0; i < 1800; i++) {
      const [bx,by,h] = [(i*71+29)%512,(i*113+41)%512,5+(i%9)];
      c.strokeStyle=i%5===0?"#78c840":i%3===0?"#5a9a2a":"#4e8820";
      c.lineWidth=0.7+(i%2)*0.3; c.globalAlpha=0.45+(i%4)*0.12;
      c.beginPath(); c.moveTo(bx,by); c.lineTo(bx+((i%5)-2)*1.8,by-h); c.stroke();
    }
    c.globalAlpha=1;
    tex.update(); return tex;
  });
}

// ── Red brick (building walls) ─────────────────────────────────────────────────
export function brickTexture(scene: Scene, tintR=178, tintG=72, tintB=52): DynamicTexture {
  const key = `brick_${tintR}_${tintG}_${tintB}`;
  return cached(key, scene, () => {
    const S=512, BW=80, BH=28, MT=5;
    const tex = new DynamicTexture(key, {width:S,height:S}, scene, true);
    const c = ctx2d(tex);
    c.fillStyle="#b8a090"; c.fillRect(0,0,S,S);
    for (let row=0; row<Math.ceil(S/(BH+MT))+1; row++) {
      const off = row%2===0 ? 0 : BW/2;
      const by = row*(BH+MT);
      for (let col=-1; col<Math.ceil((S+BW)/(BW+MT)); col++) {
        const bx = col*(BW+MT)+off;
        const hv = ((row*7+col*13)%30)-15;
        const r=Math.min(255,Math.max(0,tintR+hv));
        const g=Math.min(255,Math.max(0,tintG+hv/2));
        const b=Math.min(255,Math.max(0,tintB+hv/3));
        c.fillStyle=`rgb(${r},${g},${b})`;
        c.fillRect(bx,by,BW,BH);
        c.fillStyle="rgba(255,200,180,0.10)"; c.fillRect(bx,by,BW,3);
        c.fillStyle="rgba(0,0,0,0.18)"; c.fillRect(bx,by+BH-3,BW,3);
      }
    }
    tex.update(); return tex;
  });
}

// ── Asphalt road with markings ─────────────────────────────────────────────────
export function asphaltTexture(scene: Scene): DynamicTexture {
  return cached("asphalt", scene, () => {
    const S=512;
    const tex = new DynamicTexture("asphaltTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    // Base dark asphalt with aggregate grain
    c.fillStyle="#2a2a2c"; c.fillRect(0,0,S,S);
    for (let i=0; i<3000; i++) {
      const px=(i*47+3)%S, py=(i*83+7)%S;
      const v=((i*17)%20)-10;
      c.fillStyle=`rgba(${55+v},${55+v},${58+v},0.35)`;
      c.fillRect(px,py,1+(i%3)*0.5,1+(i%2));
    }
    // Tyre tracks — subtle darker streaks
    for (let t=0; t<3; t++) {
      const tx=128+t*128;
      c.fillStyle="rgba(0,0,0,0.12)";
      c.fillRect(tx-8,0,16,S);
    }
    // Centre dashed yellow line
    c.strokeStyle="#d4b800"; c.lineWidth=4; c.setLineDash([40,30]);
    c.beginPath(); c.moveTo(S/2,0); c.lineTo(S/2,S); c.stroke();
    c.setLineDash([]);
    // White edge lines
    c.strokeStyle="#e8e8e8"; c.lineWidth=3;
    c.beginPath(); c.moveTo(20,0); c.lineTo(20,S); c.stroke();
    c.beginPath(); c.moveTo(S-20,0); c.lineTo(S-20,S); c.stroke();
    tex.update(); return tex;
  });
}

// ── Concrete (sidewalk, floor) ─────────────────────────────────────────────────
export function concreteTexture(scene: Scene): DynamicTexture {
  return cached("concrete", scene, () => {
    const S=512;
    const tex = new DynamicTexture("concreteTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    c.fillStyle="#b8b2a8"; c.fillRect(0,0,S,S);
    // Aggregate speckle
    for (let i=0; i<2000; i++) {
      const px=(i*53)%S, py=(i*79)%S;
      const v=((i*13)%16)-8;
      c.fillStyle=`rgba(${120+v},${115+v},${108+v},0.4)`;
      c.fillRect(px,py,1+(i%2),1+(i%2));
    }
    // Expansion joint lines — tile grid
    const TILE=128;
    c.strokeStyle="rgba(80,75,70,0.55)"; c.lineWidth=2.5;
    for (let x=TILE; x<S; x+=TILE) {
      c.beginPath(); c.moveTo(x,0); c.lineTo(x,S); c.stroke();
    }
    for (let y=TILE; y<S; y+=TILE) {
      c.beginPath(); c.moveTo(0,y); c.lineTo(S,y); c.stroke();
    }
    // Subtle staining near joints
    c.fillStyle="rgba(90,85,78,0.08)";
    for (let x=TILE; x<S; x+=TILE)
      c.fillRect(x-4,0,8,S);
    tex.update(); return tex;
  });
}

// ── Roof tiles (terracotta) ────────────────────────────────────────────────────
export function roofTileTexture(scene: Scene): DynamicTexture {
  return cached("roofTile", scene, () => {
    const S=512, TW=48, TH=32;
    const tex = new DynamicTexture("roofTileTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    c.fillStyle="#7a3820"; c.fillRect(0,0,S,S);
    for (let row=0; row<Math.ceil(S/TH)+1; row++) {
      const by=row*TH, off=row%2===0?0:TW/2;
      for (let col=-1; col<Math.ceil(S/TW)+1; col++) {
        const bx=col*TW+off;
        const v=((row*5+col*11)%20)-10;
        const r=Math.min(255,Math.max(0,160+v));
        const g=Math.min(255,Math.max(0,72+v/2));
        c.fillStyle=`rgb(${r},${g},${50+v/3})`;
        // Curved tile shape
        c.beginPath();
        c.moveTo(bx+2,by+2);
        c.quadraticCurveTo(bx+TW/2,by-4,bx+TW-2,by+2);
        c.lineTo(bx+TW-2,by+TH-2);
        c.quadraticCurveTo(bx+TW/2,by+TH+2,bx+2,by+TH-2);
        c.closePath(); c.fill();
        // Ridge highlight
        c.strokeStyle=`rgba(255,160,120,0.18)`; c.lineWidth=1.5;
        c.beginPath(); c.moveTo(bx+4,by+4); c.lineTo(bx+TW-4,by+4); c.stroke();
      }
    }
    tex.update(); return tex;
  });
}

// ── Wood grain ────────────────────────────────────────────────────────────────
export function woodGrainTexture(scene: Scene): DynamicTexture {
  return cached("woodGrain", scene, () => {
    const S=512;
    const tex = new DynamicTexture("woodGrainTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    c.fillStyle="#8c5a22"; c.fillRect(0,0,S,S);
    // Long grain streaks
    for (let i=0; i<60; i++) {
      const sx=(i*9+3)%S;
      const light=i%4===0;
      c.strokeStyle=light?"rgba(200,140,60,0.5)":"rgba(60,30,8,0.4)";
      c.lineWidth=1+(i%3);
      c.beginPath(); c.moveTo(sx,0);
      // Slight waviness
      for (let y=0; y<S; y+=32) {
        c.lineTo(sx+((i%5)-2)*(y/S)*4,y);
      }
      c.stroke();
    }
    // Knots
    for (let i=0; i<5; i++) {
      const kx=(i*137+70)%S, ky=(i*211+100)%S, kr=8+(i%6);
      c.strokeStyle="rgba(50,25,5,0.45)"; c.lineWidth=1.5;
      for (let r=kr; r>2; r-=3) {
        c.beginPath(); c.ellipse(kx,ky,r,r*0.5,(i*0.4),0,Math.PI*2); c.stroke();
      }
    }
    tex.update(); return tex;
  });
}

// ── Rocky cliff / stone wall ──────────────────────────────────────────────────
export function rockTexture(scene: Scene): DynamicTexture {
  return cached("rock", scene, () => {
    const S=512;
    const tex = new DynamicTexture("rockTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    c.fillStyle="#7a5a3a"; c.fillRect(0,0,S,S);
    // Large rock facets
    for (let i=0; i<35; i++) {
      const px=(i*97+43)%S, py=(i*137+67)%S, r=20+(i%24);
      const v=((i*13)%40)-20;
      c.fillStyle=`rgba(${100+v},${78+v},${52+v},0.6)`;
      c.beginPath(); c.ellipse(px,py,r,r*0.6,(i*0.5)%Math.PI,0,Math.PI*2); c.fill();
    }
    // Crack lines
    c.strokeStyle="rgba(40,25,10,0.5)"; c.lineWidth=1;
    for (let i=0; i<25; i++) {
      const x1=(i*71+20)%S, y1=(i*113+10)%S;
      c.beginPath(); c.moveTo(x1,y1);
      c.lineTo(x1+((i%5)-2)*30,y1+(20+i%40));
      c.stroke();
    }
    // Surface grain speckle
    for (let i=0; i<1500; i++) {
      const v=((i*7)%20)-10;
      c.fillStyle=`rgba(${80+v},${62+v},${40+v},0.3)`;
      c.fillRect((i*41)%S,(i*67)%S,2,2);
    }
    tex.update(); return tex;
  });
}

// ── Metal plate (street furniture) ───────────────────────────────────────────
export function metalTexture(scene: Scene): DynamicTexture {
  return cached("metal", scene, () => {
    const S=256;
    const tex = new DynamicTexture("metalTex",{width:S,height:S},scene,true);
    const c = ctx2d(tex);
    c.fillStyle="#787878"; c.fillRect(0,0,S,S);
    // Brushed horizontal lines
    for (let y=0; y<S; y++) {
      const v=((y*3)%12)-6;
      c.fillStyle=`rgba(${140+v},${140+v},${145+v},0.15)`;
      c.fillRect(0,y,S,1);
    }
    // Rivets / bolts in corners
    for (const [rx,ry] of [[12,12],[S-12,12],[12,S-12],[S-12,S-12]]) {
      c.fillStyle="#606060"; c.beginPath(); c.arc(rx,ry,4,0,Math.PI*2); c.fill();
      c.fillStyle="#aaaaaa"; c.beginPath(); c.arc(rx-1,ry-1,2,0,Math.PI*2); c.fill();
    }
    tex.update(); return tex;
  });
}

// ── Plain asphalt (no baked markings — markings are separate meshes) ─────────
export function asphaltPlainTexture(scene: Scene): DynamicTexture {
  return cached("asphaltPlain", scene, () => {
    const S = 512;
    const tex = new DynamicTexture("asphaltPlainTex", { width: S, height: S }, scene, true);
    const c = ctx2d(tex);
    c.fillStyle = "#4a4a4c"; c.fillRect(0, 0, S, S);
    // Large soft blotches (wear, patching) — tile-safe by wrapping draws
    for (let i = 0; i < 40; i++) {
      const px = (i * 131 + 17) % S, py = (i * 197 + 61) % S, r = 30 + (i % 7) * 12;
      const v = (i % 2 === 0) ? 0 : 255;
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        const g = c.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r);
        g.addColorStop(0, `rgba(${v},${v},${v},0.05)`);
        g.addColorStop(1, `rgba(${v},${v},${v},0)`);
        c.fillStyle = g; c.fillRect(px + ox - r, py + oy - r, r * 2, r * 2);
      }
    }
    // Aggregate grain
    for (let i = 0; i < 9000; i++) {
      const px = (i * 47 + 3) % S, py = (i * 83 + 7 + Math.floor(i / S) * 13) % S;
      const v = ((i * 17) % 50) - 25;
      c.fillStyle = `rgba(${74 + v},${74 + v},${78 + v},0.55)`;
      c.fillRect(px, py, 1 + (i % 2), 1 + ((i >> 1) % 2));
    }
    tex.update(); return tex;
  });
}

// ── Painted plaster / render for house walls (tinted per building) ───────────
export function plasterTexture(scene: Scene): DynamicTexture {
  return cached("plaster", scene, () => {
    const S = 256;
    const tex = new DynamicTexture("plasterTex", { width: S, height: S }, scene, true);
    const c = ctx2d(tex);
    c.fillStyle = "#e6e2da"; c.fillRect(0, 0, S, S);
    for (let i = 0; i < 6000; i++) {
      const px = (i * 61 + 11) % S, py = (i * 97 + 29 + Math.floor(i / S) * 7) % S;
      const v = ((i * 29) % 30) - 15;
      c.fillStyle = `rgba(${215 + v},${210 + v},${200 + v},0.35)`;
      c.fillRect(px, py, 1 + (i % 3 === 0 ? 1 : 0), 1);
    }
    // Faint weathering streaks
    for (let i = 0; i < 18; i++) {
      const x = (i * 43 + 5) % S;
      c.fillStyle = "rgba(120,110,95,0.05)";
      c.fillRect(x, 0, 3 + (i % 4), S);
    }
    tex.update(); return tex;
  });
}
