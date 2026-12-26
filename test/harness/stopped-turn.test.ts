// @module-tag data
/** A turn cut by a stop of its task, through the real driver: its conversation goes on when it is asked again. */
import { describe, expect, it, type TestContext } from "vitest";
import { TaskStoppedError } from "../../src/exec/task-stopped.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { makeDriver, newKey, state, work } from "./driver-kit.js";
import { mockAdapter, turn } from "./helpers.js";

/** A first turn that is aborted for `reason` once the agent works on it. */
async function cutTurn(test: TestContext, reason: Error) {
  const sessions = new MemorySessionTable();
  const cut = new AbortController();
  const adapter = mockAdapter(state.dir);
  const driver = makeDriver(test, adapter, {
    sessions,
    onEvent: (event) => {
      if (event.type === "text" && event.text === "ready") cut.abort(reason);
    },
  });
  const sessionKey = newKey();
  await expect(
    driver.runTurn(
      turn(work.dir, "@sleep ready", { sessionKey, signal: cut.signal }),
    ),
  ).rejects.toMatchObject({ code: "cancelled" });
  await driver.close();
  return {
    sessions,
    sessionKey,
    next: makeDriver(test, adapter, { sessions }),
  };
}

describe("a first turn that was cut", () => {
  it("is asked again in its conversation after a stop of its task, by another process", async (test) => {
    const { sessions, sessionKey, next } = await cutTurn(
      test,
      new TaskStoppedError("t-abc123"),
    );
    const before = sessions.get(sessionKey)?.sessionId;
    expect(before).toBeDefined();
    const result = await next.runTurn(
      turn(work.dir, "@history", { sessionKey }),
    );
    expect(result).toMatchObject({ sessionId: before, resumed: true });
    // The conversation holds what the cut turn was asked.
    expect(JSON.parse(result.text)).toEqual([
      expect.stringContaining("@sleep ready"),
    ]);
  });

  it("begins a new conversation after any other abort, as before", async (test) => {
    const { sessions, sessionKey } = await cutTurn(
      test,
      new Error("cancelled"),
    );
    expect(sessions.get(sessionKey)).toBeUndefined();
  });
});
