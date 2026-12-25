import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import suite from "../../../vitest.config.ts";

/** The suite's own setup and teardown on `leaves.ts` alone (`test/helpers/leftovers.test.ts`). */
export default defineConfig({
  root: fileURLToPath(new URL("../../..", import.meta.url)),
  test: {
    globalSetup: suite.test?.globalSetup ?? [],
    setupFiles: ["test/helpers/no-default-home.ts"],
    include: ["test/helpers/fixtures/leaves.ts"],
  },
});
