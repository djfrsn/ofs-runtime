/** Where a browser run keeps its fixture home: in a folder of its own, under a temporary folder. */
import { realpathSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { expect, it } from "vitest";
import { browserFixture, TEMP_BASE } from "./helpers.js";

it("makes each fixture home in a folder of its own, under the temporary folder", async () => {
  const made = await Promise.all([browserFixture(), browserFixture()]);
  try {
    const [first, second] = made.map(({ dir }) => dir);
    expect(first).not.toBe(second);
    for (const { dir, manifest } of made) {
      expect(dirname(dir)).toBe(TEMP_BASE);
      expect(manifest.home.startsWith(realpathSync(dir))).toBe(true);
    }
  } finally {
    for (const { dir } of made) rmSync(dir, { recursive: true, force: true });
  }
});
