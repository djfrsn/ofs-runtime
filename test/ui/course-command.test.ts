/** Whether a command's visit made a commit, as the page of a task reads it (`course-command.ts`). */
import { expect, it } from "vitest";
import type { VisitEvent } from "../../src/numbers/index.js";
import { foldCourse } from "../../src/ui/server/api/course.js";
import type { CourseVisitView } from "../../src/ui/server/api/course-types.js";

const event = (
  minute: number,
  type: string,
  stage: string,
  payload: VisitEvent["payload"],
): VisitEvent => ({
  type,
  time: `2026-12-01T10:0${minute}:00.000Z`,
  stage,
  id: `e-${minute}`,
  payload,
});

function fold(events: readonly VisitEvent[]): CourseVisitView[] {
  const visits: CourseVisitView[] = [];
  for (const [index, one] of events.entries())
    foldCourse(visits, one, index + 1);
  return visits;
}

it("says of a command whether a commit was made in its visit, by the runtime or by itself", () => {
  const visit = (
    stage: string,
    ends: string,
    ...between: readonly VisitEvent[]
  ) => [
    event(1, "stage.started", stage, { visit: 1, headCommit: "aaa" }),
    event(2, "command.started", stage, { command: "note", run: 1 }),
    ...between,
    event(4, "stage.ended", stage, { visit: 1, headCommit: ends }),
  ];
  const visits = fold([
    ...visit("nothing", "aaa"),
    ...visit("by-itself", "bbb"),
    ...visit(
      "left",
      "aaa",
      event(3, "workspace.committed", "left", { commit: "bbb" }),
    ),
  ]);
  expect(visits.map((one) => [one.stage, one.command?.committed])).toEqual([
    ["nothing", false],
    ["by-itself", true],
    ["left", true],
  ]);
  // A visit without a command says nothing of it: its own answer lists its commits.
  const [agent] = fold([
    event(1, "stage.started", "work", { visit: 1, headCommit: "aaa" }),
    event(2, "stage.ended", "work", { visit: 1, headCommit: "bbb" }),
  ]);
  expect(agent?.command).toBeUndefined();
});
