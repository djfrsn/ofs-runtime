import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { TAGS } from "../quality/test-groups.ts";
import { readWeights, shareOf } from "../test/helpers/shards-by-time.ts";

// The tests run in UTC on every machine. Set here, in the process that starts the workers: a worker
// thread takes the zone of its process, and a `TZ` set inside one has no effect.
process.env["TZ"] = "UTC";

const weights = readWeights(
  new URL(
    process.platform === "win32"
      ? "../test/weights/app-windows.json"
      : "../test/weights/app-linux.json",
    import.meta.url,
  ),
);

/**
 * With `--shard` (CI spreads the suite over two runners) the files are dealt by the time each took
 * on that system's runners, as the root suite's are (docs/quality.md). The class is this package's
 * own because its Vitest is: the types do not fit those of the root's copy.
 */
class ShardsByTime extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    // The weights name a file by its path from the repository's root.
    return shard === undefined
      ? files
      : shareOf(files, resolve(root, ".."), weights, shard);
  }
}

export default defineConfig({
  plugins: [react()],
  test: {
    // Each file gets a fresh worker and DOM; threads avoid a new Node process per file.
    pool: "threads",
    // Test files at the same time. The machine is shared: the landing's whole run asks for more.
    maxWorkers: Number(process.env["VITEST_MAX_WORKERS"]) || 4,
    isolate: true,
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    tags: TAGS,
    setupFiles: ["src/test-setup.ts"],
    testTimeout: 15_000,
    sequence: { sequencer: ShardsByTime },
    // The floor of this package (docs/quality.md). Nothing here is pinned: new code meets it.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/main.tsx"],
      reporter: ["text-summary", "json-summary"],
      thresholds: {
        branches: 80,
        functions: 90,
        lines: 90,
        statements: 90,
      },
    },
  },
});
