import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/**/*.e2e.test.ts", "test/**/*.int.test.ts"],
    // Every unit test runs with the network guard: only local hosts are reachable.
    setupFiles: ["./src/network-guard.ts"],
    // clean-env.test.ts starts git, and the first start of a program can be slow in CI.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
