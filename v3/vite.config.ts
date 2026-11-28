import { defineConfig } from "vite";

export default defineConfig({
  base: "/v3/",
  build: {
    outDir: "dist",
    target: "esnext",
    assetsInlineLimit: 0,
  },
});
