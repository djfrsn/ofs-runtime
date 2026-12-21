/**
 * The words of a target sync (`deliver.synced`, docs/delivery.md): the line `ofs log` prints for
 * each outcome, the line of the pull request's test plan, and the repair a conflict asks for.
 */
import { describe, expect, it } from "vitest";
import type { DeliverSpec } from "../../src/deliver/settings.js";
import { describeSync, syncPlanLine } from "../../src/deliver/sync-log.js";
import type { DeliverSyncedPayload } from "../../src/deliver/sync-types.js";
import { conflictRepair, syncDue } from "../../src/exec/delivery-sync.js";

const HEAD = "1".repeat(40);
const TARGET = "2".repeat(40);
const MERGED = "3".repeat(40);

const at = { visit: 1, attempt: 1, base: "main", durationMs: 12 };

function sync(more: Partial<DeliverSyncedPayload>): DeliverSyncedPayload {
  return { ...at, outcome: "current", head: HEAD, target: TARGET, ...more };
}

const plan = (p: DeliverSyncedPayload, delivered: string) =>
  syncPlanLine([{ type: "deliver.synced", payload: p }], delivered);

describe("the log line of a sync", () => {
  it("says what came of it, for every outcome", () => {
    expect(describeSync(sync({ fetchMs: 40 }))).toBe(
      `target synced: ${HEAD.slice(0, 12)} already holds main (${TARGET.slice(0, 12)}); nothing merged, fetch 40 ms`,
    );
    expect(
      describeSync(sync({ outcome: "merged", merged: MERGED, overlap: [] })),
    ).toContain("the merge brought in no file the task changed");
    expect(
      describeSync(
        sync({
          outcome: "merged",
          merged: MERGED,
          overlap: ["a.ts"],
          overlapCount: 3,
        }),
      ),
    ).toContain(
      "files both sides changed, merged by git without a conflict: a.ts and 2 more",
    );
    expect(
      describeSync(
        sync({ outcome: "conflict", conflicts: ["a.ts", "b.ts"], again: true }),
      ),
    ).toBe(
      `target sync conflicts: merging main (${TARGET.slice(0, 12)}) into ${HEAD.slice(0, 12)} conflicts in a.ts, b.ts; the merge was abandoned and the work goes back through rework; a merge an earlier process left unrecorded was set aside first`,
    );
    const failed: DeliverSyncedPayload = {
      ...at,
      outcome: "failed",
      head: HEAD,
      reason: "no network",
    };
    expect(describeSync(failed)).toBe(
      "target not synced: no network; the delivery goes on without it",
    );
    expect(describeSync(sync({ outcome: "skipped", reason: "stacked" }))).toBe(
      "target not synced: stacked",
    );
  });
});

describe("the test plan's line of a sync", () => {
  it("ticks a branch that held the target, and a merge that touched nothing of the task", () => {
    expect(plan(sync({}), HEAD)).toEqual({
      done: true,
      text: `up to date with main (${TARGET.slice(0, 12)}): nothing to merge`,
    });
    expect(
      plan(sync({ outcome: "merged", merged: MERGED, overlap: [] }), MERGED)
        ?.done,
    ).toBe(true);
  });

  it("leaves files git merged on both sides for a person, escaped as the description escapes", () => {
    const line = plan(
      sync({ outcome: "merged", merged: MERGED, overlap: ["<b>@team.md"] }),
      MERGED,
    );
    expect(line?.done).toBe(false);
    expect(line?.text).toContain("left for a person");
    expect(line?.text).not.toContain("<b>");
    expect(line?.text).not.toContain("@team");
  });

  it("says a sync that did not happen, and nothing for another commit or no sync", () => {
    expect(
      plan(sync({ outcome: "failed", reason: "the fetch failed" }), HEAD),
    ).toEqual({
      done: false,
      text: "not brought up to date with its target branch: the fetch failed",
    });
    expect(plan(sync({}), MERGED)).toBeUndefined();
    expect(syncPlanLine([], HEAD)).toBeUndefined();
  });
});

describe("the executor's side of a sync", () => {
  const off: DeliverSpec = {
    rework: "implement",
    draft: false,
    review: false,
    ready: false,
  };
  const spec: DeliverSpec = { ...off, sync: true };
  const checks = { stage: "deliver", visit: 1, attempt: 1, index: 0 };

  it("is due before the first check of a stage that asks for it beside rework", () => {
    expect(syncDue(spec, checks, [])).toBe(true);
    expect(syncDue(spec, { ...checks, index: 1 }, [])).toBe(false);
    expect(syncDue(off, checks, [])).toBe(false);
    expect(syncDue(undefined, checks, [])).toBe(false);
  });

  it("asks the implementer to merge the target's commit by its id, never to rebase", () => {
    const text = conflictRepair(
      sync({ outcome: "conflict", conflicts: ["a.ts"], conflictCount: 2 }),
    );
    expect(text).toContain(
      `The target branch main is at ${TARGET}, and merging it into the task's branch conflicts in a.ts and 1 more.`,
    );
    expect(text).toContain(`git merge ${TARGET}`);
    expect(text).toContain("Do not rebase");
  });
});
