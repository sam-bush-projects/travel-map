import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/**/*.e2e.test.ts", "test/**/*.int.test.ts"],
    setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
    // Some tests start git: its first start on a CI runner can be slow.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
