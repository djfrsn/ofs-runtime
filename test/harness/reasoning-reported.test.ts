/**
 * The reasoning level a turn reports: read back from the adapter's `reasoningVia` option once
 * the session is configured, `selected` when the worker set a level and `default` when the
 * agent's own stands, and absent when the agent offers no such option. A session the runtime
 * loads again reports it again. Scripted ACP agent; no model.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import { reportedReasoning } from "../../src/harness/session-setup.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import type { OpenedSession } from "../../src/model/types.js";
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

  // The agent changes its own level on the session the driver keeps and says so with a
  // `config_option_update`: that turn and the next report the level as it is now, and a level
  // the runtime did not choose is not called selected.
  it("follows a level the agent changes on a session the driver keeps", async () => {
    const driver = makeDriver();
    const asked = worker({}, { reasoningLevel: "high" });
    const changed = await driver.runTurn(
      turn(work.dir, "@effort low", { worker: asked }),
    );
    expect(changed.reasoning).toEqual({ level: "low", source: "default" });
    const next = await driver.runTurn(
      turn(work.dir, "@config", { worker: asked }),
    );
    expect(next.resumed).toBe(true);
    expect(JSON.parse(next.text)).toMatchObject({ effort: "low" });
    expect(next.reasoning).toEqual({ level: "low", source: "default" });
  });
});

describe("the session the driver reports as it opens", () => {
  it("is reported for a new and a loaded session, not for one it keeps", async () => {
    const table = new MemorySessionTable();
    const seen: OpenedSession[] = [];
    const onSession = (opened: OpenedSession) => seen.push(opened);
    const asked = worker({}, { reasoningLevel: "high" });
    const first = makeDriver({ sessions: table });
    await first.runTurn(
      turn(work.dir, "@config", { worker: asked, onSession }),
    );
    await first.runTurn(
      turn(work.dir, "@config", { worker: asked, onSession }),
    );
    await first.close();
    await makeDriver({ sessions: table }).runTurn(
      turn(work.dir, "@config", { onSession }),
    );
    expect(seen.map((s) => [s.action, s.reasoning])).toEqual([
      ["new", { level: "high", source: "selected" }],
      ["load", { level: "low", source: "default" }],
    ]);
    expect(seen[0]?.sessionId).toBe(seen[1]?.sessionId);
  });

  // Reported before the prompt: an agent that dies during the turn has already said its level.
  it("is reported when the turn then fails", async () => {
    const seen: OpenedSession[] = [];
    await expect(
      makeDriver().runTurn(
        turn(work.dir, "@crash", { onSession: (o) => seen.push(o) }),
      ),
    ).rejects.toThrow();
    expect(seen).toEqual([
      expect.objectContaining({
        action: "new",
        reasoning: { level: "low", source: "default" },
      }),
    ]);
  });

  // The session opened and the agent reported its level; selecting a level it does not offer
  // then fails the turn. What it reported as it opened is still told, marked not configured.
  it("is reported, not configured, when selecting its settings fails", async () => {
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      makeDriver().runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { reasoningLevel: "ultra" }),
          onSession: (o, configured) => seen.push([o, configured]),
        }),
      ),
    ).rejects.toThrow(/does not offer reasoning level `ultra`/);
    expect(seen).toEqual([
      [
        expect.objectContaining({
          action: "new",
          model: "mock-small",
          reasoning: { level: "low", source: "default" },
        }),
        false,
      ],
    ]);
  });

  // An agent that answers a model change but keeps its model: the record names the model it
  // reported, not the one the worker asked for and the agent refused.
  it("names the model the agent kept when a model change fails", async () => {
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      makeDriver({}, { MOCK_MODELS: "sticky" }).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large" }),
          onSession: (o, configured) => seen.push([o, configured]),
        }),
      ),
    ).rejects.toThrow();
    expect(seen).toEqual([
      [expect.objectContaining({ action: "new", model: "mock-small" }), false],
    ]);
  });

  // ACP makes `configOptions` of a `session/load` answer optional: an agent may announce them
  // in a `config_option_update` while it loads, and that level is the one reported.
  it("reads a loaded session's level from an update sent during the load", async () => {
    const table = new MemorySessionTable();
    const env = { MOCK_LOAD: "updates" };
    const first = makeDriver({ sessions: table }, env);
    await first.runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    await first.close();
    const seen: Array<[OpenedSession, boolean]> = [];
    const after = await makeDriver({ sessions: table }, env).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
        onSession: (o, configured) => seen.push([o, configured]),
      }),
    );
    expect(after.resumed).toBe(true);
    expect(after.reasoning).toEqual({ level: "high", source: "selected" });
    expect(seen).toEqual([
      [
        expect.objectContaining({
          action: "load",
          reasoning: { level: "high", source: "selected" },
        }),
        true,
      ],
    ]);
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
    // The selection matches a level without regard to case, and so does this.
    expect(reportedReasoning(option("medium"), "Medium")?.source).toBe(
      "selected",
    );
    // A level other than the one asked for is the agent's, not the runtime's.
    expect(reportedReasoning(option("medium"), "high")?.source).toBe("default");
  });
});

/** Waits until the mock agent has written `file` in its state folder, then a little longer. */
async function sentBy(dir: string, file: string): Promise<void> {
  for (let i = 0; i < 200 && !existsSync(join(dir, file)); i += 1)
    await new Promise((r) => setTimeout(r, 10));
  expect(existsSync(join(dir, file))).toBe(true);
  // The update went out before the file was written; let the driver read it.
  await new Promise((r) => setTimeout(r, 50));
}

describe("a level the agent gives outside the answers the driver reads", () => {
  // `session/set_mode` answers with no options; the agent announces its new level meanwhile.
  it("is the one recorded when it comes while the session is configured", async () => {
    const seen: Array<[OpenedSession, boolean]> = [];
    const result = await makeDriver({}, { MOCK_SET_MODE: "high" }).runTurn(
      turn(work.dir, "@config", {
        onSession: (o, configured) => seen.push([o, configured]),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "high" });
    expect(result.reasoning).toEqual({ level: "high", source: "default" });
    expect(seen).toEqual([
      [
        expect.objectContaining({
          action: "new",
          reasoning: { level: "high", source: "default" },
        }),
        true,
      ],
    ]);
  });

  // The change comes after the first turn ended and before the second began: only the handler
  // the driver keeps on an idle session sees it.
  it("is the one the next turn reports when it comes between turns", async () => {
    const driver = makeDriver();
    const first = await driver.runTurn(turn(work.dir, "@effort high later"));
    expect(first.reasoning).toEqual({ level: "low", source: "default" });
    await sentBy(state.dir, "effort-sent");
    const next = await driver.runTurn(turn(work.dir, "@config"));
    expect(next.resumed).toBe(true);
    expect(JSON.parse(next.text)).toMatchObject({ effort: "high" });
    expect(next.reasoning).toEqual({ level: "high", source: "default" });
  });
});

describe("what a level the agent announces changes", () => {
  // The agent opens at low and moves to high as the mode changes; the worker asked for low, so
  // the runtime must select low again rather than take the opening snapshot as still true.
  it("is seen by the selection that follows it", async () => {
    const result = await makeDriver({}, { MOCK_SET_MODE: "high" }).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "low" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "low" });
    expect(result.reasoning).toEqual({ level: "low", source: "selected" });
  });

  // A model the mode change moved is named with the level it moved with.
  it("comes with the model the agent announced with it", async () => {
    const seen: OpenedSession[] = [];
    const result = await makeDriver(
      {},
      { MOCK_SET_MODE: "high", MOCK_SET_MODE_MODEL: "mock-large" },
    ).runTurn(turn(work.dir, "@config", { onSession: (o) => seen.push(o) }));
    expect(result.model).toBe("mock-large");
    expect(seen.map((s) => [s.model, s.reasoning?.level])).toEqual([
      ["mock-large", "high"],
    ]);
  });

  // The agent opens at low, the worker asks for low, and the model change fails before the level
  // is selected: low is the agent's own level, not one the runtime selected.
  it("is not called selected when configuration failed before it", async () => {
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      makeDriver({}, { MOCK_MODELS: "sticky" }).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large", reasoningLevel: "low" }),
          onSession: (o, configured) => seen.push([o, configured]),
        }),
      ),
    ).rejects.toThrow();
    expect(seen).toEqual([
      [
        expect.objectContaining({
          reasoning: { level: "low", source: "default" },
        }),
        false,
      ],
    ]);
  });

  // A kept session whose level changed between turns is reported before the next prompt, so a
  // turn that then fails still leaves the level it was sent at.
  it("is reported on a kept session before a turn that fails", async () => {
    const seen: OpenedSession[] = [];
    const onSession = (o: OpenedSession) => seen.push(o);
    const driver = makeDriver();
    await driver.runTurn(turn(work.dir, "@effort high later", { onSession }));
    await sentBy(state.dir, "effort-sent");
    await expect(
      driver.runTurn(turn(work.dir, "@crash", { onSession })),
    ).rejects.toThrow();
    expect(seen.map((s) => [s.action, s.reasoning])).toEqual([
      ["new", { level: "low", source: "default" }],
      ["reuse", { level: "high", source: "default" }],
    ]);
  });
});
