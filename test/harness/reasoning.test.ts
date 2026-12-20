/**
 * The reasoning level of a turn, read from the agent through the adapter's `reasoningVia`
 * option: the level the runtime selected, the agent's own default when it selected none, and
 * nothing at all when the agent offers no such option. A resumed session reports it again, so
 * a level that changed between two turns of one session is visible as a change.
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { reportedReasoning } from "../../src/harness/reasoning.js";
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

/** A driver on the mock agent; `env` goes to the agent process (`MOCK_EFFORT`). */
function makeDriver(
  sessions: MemorySessionTable,
  env: Record<string, string> = {},
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir, {}, env) },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
    sessions,
  });
  drivers.push(driver);
  return driver;
}

describe("the reasoning level of a turn", () => {
  it("reports the level the runtime selected, and says the runtime selected it", async () => {
    const driver = makeDriver(new MemorySessionTable());
    const result = await driver.runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "HIGH" }),
      }),
    );
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
  });

  it("reports the agent's own level when the runtime selects none", async () => {
    const driver = makeDriver(new MemorySessionTable());
    const result = await driver.runTurn(turn(work.dir, "@config"));
    // The mock agent's first value is its default; nothing about it was requested.
    expect(result.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("reports nothing for an agent that offers no reasoning level option", async () => {
    const driver = makeDriver(new MemorySessionTable(), { MOCK_EFFORT: "0" });
    const result = await driver.runTurn(turn(work.dir, "@config"));
    expect(result.reasoning).toBeUndefined();
  });

  it("reports it again on a resumed session, so a changed level is visible", async () => {
    const sessions = new MemorySessionTable();
    const first = await makeDriver(sessions).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "low" }),
      }),
    );
    expect(first.reasoning).toEqual({ level: "low", source: "selected" });
    // A second driver loads the same session (`session/load`) and selects another level.
    const second = await makeDriver(sessions).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(second.resumed).toBe(true);
    expect(second.reasoning).toEqual({ level: "high", source: "selected" });
  });
});

/** A reasoning level option as an agent reports it, with the value it currently holds. */
const select = (currentValue: string): SessionConfigOption => ({
  id: "effort",
  name: "Effort",
  category: "thought_level",
  type: "select",
  currentValue,
  options: [
    { value: "low", name: "Low" },
    { value: "high", name: "High" },
  ],
});

describe("reportedReasoning", () => {
  it("has no level when the agent reports no option, or an empty value", () => {
    expect(reportedReasoning(undefined, "high")).toBeUndefined();
    expect(reportedReasoning(select(""), "high")).toBeUndefined();
  });

  it("never guesses a level from a boolean option", () => {
    expect(
      reportedReasoning(
        { id: "effort", name: "Effort", type: "boolean", currentValue: true },
        undefined,
      ),
    ).toBeUndefined();
  });

  it("names who decided the level", () => {
    expect(reportedReasoning(select("high"), "high")).toEqual({
      level: "high",
      source: "selected",
    });
    expect(reportedReasoning(select("high"), undefined)).toEqual({
      level: "high",
      source: "default",
    });
  });
});
