/**
 * The reasoning level at the session: a level the agent does not offer fails the turn with the
 * list it does offer. A level is never checked against a list of the runtime's own (each agent
 * has its own words for it, and a task can ask for one per run with `ofs run --effort`), so this
 * turn is where a wrong one is caught. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir) },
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
