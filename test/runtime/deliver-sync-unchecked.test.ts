// @module-tag protection
/**
 * `x-ofs.deliver.sync` on a stage without checks (docs/delivery.md): the target is taken in, a
 * conflict goes back through `rework`, and only the clean commit found after the sync is pushed.
 * The setup is the one of `deliver-sync.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { git } from "../helpers/delivery.js";
import {
  checked,
  FEATURE,
  logOf,
  pushed,
  runTask,
  setup,
  syncs,
} from "./deliver-sync-setup.js";
import { present, useTemp } from "./helpers.js";

const temp = useTemp("file");

const CONFLICT = (visit: number): Record<string, string> =>
  visit === 1 ? { "shared.txt": "ours\n", "feature1.txt": "f\n" } : {};

describe("a delivery that syncs and has no check", BESIDE, () => {
  it("takes the target in also when the delivery has no check, and pushes the merge", async () => {
    let target = "";
    const s = await setup(temp, {
      files: FEATURE,
      limits: { unchecked: true },
      implement: { 1: () => (target = s.moveMain({ "o.txt": "o\n" })) },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    const [sync] = syncs(events);
    expect(sync).toMatchObject({ outcome: "merged", target });
    expect(pushed(events)).toEqual([sync?.merged]);
    expect(checked(events)).toEqual([]);
  });

  it("sends a conflict to the implementer also when the delivery has no check", async () => {
    let target = "";
    const s = await setup(temp, {
      files: CONFLICT,
      limits: { unchecked: true },
      implement: {
        1: () => (target = s.moveMain({ "shared.txt": "theirs\n" })),
        2: (cwd) => {
          expect(() => git(cwd, "merge", "-q", "--no-edit", target)).toThrow();
          writeFileSync(join(cwd, "shared.txt"), "ours and theirs\n");
        },
      },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    expect(syncs(events).map((p) => p.outcome)).toEqual([
      "conflict",
      "current",
    ]);
    const reviews = s.drivers.calls().filter((c) => c.meta.stage === "review");
    expect(reviews).toHaveLength(2);
    const commit = present(pushed(events)[0], "the pushed commit");
    expect(git(s.checkout, "merge-base", "--is-ancestor", target, commit)).toBe(
      "",
    );
  });
});
