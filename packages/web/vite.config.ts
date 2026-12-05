import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths: the same build is loaded from disk by Electron and,
  // later (S5), served over the local HTTP server to the second screen.
  base: "./",
  build: { outDir: "dist", emptyOutDir: true },
});
