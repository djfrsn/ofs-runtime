// @module-tag data
/**
 * What the page of a task is told of its rounds (docs/execution.md, "Rounds"): how far the task was
 * in its factory's states when each earlier one ended, and why the next began.
 */
import { expect, it } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { closeBeforeRemoval, useTemp } from "../runtime/helpers.js";
import { FACTORY, statesHome } from "../runtime/states-kit.js";
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();

async function landedTask(states?: []) {
  const s = await statesHome(temp, states);
  const task = await s.landed(s.commit());
  const home = new ReadHome({ env: s.env });
  const server = await startUiServer({ home, port: 0, webRoot: PAGE_ROOT });
  closeBeforeRemoval(async () => {
    await server.close();
    home.close();
  });
  const read = async () =>
    (await json<TaskResponse>(server.port, `/api/task/${task}`)).task;
  const ok = async (...args: string[]) => {
    const done = await s.run(args);
    expect(done.code, done.out + done.err).toBe(0);
  };
  return { task, read, ok, commit: s.commit };
}

it("a task that was never opened again has no rounds", async () => {
  const { read } = await landedTask();
  expect(await read()).not.toHaveProperty("rounds");
});

it("an earlier round keeps the states it reached and the mark that failed after its end; the round under way says why it began", async () => {
  const { task, read, ok, commit } = await landedTask();
  await ok(
    "mark",
    "main-checks",
    "red",
    "--commit",
    commit(),
    "--task",
    task,
    "--note",
    "2 of 214 failed",
    "--factory",
    FACTORY,
  );
  await ok(
    "reopen",
    task,
    "--from",
    "build",
    "--no-run",
    "--note",
    "The search is slow",
  );
  const { rounds = [], states } = await read();
  expect(rounds).toHaveLength(2);
  expect(rounds[0]).toMatchObject({
    round: 1,
    end: "completed",
    states: { reached: "Merged" },
  });
  expect(rounds[0]).not.toHaveProperty("reason");
  expect(rounds[0]?.states?.states[2]?.parts[0]).toMatchObject({
    name: "main-checks",
    is: "failed",
    reason: "2 of 214 failed",
  });
  expect(rounds[1]).toMatchObject({ round: 2, reason: "The search is slow" });
  // How far the task is now is said once, by the task.
  expect(rounds[1]).not.toHaveProperty("states");
  expect(states?.states[2]?.parts[0]?.is).toBe("open");
});

it("the rounds of a task without states say none", async () => {
  const { task, read, ok } = await landedTask([]);
  await ok(
    "reopen",
    task,
    "--from",
    "build",
    "--no-run",
    "--note",
    "Once more",
  );
  const { rounds = [] } = await read();
  expect(rounds.map(({ round }) => round)).toEqual([1, 2]);
  expect(rounds.some((one) => "states" in one)).toBe(false);
});
