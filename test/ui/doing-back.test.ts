// @module-tag ordinary
/**
 * Why an agent works again, where another stage than its own sent the work back
 * (`TaskRowView.doing`): a delivery whose check failed, or a command. The rest: `doing.test.ts`.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  type DoingHome,
  openDoingHome,
  type Script,
  turnAt,
} from "./doing-home.js";

let dir: string;
let home: DoingHome;

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-doing-back-")));
  home = await openDoingHome(dir);
});

afterAll(async () => {
  await home?.close();
  rmSync(dir, { recursive: true, force: true });
});

const enters = (task: Script, stage: string, visit: number) =>
  task.write({
    type: "visit.counted",
    payload: { visit, maxVisits: 5 },
    context: { stage },
  });

/** The task was reviewed, and its delivery sends it back: for a failed check, or for a conflict. */
const delivered = (task: Script, failed: boolean) => {
  enters(task, "implement", 1);
  task.turn("implement");
  task.ended("implement", { summary: "Done." });
  task.turn("review");
  task.ended("review", { verdict: "approved" });
  enters(task, "deliver", 1);
  const context = { stage: "deliver", worker: "foreman" };
  if (failed)
    task.write({
      type: "check.ran",
      payload: {
        visit: 1,
        attempt: 1,
        name: "gate",
        command: "node gate.mjs",
        passed: false,
        exitCode: 1,
        timedOut: false,
        durationMs: 10,
        output: task.text("made up"),
      },
      context,
    });
  task.write({
    type: "output.rejected",
    payload: {
      visit: 1,
      attempt: 1,
      reason: "It does not go on.",
      rework: { to: "implement" },
    },
    context,
  });
  enters(task, "implement", 2);
  task.step("running", turnAt("implement", 1, 2));
  task.turn("implement", 1, 2);
};

it("says which check of a delivery sent it back to be fixed, until that was answered", async () => {
  const checked = await home.task("Its delivery failed a check", (task) => {
    delivered(task, true);
    task.runs([]);
  });
  expect(await home.doing(checked)).toMatchObject({
    kind: "agent",
    again: { kind: "check", name: "gate", attempt: 1, of: 3 },
  });
  // A conflict with the base is no check: only where it comes from is said.
  const conflict = await home.task("Its delivery met a conflict", (task) => {
    delivered(task, false);
    task.runs([]);
  });
  expect(await home.doing(conflict)).toHaveProperty("again", {
    kind: "stage",
    from: "deliver",
  });
  const answered = await home.task("Its delivery was mended", (task) => {
    delivered(task, true);
    task.ended("implement", { summary: "Mended." });
    enters(task, "deliver", 2);
    task.turn("implement", 1, 3);
    task.runs([]);
  });
  expect(await home.doing(answered)).not.toHaveProperty("again");
});

it("says which stage sent it back where a command did", async () => {
  const id = await home.task("Its landing sent it back", (task) => {
    for (const [stage, visit] of [
      ["implement", 1],
      ["land", 1],
      ["implement", 2],
    ] as const)
      enters(task, stage, visit);
    task.step("running", turnAt("implement", 1, 2));
    task.turn("implement", 1, 2);
    task.runs([]);
  });
  expect(await home.doing(id)).toHaveProperty("again", {
    kind: "stage",
    from: "land",
  });
});
