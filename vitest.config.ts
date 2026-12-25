import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": `${import.meta.dirname}/src` } },
  test: { include: ["tests/**/*.test.ts"], hookTimeout: 60_000, testTimeout: 20_000 },
});
