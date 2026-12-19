import { defineConfig } from "vitest/config";

import production from "../../../vitest.config.ts";

export default defineConfig({
  test: {
    coverage: {
      ...production.test?.coverage,
      exclude: ["quality/fixtures/coverage/low-coverage.test.ts"],
      include: ["quality/fixtures/coverage/low-coverage.ts"],
      reportsDirectory: "coverage/floor-fixture",
    },
    include: ["quality/fixtures/coverage/low-coverage.test.ts"],
  },
});
