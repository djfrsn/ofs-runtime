/**
 * The reasoning level a turn reports: read back from the adapter's `reasoningVia` option once
 * the session is configured, `selected` when the worker set a level and `default` when the
 * agent's own stands, and absent when the agent offers no such option. A session the runtime
 * loads again reports it again. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import { reportedReasoning } from "../../src/harness/session-setup.js";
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

describe("the reasoning level a turn reports", () => {
  it("is the selected level when the worker sets one", async () => {
    const result = await makeDriver().runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
  });

  it("is the agent's own level, as its default, when the worker sets none", async () => {
    const result = await makeDriver().runTurn(turn(work.dir, "@config"));
    // The mock agent opens every session on `low`.
    expect(result.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("is absent when the agent offers no reasoning option", async () => {
    const result = await makeDriver({}, { MOCK_EFFORT: "0" }).runTurn(
      turn(work.dir, "@config"),
    );
    expect(JSON.parse(result.text)).not.toHaveProperty("effort");
    expect(result).not.toHaveProperty("reasoning");
  });

  // The loaded session is read again, not carried over from the turn before: the mock agent
  // opens a loaded session on its own level, so a worker that now sets none sees it change.
  it("is reported again on a session the runtime loads, and a change shows", async () => {
    const table = new MemorySessionTable();
    const first = makeDriver({ sessions: table });
    const before = await first.runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(before.reasoning).toEqual({ level: "high", source: "selected" });
    await first.close();

    const after = await makeDriver({ sessions: table }).runTurn(
      turn(work.dir, "@config"),
    );
    expect(after.resumed).toBe(true);
    expect(after.sessionId).toBe(before.sessionId);
    expect(after.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("is reported for every turn of a session the driver keeps", async () => {
    const driver = makeDriver();
    const asked = worker({}, { reasoningLevel: "high" });
    await driver.runTurn(turn(work.dir, "@config", { worker: asked }));
    const second = await driver.runTurn(
      turn(work.dir, "@config", { worker: asked }),
    );
    expect(second.resumed).toBe(true);
    expect(second.reasoning).toEqual({ level: "high", source: "selected" });
  });
});

/** A reasoning level option as an agent reports it, on `currentValue`. */
function option(currentValue: string): SessionConfigOption {
  return {
    id: "effort",
    name: "effort",
    type: "select",
    currentValue,
    options: [{ value: "medium", name: "medium" }],
  };
}

/** An option of the same name that names no level. */
const toggle: SessionConfigOption = {
  id: "effort",
  name: "effort",
  type: "boolean",
  currentValue: true,
};

describe("reportedReasoning", () => {
  it("reads nothing from an absent, empty or boolean option", () => {
    expect(reportedReasoning(undefined, undefined)).toBeUndefined();
    expect(reportedReasoning(option(""), undefined)).toBeUndefined();
    expect(reportedReasoning(toggle, "high")).toBeUndefined();
  });

  it("names who decided the level", () => {
    expect(reportedReasoning(option("medium"), undefined)).toEqual({
      level: "medium",
      source: "default",
    });
    expect(reportedReasoning(option("medium"), "medium")).toEqual({
      level: "medium",
      source: "selected",
    });
  });
});
