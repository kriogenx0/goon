import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  optimizeDeps: {
    exclude: ["@dimforge/rapier3d-compat"],
    esbuildOptions: { keepNames: true },
  },
  assetsInclude: ["**/*.wasm"],
  esbuild: { target: "es2022", keepNames: true },
  build: {
    target: "esnext",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        test: resolve(__dirname, "test.html"),
      },
    },
  },
  server: {
    port: 3000,
    hmr: false,
    proxy: {
      "/ws": { target: "ws://localhost:2567", ws: true, rewrite: (p) => p.replace(/^\/ws/, "") },
    },
  },
});
