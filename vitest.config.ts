import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/game.test.ts", "tests/gameplay.test.ts", "tests/physics.test.ts", "tests/battleRoyale.test.ts", "tests/quality.test.ts"],
    exclude: ["tests/browser.spec.ts"],
  },
});
