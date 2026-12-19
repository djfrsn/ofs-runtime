import { describe, expect, it } from "vitest";
import { ResolveError } from "../../src/resolve/errors.js";
import { admits, selectVersion } from "../../src/resolve/versions.js";

const AVAILABLE = ["1.0.0", "1.4.2", "2.0.0", "2.3.1", "3.0.0-beta.1"];

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return "ok";
  } catch (err) {
    return err instanceof ResolveError ? err.code : "other";
  }
}

describe("version selection", () => {
  it.each([
    ["1.4.2", "1.4.2"],
    ["^1", "1.4.2"],
    ["^2", "2.3.1"],
    ["~2.0", "2.0.0"],
    [">=1.0.0 <2.0.0", "1.4.2"],
    ["latest", "2.3.1"],
    ["3.0.0-beta.1", "3.0.0-beta.1"],
    ["*", "2.3.1"],
  ])("%s selects %s", (selector, expected) => {
    expect(selectVersion(selector, AVAILABLE, `warp/x@${selector}`)).toBe(
      expected,
    );
  });

  it("no match lists the available versions, highest first", () => {
    expect(() => selectVersion("^9", AVAILABLE, "warp/x@^9")).toThrow(
      "available: 3.0.0-beta.1, 2.3.1, 2.0.0, 1.4.2, 1.0.0",
    );
    expect(
      codeOf(() => selectVersion("1.0.1", AVAILABLE, "warp/x@1.0.1")),
    ).toBe("extends/no-matching-version");
    expect(
      codeOf(() => selectVersion("latest", ["1.0.0-rc.1"], "warp/x@latest")),
    ).toBe("extends/no-matching-version");
  });

  it("rejects invalid selectors", () => {
    for (const selector of ["newest", "1.2.3.4", "v1..2"])
      expect(
        codeOf(() => selectVersion(selector, AVAILABLE, `warp/x@${selector}`)),
      ).toBe("extends/invalid-selector");
  });

  it("admits: ranges, exact versions and latest", () => {
    expect(admits("^2", "2.3.1", AVAILABLE)).toBe(true);
    expect(admits("^1", "2.3.1", AVAILABLE)).toBe(false);
    expect(admits("2.3.1", "2.3.1", AVAILABLE)).toBe(true);
    expect(admits("latest", "2.3.1", AVAILABLE)).toBe(true);
    expect(admits("latest", "2.0.0", AVAILABLE)).toBe(false);
  });
});
