import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.e2e.test.ts"],
    setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // One look at the map's pixels can take over a second, the usual limit, on a CI runner.
    expect: { poll: { timeout: 10_000 } },
    fileParallelism: false,
  },
});
