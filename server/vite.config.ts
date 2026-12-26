/// <reference types="node" />
// One file for Cloudflare, with nothing left to fetch or install there (ADR-0082).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  publicDir: false,
  ssr: { target: "webworker", noExternal: true },
  build: { ssr: "server/worker.ts", outDir: "dist-server", emptyOutDir: true, target: "es2024", rolldownOptions: { output: { entryFileNames: "worker.js", codeSplitting: false } } },
});
