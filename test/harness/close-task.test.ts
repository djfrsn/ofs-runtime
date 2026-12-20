/**
 * `AcpAgentDriver.closeTask`: the agent processes that only one task's turns used are stopped
 * when a run of that task ends, the processes of other tasks keep running, and the task's next
 * turn starts a new process and loads its recorded session (docs/harness.md).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { alive, mockAdapter, tempDir, turn } from "./helpers.js";

let one: ReturnType<typeof tempDir>;
let two: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
let driver: AcpAgentDriver;

beforeEach(() => {
  one = tempDir("one");
  two = tempDir("two");
  state = tempDir("state");
  driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir) },
    sessions: new MemorySessionTable(),
  });
});

afterEach(async () => {
  await driver.close();
  for (const dir of [one, two, state]) dir.cleanup();
});

const pidOf = async (cwd: string, taskId: string): Promise<number> =>
  Number(
    (
      await driver.runTurn(
        turn(cwd, "@pid", { taskId, sessionKey: `${taskId}:coder` }),
      )
    ).text,
  );

describe("closing a task's agent processes", () => {
  it("stops the processes of that task and of no other", async () => {
    const first = await pidOf(one.dir, "task-1");
    const second = await pidOf(two.dir, "task-2");
    expect(first).not.toBe(second);
    await driver.closeTask("task-1");
    expect(alive(first)).toBe(false);
    expect(alive(second)).toBe(true);
    // Closing it again, or a task that never had a turn, does nothing.
    await driver.closeTask("task-1");
    await driver.closeTask("task-9");
    expect(alive(second)).toBe(true);
  });

  it("the task's next turn starts a new process and loads its session", async () => {
    const before = await pidOf(one.dir, "task-1");
    await driver.closeTask("task-1");
    const next = await driver.runTurn(turn(one.dir, "@pid"));
    expect(Number(next.text)).not.toBe(before);
    expect(next.resumed).toBe(true);
  });

  it("keeps a process two tasks share until both are closed", async () => {
    const shared = await pidOf(one.dir, "task-1");
    expect(await pidOf(one.dir, "task-2")).toBe(shared);
    await driver.closeTask("task-1");
    expect(alive(shared)).toBe(true);
    await driver.closeTask("task-2");
    expect(alive(shared)).toBe(false);
  });
});
