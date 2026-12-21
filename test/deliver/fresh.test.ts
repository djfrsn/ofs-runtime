/**
 * The last look before the push is bound to the publication (docs/delivery.md, decision D-sync-5):
 * an open pull request on another base is moved to the delivery's base first, and the look is
 * taken on the one base it then has — the delivery's, or the one GitHub keeps for a pull request
 * in a stack. A look that holds the push back stops the delivery there, and the update edits the
 * very pull request the look read.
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

/**
 * A `gh` that answers `pr list` with `rows`, and `pr edit` with `edit` (exit 0 when absent), and
 * records each call.
 */
function gh(rows: unknown[], edit?: string): FakeForge {
  const calls: string[][] = [];
  const run: RunTool = (_file, args) => {
    calls.push([...args]);
    const editing = args[1] === "edit";
    return Promise.resolve({
      code: editing && edit !== undefined ? 1 : 0,
      stdout: editing ? "" : `${JSON.stringify(rows)}\n`,
      stderr: editing ? (edit ?? "") : "",
    });
  };
  return { run, calls };
}

const pr = (base: string) => [
  { number: 7, url: URL, isDraft: false, baseRefName: base },
];

async function look(forge: FakeForge) {
  const asked: PushLook[] = [];
  const looked = await lookBeforePush({
    beforePush: (l) => {
      asked.push(l);
      return Promise.resolve({ events: [] });
    },
    gh: "gh",
    target,
    run: forge.run,
    commit: COMMIT,
  });
  return { asked, looked };
}

describe("the last look before the push", () => {
  it("moves a pull request on another base first, and looks at the base it then has", async () => {
    const forge = gh(pr("release"));
    const { asked, looked } = await look(forge);
    expect(forge.calls.map((c) => c.slice(0, 2))).toEqual([
      ["pr", "list"],
      ["pr", "edit"],
    ]);
    expect(forge.calls[1]).toEqual(["pr", "edit", "7", "--base", "main"]);
    expect(asked).toEqual([{ base: "main", commit: COMMIT }]);
    // The update after the push edits the very pull request, on the base it has now.
    expect(looked).toMatchObject({
      open: { found: { number: 7, base: "main" } },
    });
  });

  it("looks at the base a pull request in a stack keeps, never at one it will not land on", async () => {
    const forge = gh(pr("ofs/t-parent"), "the pull request is part of a stack");
    const { asked, looked } = await look(forge);
    expect(asked).toEqual([{ base: "ofs/t-parent", commit: COMMIT }]);
    expect(looked).toMatchObject({ open: { found: { base: "ofs/t-parent" } } });
  });

  it("stops the delivery when the forge refuses the move for another reason", async () => {
    const forge = gh(pr("release"), "HTTP 500");
    const { asked, looked } = await look(forge);
    expect(asked).toEqual([]);
    expect(looked).toMatchObject({ problem: { cause: "gh-failed" } });
  });

  it("moves nothing when the pull request is on the delivery's base, or there is none", async () => {
    for (const rows of [[], pr("main")]) {
      const forge = gh(rows);
      const { asked } = await look(forge);
      expect(asked).toEqual([{ base: "main", commit: COMMIT }]);
      expect(forge.calls).toHaveLength(1);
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
