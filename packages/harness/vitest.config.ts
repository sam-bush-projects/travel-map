import { defineConfig } from "vitest/config";

// Fast harness tests. They run inside `pnpm check`.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/**/*.e2e.test.ts"],
    setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
  },
});
