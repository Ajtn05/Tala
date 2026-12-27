/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@assets": path.resolve(__dirname, "../internal/dashboard/assets"),
    },
  },
  build: {
    outDir: path.resolve(__dirname, "../internal/dashboard/assets/dist"),
    emptyOutDir: true,
    assetsInlineLimit: 1024 * 1024 * 4,
    cssCodeSplit: false,
    target: "safari17",
    sourcemap: false,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.ts"],
  },
});
