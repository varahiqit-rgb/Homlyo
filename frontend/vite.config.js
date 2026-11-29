/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Don't ship source maps to production browsers.
    sourcemap: false,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.js"],
    css: false,
    // The default "forks" pool fails to spawn workers in this
    // sandboxed environment; "threads" is reliable here.
    pool: "threads",
  },
});
