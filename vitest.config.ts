import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    // Gravar fala com APIs de verdade, que às vezes demoram.
    testTimeout: process.env.NOCK_BACK_MODE ? 30_000 : 5_000,
  },
});
