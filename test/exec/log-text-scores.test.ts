/**
 * The lines of `ofs log` for a grade that is not shown and for a second judgement
 * (docs/measure.md, "Hidden until validated" and "The same label twice").
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { newEvent, type NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { renderLogText } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-log-score-")));
const store = Store.open(
  { name: "log-factory", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

function render(taskId: string, events: NewEvent[]): string[] {
  const stored = store.append(taskId, events, { runId: rootRunId(taskId) });
  return renderLogText(stored, { deterministic: true }).trimEnd().split("\n");
}

const target = { kind: "task" as const };
const hidden = {
  why: "no agreement record yet",
  graded: 7,
  labelled: 3,
  needs: 20,
  cost: "cost $0.2800",
};
const grade = {
  scorer: "Clarity",
  slug: "clarity",
  target,
  label: "unclear",
  score: 0,
  passed: false,
  reason: "the last part is missing",
  rubricDigest: "d",
  attempts: 1,
};
const again = { ...grade, run: "r1", of: 10, first: "e-000001", same: false };

it("says of a hidden grade that the task was graded, why it is hidden and what may be known", () => {
  const lines = render("t-logs01", [
    newEvent("score.recorded", {
      ...grade,
      passingScore: 0.5,
      validated: false,
      hidden,
    }),
    newEvent("score.repeated", { ...again, hidden }),
  ]);
  expect(lines).toEqual([
    "score Clarity on task: graded; the grade is hidden: no agreement record yet (7 graded, cost $0.2800, 3 of 20 labels done)",
    "score Clarity on task judged a second time: another label",
  ]);
});

it("gives the label of a second judgement where the grade is shown", () => {
  expect(render("t-logs02", [newEvent("score.repeated", again)])).toEqual([
    "score Clarity on task judged a second time: another label (unclear)",
  ]);
});
