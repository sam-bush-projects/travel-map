import { defineConfig } from "vitest/config";

// Slow drills that run the real `pnpm check` in a temporary copy of the repo.
// Run with `pnpm test:e2e`. Not part of `pnpm check`.
export default defineConfig({
  test: {
    include: ["test/**/*.e2e.test.ts"],
    setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
    testTimeout: 180_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
