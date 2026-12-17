import { defineConfig } from 'vitest/config';

// Real-model evals. They spend model credit and need a signed-in agent.
export default defineConfig({
  test: {
    include: ['test/real/**/*.test.ts'],
    testTimeout: 900_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
