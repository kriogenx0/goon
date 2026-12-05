import { describe, it, expect } from "vitest";

// ── shared/src/constants ───────────────────────────────────────────────────────
import { PLAYER_HEIGHT, WALK_SPEED, RUN_SPEED, JUMP_FORCE, WORLD_SIZE, SPAWN_POINTS, TICK_RATE } from "../shared/src/constants";

describe("constants", () => {
  it("player height is positive", () => expect(PLAYER_HEIGHT).toBeGreaterThan(0));
  it("run speed > walk speed", () => expect(RUN_SPEED).toBeGreaterThan(WALK_SPEED));
  it("jump force is positive", () => expect(JUMP_FORCE).toBeGreaterThan(0));
  it("world size is reasonable (100–1000m)", () => {
    expect(WORLD_SIZE).toBeGreaterThan(100);
    expect(WORLD_SIZE).toBeLessThan(1000);
  });
  it("has at least 4 spawn points", () => expect(SPAWN_POINTS.length).toBeGreaterThanOrEqual(4));
  it("all spawn points are within world bounds", () => {
    const half = WORLD_SIZE / 2;
    for (const sp of SPAWN_POINTS) {
      expect(Math.abs(sp.x)).toBeLessThan(half);
      expect(Math.abs(sp.z)).toBeLessThan(half);
    }
  });
  it("tick rate is 20 Hz", () => expect(TICK_RATE).toBe(20));
});

// ── shared/src/terrain ─────────────────────────────────────────────────────────
import { getTerrainHeight, WATER_Y } from "../shared/src/terrain";

describe("terrain", () => {
  it("getTerrainHeight returns a number", () => {
    expect(typeof getTerrainHeight(0, 0)).toBe("number");
  });
  it("height at building centres is 0 (flattened)", () => {
    // Building masks flatten terrain inside their footprint
    import("../shared/src/map").then(({ BUILDINGS }) => {
      BUILDINGS.forEach(b => {
        expect(getTerrainHeight(b.x, b.z)).toBeCloseTo(0, 1);
      });
    });
  });
  it("height at spawn points is 0 (flattened)", () => {
    import("../shared/src/constants").then(({ SPAWN_POINTS }) => {
      SPAWN_POINTS.forEach(sp => {
        expect(getTerrainHeight(sp.x, sp.z)).toBeCloseTo(0, 1);
      });
    });
  });
  it("height varies across the map (hills exist)", () => {
    // Sample far-corner points that are guaranteed outside all building flat zones
    // City buildings are in ±100m; sample points at ±140m are in open terrain
    const farPoints = [
      [-140, -140], [-140, 140], [140, -140], [140, 140],
      [-170, 0], [170, 0], [0, -170], [0, 170],
    ];
    const heights = farPoints.map(([x, z]) => getTerrainHeight(x, z));
    const min = Math.min(...heights);
    const max = Math.max(...heights);
    expect(max - min).toBeGreaterThan(0.3);
  });
  it("terrain stays within Radio Hill (16m) and the quarry pit (-9m), plus gentle rolling", () => {
    let maxH = -Infinity, minH = Infinity;
    for (let x = -200; x <= 200; x += 4) {
      for (let z = -200; z <= 200; z += 4) {
        const h = getTerrainHeight(x, z);
        maxH = Math.max(maxH, h); minH = Math.min(minH, h);
      }
    }
    expect(maxH).toBeLessThan(16 + 2.5);
    expect(minH).toBeGreaterThan(-9 - 2.5);
  });
  it("WATER_Y is below ground so swimming never triggers", () => {
    expect(WATER_Y).toBeLessThan(0);
  });
});

// ── shared/src/weapons ─────────────────────────────────────────────────────────
import { WEAPONS, AMMO_TYPES, getWeapon, getRecoil, AMMO_TYPE_COUNT } from "../shared/src/weapons";

describe("weapons", () => {
  it("has at least 30 weapons", () => expect(WEAPONS.length).toBeGreaterThanOrEqual(30));
  it("every weapon has a unique id", () => {
    const ids = WEAPONS.map(w => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("every weapon id matches its array index", () => {
    WEAPONS.forEach(w => expect(w.id).toBe(WEAPONS.indexOf(w)));
  });
  it("every weapon has a positive magCapacity", () => {
    WEAPONS.forEach(w => expect(w.magCapacity).toBeGreaterThan(0));
  });
  it("every weapon ammoTypeIndex is in range", () => {
    WEAPONS.forEach(w => {
      expect(w.ammoTypeIndex).toBeGreaterThanOrEqual(0);
      expect(w.ammoTypeIndex).toBeLessThan(AMMO_TYPE_COUNT);
    });
  });
  it("ammoTypeIndex matches AMMO_TYPES position", () => {
    WEAPONS.forEach(w => {
      expect(AMMO_TYPES[w.ammoTypeIndex]).toBe(w.ammoType);
    });
  });
  it("getWeapon(0) returns Glock 17", () => {
    expect(getWeapon(0).name).toBe("glock17");
  });
  it("getWeapon throws on unknown id", () => {
    expect(() => getWeapon(9999)).toThrow();
  });
  it("getRecoil returns non-negative number for every weapon", () => {
    WEAPONS.forEach(w => expect(getRecoil(w)).toBeGreaterThanOrEqual(0));
  });
});

// ── shared/src/schema ─────────────────────────────────────────────────────────
import { hasWeapon, grantWeapon } from "../shared/src/schema/PlayerSchema";
import { PlayerSchema } from "../shared/src/schema/PlayerSchema";

describe("PlayerSchema weapon bitmask", () => {
  it("new player owns no weapons", () => {
    const p = new PlayerSchema();
    expect(p.weaponsOwnedLo).toBe(0);
    expect(p.weaponsOwnedHi).toBe(0);
  });
  it("grantWeapon/hasWeapon work for low slots (id < 32)", () => {
    const p = new PlayerSchema();
    expect(hasWeapon(p, 0)).toBe(false);
    grantWeapon(p, 0);
    expect(hasWeapon(p, 0)).toBe(true);
    expect(hasWeapon(p, 1)).toBe(false);
  });
  it("grantWeapon/hasWeapon work for high slots (id >= 32)", () => {
    const p = new PlayerSchema();
    expect(hasWeapon(p, 35)).toBe(false);
    grantWeapon(p, 35);
    expect(hasWeapon(p, 35)).toBe(true);
    expect(hasWeapon(p, 34)).toBe(false);
  });
  it("granting multiple weapons works correctly", () => {
    const p = new PlayerSchema();
    [0, 5, 13, 36].forEach(id => grantWeapon(p, id));
    [0, 5, 13, 36].forEach(id => expect(hasWeapon(p, id)).toBe(true));
    [1, 4, 14, 35].forEach(id => expect(hasWeapon(p, id)).toBe(false));
  });
});

// ── shared/src/map ────────────────────────────────────────────────────────────
import { BUILDINGS } from "../shared/src/map";

describe("map buildings", () => {
  it("has at least 10 buildings", () => expect(BUILDINGS.length).toBeGreaterThanOrEqual(10));
  it("every building has positive dimensions", () => {
    BUILDINGS.forEach(b => {
      expect(b.w).toBeGreaterThan(0);
      expect(b.d).toBeGreaterThan(0);
      expect(b.h).toBeGreaterThan(0);
    });
  });
  it("all buildings are within world bounds", () => {
    const half = WORLD_SIZE / 2;
    BUILDINGS.forEach(b => {
      expect(Math.abs(b.x) + b.w / 2).toBeLessThan(half);
      expect(Math.abs(b.z) + b.d / 2).toBeLessThan(half);
    });
  });
  it("building names are unique", () => {
    const names = BUILDINGS.map(b => b.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
