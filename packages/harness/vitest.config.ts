import { defineConfig } from "vitest/config";

// Fast harness tests. They run inside `pnpm check`.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/**/*.e2e.test.ts"],
    setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
    // Many tests start git, sh or node. The first start of a program can be slow in
    // CI: one test in the template took 8.6 s, over Vitest's 5 s default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
