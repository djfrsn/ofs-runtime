/**
 * The last look before the push is bound to the publication (docs/delivery.md, decision D-sync-5):
 * it is asked about the base the delivery publishes against and the base the open pull request
 * really has, read from the forge; a look that holds the push back stops the delivery there, and
 * the update edits the very pull request the look read.
 */
import { describe, expect, it } from "vitest";
import { lookBeforePush, type PushLook } from "../../src/deliver/fresh.js";
import type { DeliveryTarget, RunTool } from "../../src/deliver/target.js";

const target: DeliveryTarget = {
  dir: "/nowhere",
  repository: "example/demo-app",
  branch: "ofs/t-fresh1",
  remote: "origin",
  base: "main",
};

const COMMIT = "1".repeat(40);
const URL = "https://github.com/example/demo-app/pull/7";

/** A scripted `gh` and the arguments of every call it answered. */
interface FakeForge {
  run: RunTool;
  calls: string[][];
}

/** A `gh` that answers `pr list` with `rows`, and records each call. */
function gh(rows: unknown[]): FakeForge {
  const calls: string[][] = [];
  const run: RunTool = (_file, args) => {
    calls.push([...args]);
    return Promise.resolve({
      code: 0,
      stdout: `${JSON.stringify(rows)}\n`,
      stderr: "",
    });
  };
  return { run, calls };
}

describe("the last look before the push", () => {
  it("looks at the delivery's base, and at the base the open pull request keeps", async () => {
    const asked: PushLook[] = [];
    const forge = gh([
      { number: 7, url: URL, isDraft: false, baseRefName: "ofs/t-parent" },
    ]);
    const looked = await lookBeforePush({
      beforePush: (look) => {
        asked.push(look);
        return Promise.resolve({ events: [] });
      },
      gh: "gh",
      target,
      run: forge.run,
      commit: COMMIT,
    });
    expect(asked).toEqual([
      { bases: ["main", "ofs/t-parent"], commit: COMMIT },
    ]);
    // The pull request it read is handed on, so the update needs no second lookup.
    expect(looked).toMatchObject({ open: { found: { number: 7 } } });
    expect(forge.calls).toHaveLength(1);
  });

  it("looks at one base when the pull request has the delivery's, or there is none", async () => {
    for (const rows of [
      [],
      [{ number: 7, url: URL, isDraft: false, baseRefName: "main" }],
    ]) {
      const asked: PushLook[] = [];
      await lookBeforePush({
        beforePush: (look) => {
          asked.push(look);
          return Promise.resolve({ events: [] });
        },
        gh: "gh",
        target,
        run: gh(rows).run,
        commit: COMMIT,
      });
      expect(asked.map((a) => a.bases)).toEqual([["main"]]);
    }
  });

  it("stops the delivery when the look holds the push back, and asks nothing without a look", async () => {
    const problem = { cause: "target-moved" as const, reason: "moved" };
    const held = await lookBeforePush({
      beforePush: () => Promise.resolve({ events: [], problem }),
      gh: "gh",
      target,
      run: gh([]).run,
      commit: COMMIT,
    });
    expect(held).toEqual({ problem });
    const none = gh([]);
    const skipped = await lookBeforePush({
      beforePush: undefined,
      gh: "gh",
      target,
      run: none.run,
      commit: COMMIT,
    });
    expect(skipped).toEqual({ events: [] });
    expect(none.calls).toEqual([]);
  });
});
