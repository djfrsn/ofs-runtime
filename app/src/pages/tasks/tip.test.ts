import { expect, test } from "vitest";
import { madeUpId } from "../../data/made-up.ts";
import { listOf } from "./model.ts";
import { readTasks, tasksPath, type TaskData } from "./reads.ts";
import { BLOCKED, FINISHED, ONE_OF_EACH, RUNNER_STOPPED } from "./seed.ts";

const FACTORY = madeUpId("storefront", 0);

const dataOf = (answers: ReadonlyMap<string, unknown>) =>
  readTasks(answers.get(tasksPath(FACTORY)));

const EACH = dataOf(ONE_OF_EACH);

const saidIn = (answers: ReadonlyMap<string, unknown>, id: string) =>
  listOf(dataOf(answers))
    .find(({ row }) => row.id === id)
    ?.row.tip?.();

/** What a task says that is like the running one but for this. */
const saidOf = (other: Partial<TaskData>) =>
  listOf({
    ...EACH,
    tasks: EACH.tasks
      .filter(({ id }) => id === "t-run")
      .map((one) => Object.assign({}, one, other)),
  })[0]?.row.tip?.();

test("a running task says since when, its stage and its cost so far", () => {
  expect(saidIn(ONE_OF_EACH, "t-run")).toEqual({
    state: "Running",
    when: "for 9m",
    why: undefined,
    facts: [
      { name: "Stage", text: "Implement", detail: undefined },
      { name: "Cost so far", text: "$0.71", detail: undefined },
    ],
  });
  expect(saidIn(ONE_OF_EACH, "t-review")?.facts).toContainEqual({
    name: "Sent back",
    text: "2 times",
  });
  expect(saidIn(ONE_OF_EACH, "t-again")?.facts).toContainEqual({
    name: "Sent back",
    text: "once",
  });
});

test("how long is said in words that fit it, and not at all where the server does not say", () => {
  const { now } = EACH;
  const before = (hours: number) =>
    new Date(Date.parse(now) - hours * 3_600_000).toISOString();
  expect(saidOf({ statusSince: now })?.when).toBe("for less than a minute");
  expect(saidOf({ statusSince: before(30) })?.when).toBe("for a day");
  expect(saidOf({ statusSince: undefined })?.when).toBeUndefined();
  const done = { status: "completed", finishedAt: now };
  expect(saidOf(done)?.when).toBe("just now");
  expect(saidOf({ ...done, finishedAt: undefined })?.when).toBeUndefined();
});

test("a task that waits says what for", () => {
  expect(saidIn(ONE_OF_EACH, "t-gate")).toMatchObject({
    state: "Waiting on you",
    when: "for 6m",
    why: "For an answer to its open gate",
  });
  expect(saidIn(ONE_OF_EACH, "t-gate")?.facts).toContainEqual({
    name: "Cost so far",
    text: "≥ $0.38",
    detail: "A lower bound: 2 turns reported no cost",
  });
  expect(saidIn(BLOCKED, "t-blocked")).toMatchObject({
    state: "Blocked",
    why: "For a decision its worker asked for",
  });
  expect(saidIn(ONE_OF_EACH, "t-retry")).toMatchObject({
    when: "waiting to run again for 20m",
    why: "landing: 2 checks of the pull request are not done",
  });
  expect(saidOf({ status: "waiting_retry" })?.why).toBe(
    "Its stage's command asked to be run again later",
  );
  expect(saidOf({ waiting: "for 2 work units to run check" })?.why).toBe(
    "Waits for 2 work units to run check",
  );
  expect(saidIn(ONE_OF_EACH, "t-queued")?.why).toBe(
    "It waits for a free slot of the runner",
  );
  expect(saidIn(RUNNER_STOPPED, "t-run")?.why).toMatch(/^It was running when/);
  // Since when it is held is not in the answer.
  const held = saidIn(ONE_OF_EACH, "t-held");
  expect(held?.why).toBe("The factory's files changed since it started");
  expect(held?.when).toBeUndefined();
});

test("a task that ended says when and how, and one that failed why", () => {
  expect(saidIn(ONE_OF_EACH, "t-failed")).toMatchObject({
    state: "Failed",
    when: "yesterday",
    why: "the check unit-tests failed 3 times",
  });
  expect(saidOf({ status: "failed" })?.why).toBe("No reason is recorded");
  expect(saidIn(FINISHED, "t-found")?.why).toBe(
    "Resolved by the factory. the visit limit of review was reached",
  );
  expect(saidIn(ONE_OF_EACH, "t-done")).toMatchObject({
    when: "1h ago",
    why: "The factory finished it",
  });
  expect(saidIn(ONE_OF_EACH, "t-resolved")).toMatchObject({
    state: "Finished by hand",
    when: "2d ago",
    why: "Failed at Implement. Finished by release-desk: finished the last check by hand",
  });
  expect(saidIn(ONE_OF_EACH, "t-resolved")?.facts).toContainEqual({
    name: "Stepped in",
    text: "people, 3 times",
  });
  expect(saidIn(ONE_OF_EACH, "t-cancelled")?.why).toBe("A person cancelled it");
});
