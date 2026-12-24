/**
 * How the files of the browser suite are dealt to CI's runners (quality/shards.ts): every file to
 * exactly one, the same whatever order they come in, and by time, not by count.
 */
import { describe, expect, it } from "vitest";
import { dealShards } from "../../quality/shards.ts";

const WEIGHTS = { a: 100, b: 90, c: 40, d: 30, e: 20, f: 10, g: 5 };
const FILES = Object.keys(WEIGHTS);

const secondsOf = (files: readonly string[], weights: Record<string, number>) =>
  files.reduce((sum, file) => sum + (weights[file] ?? 0), 0);

describe("the files of the browser suite, dealt to runners", () => {
  it("each file goes to exactly one runner", () => {
    for (const count of [1, 2, 3, 4, 9]) {
      const shards = dealShards(FILES, WEIGHTS, count);
      expect(shards).toHaveLength(count);
      expect(shards.flat().toSorted()).toEqual(FILES);
    }
  });

  it("every runner works out the same shares, in whatever order it found the files", () => {
    expect(dealShards(FILES.toReversed(), WEIGHTS, 3)).toEqual(
      dealShards(FILES, WEIGHTS, 3),
    );
  });

  it("the two longest files are on different runners, and no runner waits much longer than another", () => {
    const shards = dealShards(FILES, WEIGHTS, 3);
    expect(
      shards.filter((s) => s.includes("a") || s.includes("b")),
    ).toHaveLength(2);
    const seconds = shards.map((files) => secondsOf(files, WEIGHTS));
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(10);
  });

  it("a file nobody measured yet counts as a middling one", () => {
    // Two new files beside one long one: not both on the runner the long one left free.
    const shards = dealShards(["a", "new-1", "new-2", "new-3"], WEIGHTS, 2);
    expect(shards).toEqual([["a"], ["new-1", "new-2", "new-3"]]);
    expect(dealShards(["x", "y"], {}, 2)).toEqual([["x"], ["y"]]);
  });
});
