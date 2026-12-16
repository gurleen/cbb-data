import { defineConfig } from "vitest/config";

// Unit tests for pure logic (derivations, auth tokens); they run in Node.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ["{src,worker}/**/*.test.ts"], environment: "node" },
});
