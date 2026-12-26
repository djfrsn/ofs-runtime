// @module-tag protection
/**
 * What a change does to a test that a person should see before it lands (`weakens` of
 * `factory/ship/facts.mjs`; docs/delivery.md, "What lands without an answer"): a skip, a retry, a
 * raised limit. The other facts are in `ship-facts.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { weakens } from "../../factory/ship/facts.mjs";

/** The change of one test file, as git shows it without context. */
const hunk = (removed: string[], added: string[]) =>
  [
    "--- a/test/a.test.ts",
    "+++ b/test/a.test.ts",
    "@@ -1 +1 @@ describe",
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join("\n");

const constant = (value: string) => `export const HOOK_MS = ${value};`;

describe("what weakens a test", () => {
  const adds = (line: string, fresh = false) =>
    weakens(hunk([], [line]), fresh);

  it("AC3: is a skip, a retry and a raised limit, in each way it is written", () => {
    expect(adds('it.skip("x", () => {});', true)).toBe("adds .skip");
    expect(adds('it.only("x", () => {});')).toBe("adds .only");
    expect(adds('it.todo("x");')).toBe("adds .todo");
    expect(adds("it.skipIf(slow)(")).toBe("adds .skipIf");
    expect(adds('it("x", { retry: 2 }, () => {});')).toBe("adds a retry");
    for (const line of [
      "}, 120_000);",
      "    120_000,",
      "it('x', { timeout: 90_000 }, async () => {",
      "vi.setConfig({ testTimeout: LONG });",
    ])
      expect(adds(line), line).toMatch(
        /^(?:sets or raises|may raise) a timeout/,
      );
    expect(weakens(hunk(["}, 60_000);"], ["}, 90_000);"]), false)).toBe(
      "sets or raises a timeout",
    );
  });

  it("AC3: is a limit that is given by a name, or a constant that is raised", () => {
    const from = (before: string, after: string) =>
      weakens(hunk([before], [after]), false);
    for (const [before, after] of [
      ["}, 60_000);", "}, FIXTURE_HOOK_MS);"],
      ["});", "}, FIXTURE_HOOK_MS);"],
      ["}, HOOK_MS);", "}, 3 * HOOK_MS);"],
      ["}, 2 * 60_000);", "}, 5 * 60_000);"],
      ["    HOOK_MS,", "    LONG_HOOK_MS,"],
      ['it("x", run);', 'it("x", run, 500_000);'],
      ["beforeAll(make);", "beforeAll(make, HOOK_MS);"],
      ['it("x", run);', 'it("x", run, SLOW); // it is'],
    ] as const)
      expect(from(before, after), after).toMatch(
        /^(?:sets or raises|may raise) a timeout/,
      );
    expect(from("});", "}, HOOK_MS);")).toBe("may raise a timeout (HOOK_MS)");
    const more = "sets or raises HOOK_MS";
    expect(from(constant("60_000"), constant("90_000"))).toBe(more);
    const said = `${constant("90_000")} // It is slow.`;
    expect(from(constant("60_000"), said)).toBe(more);
    expect(from(constant("60_000"), constant("OTHER"))).toBe(
      "may raise HOOK_MS (OTHER)",
    );
    expect(from(constant("null"), constant("undefined"))).toBeUndefined();
    expect(from(constant("60_000"), constant("30_000"))).toBeUndefined();
    expect(from("}, HOOK_MS); // a", "}, HOOK_MS); // b")).toBeUndefined();
    expect(from('it("x", old);', 'it("x", run);')).toBeUndefined();
    expect(adds("    items,")).toBeUndefined();
  });

  it("is no lower limit, no limit of a new file, and nothing that was taken away", () => {
    const lower = hunk(["}, 60_000);"], ["}, 30_000);"]);
    expect(weakens(lower, false)).toBeUndefined();
    const back = hunk(['it.skip("x")'], ['it("x")']);
    expect(weakens(back, false)).toBeUndefined();
    expect(adds("}, 120_000);", true)).toBeUndefined();
    expect(adds("expect(skipped).toBe(1);")).toBeUndefined();
    expect(adds("await new Promise((r) => setTimeout(r, 10));")).toBe(
      undefined,
    );
  });
});
