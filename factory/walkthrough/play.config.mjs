// Runs `play.spec.mjs` the way the browser tests run (`vitest.browser.config.ts`): with their
// throwaway home directory, their made-up home and their server. It is no test and is in no suite.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

process.env.TZ = "UTC";

export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  test: {
    include: ["factory/walkthrough/play.spec.mjs"],
    globalSetup: ["test/helpers/global-setup.ts"],
    setupFiles: ["test/helpers/no-default-home.ts", "test/helpers/no-agent-markers.ts"],
    // One process, so that nothing is left when it is ended.
    pool: "threads",
    // `record.mjs` holds it to its time.
    testTimeout: 0,
  },
});
