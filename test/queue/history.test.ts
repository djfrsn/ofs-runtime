// @module-tag data
/** Which changes the history of one task has (`src/queue/history.ts`). */
import { describe, expect, it } from "vitest";
import { isAbout } from "../../src/queue/history.js";
import { deleteLane } from "../../src/queue/lanes.js";
import { useTemp } from "../runtime/helpers.js";
import { openQueue } from "./helpers.js";

const temp = useTemp();
const MAIN = { lane: "Main" };

describe("the history of a task", () => {
  it("AC9: tells of one task what it says and each time its place changed", () => {
    const q = openQueue(temp("history"));
    q.lane("Main");
    q.lane("Side");
    for (const key of ["X-a", "X-b", "X-c"]) q.add(key, MAIN);
    const of = (key: string) =>
      q.store.queue
        .changes()
        .filter((change) => isAbout(change, key))
        .map(({ summary }) => summary);
    q.move(["X-b"], "top");
    q.move(["X-b"], "backlog");
    q.move(["X-b"], { lane: "Side", front: false });
    q.act("delete-lane", (queue) => deleteLane(queue, "Side"));
    expect(of("X-b")).toEqual([
      "added X-b to Main",
      "moved X-b to the top of Main",
      "moved X-b to the Backlog",
      "moved X-b to Side",
      "deleted the lane Side; 1 task moved to the Backlog: X-b",
    ]);
    // Only what put X-b before it was about its place too.
    expect(of("X-a")).toHaveLength(2);
    expect(of("X-c")).toEqual(["added X-c to Main"]);
  });
});
