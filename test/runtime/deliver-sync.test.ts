/**
 * `x-ofs.deliver.sync` end to end (docs/delivery.md): while a task runs, other pull requests merge
 * into the target branch; before the delivery checks the runtime brings the task's branch up to
 * date with it, runs the checks on the merge and pushes that very commit. A conflict goes back to
 * the implementer through `rework`, and a review follows. The scripted agent, a fake `gh` and a
 * local bare repository as the remote: no network, no model. The second update of a pull
 * request, a failed fetch and a restart are in `deliver-sync-again.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reworkCount, taskFacts } from "../../src/numbers/index.js";
import { BESIDE } from "../helpers/beside.js";
import { git } from "../helpers/delivery.js";
import {
  baseOf,
  checked,
  FEATURE,
  logOf,
  pushed,
  runTask,
  setup,
  syncs,
} from "./deliver-sync-setup.js";
import { cli, present, useTemp } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

/** The conflict: the task and the target change the same file, the target a large file besides. */
const CONFLICT = (visit: number): Record<string, string> =>
  visit === 1 ? { "shared.txt": "ours\n", "feature1.txt": "f\n" } : {};

describe("a delivery that syncs with its target branch", BESIDE, () => {
  it("merges nothing when the target has not moved, and pushes the reviewed commit", async () => {
    const s = await setup(temp, { files: FEATURE });
    const id = await runTask(s);
    const events = logOf(s, id);
    const [sync] = syncs(events);
    expect(syncs(events)).toHaveLength(1);
    expect(sync).toMatchObject({ outcome: "current", target: baseOf(events) });
    expect(pushed(events)).toEqual([sync?.head]);
    expect(checked(events)).toEqual([sync?.head]);
    expect(s.checks()).toEqual([{ head: sync?.head, base: baseOf(events) }]);
    const log = await cli(["log", id], s.opts);
    expect(log.out).toContain("target synced:");
    expect(log.out).toContain("nothing merged");
  });

  it("merges a target that moved, checks the merge and pushes it; the review's diff stays the task's own", async () => {
    let target = "";
    const s = await setup(temp, {
      files: FEATURE,
      // Another pull request merges while the task is being implemented.
      implement: {
        1: () => (target = s.moveMain({ "vendor/big.txt": "x\n".repeat(600) })),
      },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    const [sync] = syncs(events);
    expect(sync).toMatchObject({ outcome: "merged", target, overlap: [] });
    const merged = present(sync?.merged, "the merge commit");
    expect(checked(events)).toEqual([merged]);
    expect(pushed(events)).toEqual([merged]);
    expect(git(s.remote, "rev-parse", `refs/heads/ofs/${id}`)).toBe(merged);
    // The check ran on the merge and was given the merge base with the target as its base.
    expect(s.checks()).toEqual([{ head: merged, base: target }]);
    // The review read the task's own change, before and without the target's files.
    const review = s.drivers.calls().find((c) => c.meta.stage === "review");
    expect(review?.prompt).toContain("feature1.txt");
    expect(review?.prompt).not.toContain("vendor/big.txt");
    // The test plan says what the runtime did with the target.
    const create = present(
      s.gh.calls().find((c) => c.args[1] === "create"),
      "gh pr create",
    ).args;
    const body = readFileSync(
      present(create[create.indexOf("--body-file") + 1], "the body file"),
      "utf8",
    );
    expect(body).toContain("- [x] check check: `node ");
    expect(body).toContain(
      `- [x] main (${target.slice(0, 12)}) merged by the runtime into ${present(sync?.head, "head").slice(0, 12)}; the checks ran on the merge, which changed no file the task changed`,
    );
    const show = await cli(["show", id, "--times"], s.opts);
    expect(show.out).toContain(
      "target syncs (runtime steps, in the runtime's time):",
    );
    expect(show.out).toMatch(
      /deliver #1 attempt 1: merged main \([0-9a-f]{12}\) as [0-9a-f]{12}, .* of it the fetch/,
    );
  });

  it("sends a conflict back to the implementer, who merges; a review follows, then the delivery", async () => {
    let target = "";
    const s = await setup(temp, {
      files: CONFLICT,
      implement: {
        1: () => {
          target = s.moveMain({
            "shared.txt": "theirs\n",
            "vendor/big.txt": "x\n".repeat(600),
          });
        },
        // The repair names the commit; the implementer merges it and resolves the file.
        2: (cwd, prompt) => {
          const sha = present(
            /git merge ([0-9a-f]{40})/.exec(prompt)?.[1],
            "the commit in the repair",
          );
          expect(() => git(cwd, "merge", "-q", "--no-edit", sha)).toThrow();
          writeFileSync(join(cwd, "shared.txt"), "ours and theirs\n");
        },
      },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    const all = syncs(events);
    expect(all.map((p) => p.outcome)).toEqual(["conflict", "current"]);
    expect(all[0]).toMatchObject({ target, conflicts: ["shared.txt"] });
    // No edge led from the delivery back, and the numbers count the task as sent back once.
    expect(
      events.some(
        (e) =>
          e.type === "edge.chosen" &&
          e.payload.to === "implement" &&
          e.payload.from !== "start",
      ),
    ).toBe(false);
    expect(reworkCount(taskFacts(id, events))).toBe(1);
    // The conflict was a rework, with the files and the commit in the repair.
    const repair = s.drivers
      .calls()
      .find((c) => c.meta.stage === "implement" && c.meta.visit === 2);
    expect(repair?.prompt).toContain("conflicts in 1 file, listed below");
    expect(repair?.prompt).toContain('"shared.txt"');
    expect(repair?.prompt).toContain(target);
    expect(events.some((e) => e.type === "task.failed")).toBe(false);
    // A second review read the task's own change: the merge's resolution, not the target's
    // files, so the large target change under vendor/ did not raise the tier to high.
    const risks = events.flatMap((e) =>
      e.type === "risk.computed" ? [e.payload.tier] : [],
    );
    expect(risks).toEqual(["medium", "medium"]);
    const reviews = s.drivers.calls().filter((c) => c.meta.stage === "review");
    expect(reviews).toHaveLength(2);
    expect(reviews[1]?.prompt).toContain("shared.txt");
    expect(reviews[1]?.prompt).not.toContain("vendor/big.txt");
    // Delivered: the branch holds the target, and the pushed commit is the one checked.
    const commit = present(pushed(events)[0], "the pushed commit");
    expect(checked(events)).toEqual([commit]);
    expect(git(s.checkout, "merge-base", "--is-ancestor", target, commit)).toBe(
      "",
    );
  });

  it("merges and checks again when the target moved while the checks ran, before anything is pushed", async () => {
    let target = "";
    const s = await setup(temp, {
      files: FEATURE,
      implement: { 1: () => (target = s.moveDuringCheck({ "o.txt": "o\n" })) },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    const all = syncs(events);
    expect(all.map((p) => [p.outcome, p.recheck])).toEqual([
      ["current", undefined],
      ["merged", true],
    ]);
    expect(all[1]).toMatchObject({ head: all[0]?.head, target });
    const merged = present(all[1]?.merged, "the merge after the checks");
    // The first check ran on the reviewed commit, the second on the merge, which is delivered.
    expect(checked(events)).toEqual([all[0]?.head, merged]);
    expect(pushed(events)).toEqual([merged]);
    const log = await cli(["log", id], s.opts);
    expect(log.out).toContain("the last look before the push");
  });
});
