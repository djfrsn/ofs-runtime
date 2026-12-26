// @module-tag protection
/**
 * A task that lands on another branch than the one it starts from (docs/delivery.md, "The branch of
 * a task"): from `ofs run --lands-in` to the landing, and what is refused before a task is made.
 */
import { expect, it } from "vitest";
import { taskStart, taskTarget } from "../../src/deliver/state.js";
import { type EventOf, newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { workLog } from "../../src/exec/rounds.js";
import { Store } from "../../src/exec/store.js";
import { git } from "../helpers/delivery.js";
import { gateIdFrom, present, taskIdFrom, useTemp } from "./helpers.js";
import { branchSetup, payloadOf } from "./task-branch-kit.js";

const NAME = "branch-factory";
const temp = useTemp();

it("AC2: starts from the first branch, and lands on the second", async () => {
  const at = await branchSetup(temp);
  const epic = git(at.remote, "rev-parse", "epic");
  const ran = await at.run(
    "Add file one",
    "--branch",
    "epic",
    "--lands-in",
    "develop",
  );
  const task = taskIdFrom(ran.out);
  const events = at.events(task);
  expect(payloadOf(events, "task.created")).toMatchObject({
    startBranch: "epic",
    targetBranch: "develop",
  });
  expect(payloadOf(events, "workspace.prepared")).toMatchObject({
    baseCommit: at.epic,
  });
  expect(payloadOf(events, "deliver.synced")).toMatchObject({
    base: "develop",
  });
  expect(payloadOf(events, "deliver.pull_request")).toMatchObject({
    base: "develop",
  });
  expect(await at.show(task)).toContain(
    "target branch: develop (lands on it; starts from epic)",
  );
  const landed = await at.ofs("answer", gateIdFrom(ran.out), "ship");
  expect(landed.code, landed.out + landed.err).toBe(0);
  expect(at.files("develop")).toEqual(
    expect.arrayContaining(["develop.md", "one.txt", "second.md"]),
  );
  expect(git(at.remote, "rev-parse", "epic")).toBe(epic);
}, 60_000);

it("a start that is not named is the usual branch, and the same branch twice is one", async () => {
  const at = await branchSetup(temp);
  const created = async (...args: string[]) => {
    const { out } = await at.run("Add file one", ...args, "--detach");
    return payloadOf(at.events(taskIdFrom(out)), "task.created");
  };
  expect(await created("--lands-in", "epic")).toMatchObject({
    startBranch: "main",
    targetBranch: "epic",
  });
  for (const args of [
    ["--branch", "epic", "--lands-in", "epic"],
    ["--branch", "epic"],
  ]) {
    const same = await created(...args);
    expect(same).toMatchObject({ targetBranch: "epic" });
    expect(same).not.toHaveProperty("startBranch");
  }
}, 60_000);

it.each([
  [["--branch", "epic", "--lands-in", "develpo"], "close to it: develop"],
  [["--branch", "auto", "--lands-in", "epic"], "--lands-in: it cannot be"],
  [["--onto", "t-abcd12", "--lands-in", "epic"], "--lands-in: it cannot be"],
])("refuses %j before a task is made", async (args, says) => {
  const at = await branchSetup(temp);
  const refused = await at.run("Add file one", ...args);
  expect(refused.code).toBe(2);
  expect(refused.err).toContain(says);
  expect(await at.tasks()).toEqual([]);
});

it("a round after the landing starts from the branch the change landed on", async () => {
  const at = await branchSetup(temp);
  const { out } = await at.run(
    "Add file one",
    "--branch",
    "epic",
    "--lands-in",
    "develop",
    "--detach",
  );
  const task = taskIdFrom(out);
  const events = at.events(task);
  expect([taskStart(events), taskTarget(events)]).toEqual(["epic", "develop"]);
  const created = events.find(
    (event): event is EventOf<"task.created"> => event.type === "task.created",
  );
  const store = Store.open(
    { name: NAME, root: at.factory },
    { env: { OFS_HOME: at.home } },
  );
  const reopened = newEvent("task.reopened", {
    round: 2,
    from: "implement",
    reason: "again",
    ended: "completed",
    again: ["implement"],
    branch: "ofs/again",
    target: "develop",
    by: "human",
    channel: "cli",
    position: present(created, "task.created").payload.position,
  });
  store.append(task, [reopened], { runId: rootRunId(task) });
  store.close();
  const now = workLog(at.events(task));
  expect([taskStart(now), taskTarget(now)]).toEqual(["develop", "develop"]);
});

const FOUND = ["returned", "--found", "the file is empty", "--fix"];

it("a fix of a change that landed on a branch starts from and lands on that branch", async () => {
  const at = await branchSetup(temp);
  const ran = await at.run("Add file one", "--branch", "epic");
  await at.ofs("answer", gateIdFrom(ran.out), "ship");
  const fixed = await at.ofs("qa", taskIdFrom(ran.out), ...FOUND);
  expect(fixed.code, fixed.out + fixed.err).toBe(0);
  const fix = /queued task (\S+)/.exec(fixed.out)?.[1] ?? "";
  expect(payloadOf(at.events(fix), "task.created")).toMatchObject({
    targetBranch: "epic",
  });
}, 60_000);

it("a fix starts from the usual branch when the one its cause landed on is gone", async () => {
  const at = await branchSetup(temp);
  const ran = await at.run("Add file one", "--branch", "epic");
  await at.ofs("answer", gateIdFrom(ran.out), "ship");
  git(at.remote, "branch", "-D", "epic");
  const fixed = await at.ofs("qa", taskIdFrom(ran.out), ...FOUND);
  expect(fixed.code, fixed.out + fixed.err).toBe(0);
  const fix = /queued task (\S+)/.exec(fixed.out)?.[1] ?? "";
  expect(payloadOf(at.events(fix), "task.created")).not.toHaveProperty(
    "targetBranch",
  );
}, 60_000);
