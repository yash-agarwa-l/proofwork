import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: { include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"], testTimeout: 20_000, hookTimeout: 30_000, maxWorkers: 2 },
});
