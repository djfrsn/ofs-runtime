/**
 * The reasoning level at the session: a level the agent does not offer fails the turn with the
 * list it does offer. A level is never checked against a list of the runtime's own (each agent
 * has its own words for it, and a task can ask for one per run with `ofs run --effort`), so this
 * turn is where a wrong one is caught. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { mockAdapter, tempDir, turn, worker } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(
  options: Partial<AcpAgentDriverOptions> = {},
  agentEnv: Record<string, string> = {},
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir, {}, agentEnv) },
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: process.env["HOME"] ?? "",
    },
    ...options,
  });
  drivers.push(driver);
  return driver;
}

async function rejection(promise: Promise<unknown>): Promise<HarnessError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HarnessError);
    if (error instanceof HarnessError) return error;
  }
  throw new Error("expected the turn to fail");
}

describe("the reasoning level of a session", () => {
  it("is selected when the agent offers it", async () => {
    const result = await makeDriver().runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large", reasoningLevel: "high" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "high" });
  });

  // A task keeps its level for every session of its worker, and a session the runtime reopens
  // (`session/load`, after the process that opened it is gone) is selected again on the loaded
  // session: without that, a task continued by `ofs resume` or past a gate would silently drop it.
  it("is selected again on a session the runtime reopens", async () => {
    const table = new MemorySessionTable();
    const events: HarnessEvent[] = [];
    const asked = worker({}, { model: "mock-large", reasoningLevel: "high" });
    const first = makeDriver({ sessions: table });
    await first.runTurn(turn(work.dir, "@config", { worker: asked }));
    const sessionId = table.get("task-1:coder")?.sessionId;
    await first.close();

    const second = makeDriver({
      sessions: table,
      onEvent: (event) => events.push(event),
    });
    const result = await second.runTurn(
      turn(work.dir, "@config", { worker: asked }),
    );
    expect(result.resumed).toBe(true);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "session", action: "load", sessionId }),
    );
    expect(JSON.parse(result.text)).toMatchObject({
      model: "mock-large",
      effort: "high",
    });
  });

  // ACP lets `session/load` report fewer config options than `session/new` did. A loaded session
  // that cannot be put on the level the task asks for is not one to run the turn on: the driver
  // opens a fresh conversation instead (with the replay context), rather than failing a task that
  // started fine and is only being continued (decision D-run-5).
  it("opens a fresh session when a loaded one no longer offers the option", async () => {
    const table = new MemorySessionTable();
    const events: HarnessEvent[] = [];
    const asked = worker({}, { model: "mock-large", reasoningLevel: "extra" });
    // The first session reports every option, so the task starts at the level it asked for.
    const first = makeDriver({ sessions: table });
    const started = await first.runTurn(
      turn(work.dir, "@config", { worker: asked }),
    );
    expect(JSON.parse(started.text)).toMatchObject({
      model: "mock-large",
      effort: "extra",
    });
    const sessionId = table.get("task-1:coder")?.sessionId;
    await first.close();

    // The same agent, now answering `session/load` without the reasoning option.
    const second = makeDriver(
      { sessions: table, onEvent: (event) => events.push(event) },
      { MOCK_LOAD: "no-effort" },
    );
    const result = await second.runTurn(
      turn(work.dir, "@config", {
        worker: asked,
        replayContext: "earlier: chose plan B",
      }),
    );
    // The load was given up on, and the new session took the level and the replay context.
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "load-failed",
        sessionId,
        message: expect.stringContaining("offers no reasoning level option"),
      }),
    );
    expect(result.resumed).toBe(false);
    expect(table.get("task-1:coder")?.sessionId).not.toBe(sessionId);
    expect(JSON.parse(result.text)).toMatchObject({
      model: "mock-large",
      effort: "extra",
    });
    // The work goes on where it left off: the fresh session is a new conversation, so what
    // happened before has to reach it in its first prompt, or the turn starts from nothing.
    const echoed = await second.runTurn(
      turn(work.dir, "@history", { worker: asked }),
    );
    expect(echoed.resumed).toBe(true);
    const earlier = z.array(z.string()).parse(JSON.parse(echoed.text)).join("");
    expect(earlier).toContain("earlier: chose plan B");
    expect(earlier).toContain("<earlier-context>");
  });

  // The abandoned session is closed before the replacement is opened, and an agent that
  // advertises `session/close` and never answers it must not take the recovery down with it: the
  // request times out, the client closes the process, and there is then nothing to open a fresh
  // session on. What the person is told is the configuration failure, not a closed connection.
  it("reports the configuration failure when closing the old session kills the process", async () => {
    const table = new MemorySessionTable();
    const asked = worker({}, { model: "mock-large", reasoningLevel: "extra" });
    const first = makeDriver({ sessions: table }, { MOCK_CLOSE: "hang" });
    await first.runTurn(turn(work.dir, "@config", { worker: asked }));
    await first.close();

    const second = makeDriver(
      // The close request is the one that hangs; a short timeout keeps the test quick.
      { sessions: table, requestTimeoutMs: 300 },
      { MOCK_LOAD: "no-effort", MOCK_CLOSE: "hang" },
    );
    const error = await rejection(
      second.runTurn(turn(work.dir, "@config", { worker: asked })),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain("offers no reasoning level option");
  });

  it("fails the turn with the list the agent offers when it does not offer it", async () => {
    const error = await rejection(
      makeDriver().runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large", reasoningLevel: "ultra" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    // The list is the one that model offers: `mock-large` has the extra level, `mock-small` not.
    expect(error.message).toContain(
      "does not offer reasoning level `ultra`. It offers: low, high, extra.",
    );
  });
});
