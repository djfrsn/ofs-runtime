import { defineConfig } from "vitest/config";
import { TAGS } from "./quality/test-groups.ts";

// Real-model evals. They spend model credit and need a signed-in agent.
export default defineConfig({
  test: {
    include: ["test/real/**/*.test.ts"],
    tags: TAGS,
    // These tests act as the person too, so they need a person's shell. The home directory stays
    // the real one: the agents sign in with the credentials under it.
    setupFiles: ["test/helpers/no-agent-markers.ts"],
    testTimeout: 900_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
