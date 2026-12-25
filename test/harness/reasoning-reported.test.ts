/**
 * The reasoning level a turn reports: read back from the adapter's `reasoningVia` option once
 * the session is configured, `selected` when the worker set a level and `default` when the
 * agent's own stands, and absent when the agent offers no such option. A session the runtime
 * loads again reports it again. Scripted ACP agent; no model.
 *
 * Tests whose agent behaves the same share one driver, and so its one process, as the sessions of
 * a workspace do in a run; each has a session key of its own. A test whose agent dies, or whose
 * driver is closed so that the next one loads the session, has a driver of its own.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  type TestContext,
} from "vitest";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { reportedReasoning } from "../../src/harness/options.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import type { OpenedSession } from "../../src/model/types.js";
import { BESIDE } from "../helpers/beside.js";
import { mockAdapter, tempDir, turn, worker } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
/** The sessions of every driver here: one that is closed leaves its own to the next. */
const table = new MemorySessionTable();

beforeAll(() => {
  work = tempDir("work");
  state = tempDir("state");
});

function driverOf(
  agentEnv: Record<string, string>,
  stateDir = state.dir,
): AcpAgentDriver {
  return new AcpAgentDriver({
    adapters: { mock: mockAdapter(stateDir, {}, agentEnv) },
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: process.env["HOME"] ?? "",
    },
    sessions: table,
  });
}

/** A driver of one test alone, closed when that test ends. */
function makeDriver(
  { onTestFinished }: TestContext,
  agentEnv: Record<string, string> = {},
  stateDir?: string,
): AcpAgentDriver {
  const driver = driverOf(agentEnv, stateDir);
  onTestFinished(() => driver.close());
  return driver;
}

const kept = new Map<string, AcpAgentDriver>();

/** The driver the tests share whose agent runs with `agentEnv`. */
function sharedDriver(agentEnv: Record<string, string> = {}): AcpAgentDriver {
  const key = JSON.stringify(agentEnv);
  const driver = kept.get(key) ?? driverOf(agentEnv);
  kept.set(key, driver);
  return driver;
}

afterAll(async () => {
  await Promise.all([...kept.values()].map((driver) => driver.close()));
  work.cleanup();
  state.cleanup();
});

let keys = 0;

/** The key of a session no other test has. */
function newKey(): string {
  keys += 1;
  return `task-1:coder-${keys}`;
}

describe("the reasoning level a turn reports", BESIDE, () => {
  it("is the selected level when the worker sets one", async () => {
    const sessionKey = newKey();
    const result = await sharedDriver().runTurn(
      turn(work.dir, "@config", {
        sessionKey,
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
  });

  it("is the agent's own level, as its default, when the worker sets none", async () => {
    const sessionKey = newKey();
    const result = await sharedDriver().runTurn(
      turn(work.dir, "@config", { sessionKey }),
    );
    // The mock agent opens every session on `low`.
    expect(result.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("is absent when the agent offers no reasoning option", async () => {
    const sessionKey = newKey();
    const result = await sharedDriver({ MOCK_EFFORT: "0" }).runTurn(
      turn(work.dir, "@config", { sessionKey }),
    );
    expect(JSON.parse(result.text)).not.toHaveProperty("effort");
    expect(result).not.toHaveProperty("reasoning");
  });

  // The loaded session is read again, not carried over from the turn before: the mock agent
  // opens a loaded session on its own level, so a worker that now sets none sees it change.
  it("is reported again on a session the runtime loads, and a change shows", async (test) => {
    const sessionKey = newKey();
    const first = makeDriver(test);
    const before = await first.runTurn(
      turn(work.dir, "@config", {
        sessionKey,
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(before.reasoning).toEqual({ level: "high", source: "selected" });
    await first.close();

    const after = await sharedDriver().runTurn(
      turn(work.dir, "@config", { sessionKey }),
    );
    expect(after.resumed).toBe(true);
    expect(after.sessionId).toBe(before.sessionId);
    expect(after.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("is reported for every turn of a session the driver keeps", async () => {
    const sessionKey = newKey();
    const driver = sharedDriver();
    const asked = worker({}, { reasoningLevel: "high" });
    await driver.runTurn(
      turn(work.dir, "@config", { sessionKey, worker: asked }),
    );
    const second = await driver.runTurn(
      turn(work.dir, "@config", { sessionKey, worker: asked }),
    );
    expect(second.resumed).toBe(true);
    expect(second.reasoning).toEqual({ level: "high", source: "selected" });
  });

  // The agent changes its own level on the session the driver keeps and says so with a
  // `config_option_update`: that turn and the next report the level as it is now, and a level
  // the runtime did not choose is not called selected.
  it("follows a level the agent changes on a session the driver keeps", async () => {
    const sessionKey = newKey();
    const driver = sharedDriver();
    const asked = worker({}, { reasoningLevel: "high" });
    const changed = await driver.runTurn(
      turn(work.dir, "@effort low", { sessionKey, worker: asked }),
    );
    expect(changed.reasoning).toEqual({ level: "low", source: "default" });
    const next = await driver.runTurn(
      turn(work.dir, "@config", { sessionKey, worker: asked }),
    );
    expect(next.resumed).toBe(true);
    expect(JSON.parse(next.text)).toMatchObject({ effort: "low" });
    expect(next.reasoning).toEqual({ level: "low", source: "default" });
  });
});

describe("the session the driver reports as it opens", BESIDE, () => {
  it("is reported for a new and a loaded session, not for one it keeps", async (test) => {
    const sessionKey = newKey();
    const seen: OpenedSession[] = [];
    const onSession = (opened: OpenedSession) => seen.push(opened);
    const asked = worker({}, { reasoningLevel: "high" });
    const first = makeDriver(test);
    await first.runTurn(
      turn(work.dir, "@config", { sessionKey, worker: asked, onSession }),
    );
    await first.runTurn(
      turn(work.dir, "@config", { sessionKey, worker: asked, onSession }),
    );
    await first.close();
    await sharedDriver().runTurn(
      turn(work.dir, "@config", { sessionKey, onSession }),
    );
    expect(seen.map((s) => [s.action, s.reasoning])).toEqual([
      ["new", { level: "high", source: "selected" }],
      ["load", { level: "low", source: "default" }],
    ]);
    expect(seen[0]?.sessionId).toBe(seen[1]?.sessionId);
  });

  // Reported before the prompt: an agent that dies during the turn has already said its level.
  it("is reported when the turn then fails", async (test) => {
    const sessionKey = newKey();
    const seen: OpenedSession[] = [];
    await expect(
      makeDriver(test).runTurn(
        turn(work.dir, "@crash", {
          sessionKey,
          onSession: (o) => seen.push(o),
        }),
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
    const sessionKey = newKey();
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      sharedDriver().runTurn(
        turn(work.dir, "@config", {
          sessionKey,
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
    const sessionKey = newKey();
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      sharedDriver({ MOCK_MODELS: "sticky" }).runTurn(
        turn(work.dir, "@config", {
          sessionKey,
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
  it("reads a loaded session's level from an update sent during the load", async (test) => {
    const sessionKey = newKey();
    const env = { MOCK_LOAD: "updates" };
    const first = makeDriver(test, env);
    await first.runTurn(
      turn(work.dir, "@config", {
        sessionKey,
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    await first.close();
    const seen: Array<[OpenedSession, boolean]> = [];
    const after = await makeDriver(test, env).runTurn(
      turn(work.dir, "@config", {
        sessionKey,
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

/**
 * Has the agent change its level between turns, and waits until the driver has read that: the
 * change went out before the agent wrote the file, and so before its answer to a later prompt.
 */
async function levelChanged(
  driver: AcpAgentDriver,
  stateDir: string,
): Promise<void> {
  writeFileSync(join(stateDir, "effort-go"), "");
  const file = join(stateDir, "effort-sent");
  for (let i = 0; i < 200 && !existsSync(file); i += 1)
    await new Promise((r) => setTimeout(r, 10));
  expect(existsSync(file)).toBe(true);
  await driver.runTurn(turn(work.dir, "@echo", { sessionKey: newKey() }));
}

describe(
  "a level the agent gives outside the answers the driver reads",
  BESIDE,
  () => {
    // `session/set_mode` answers with no options; the agent announces its new level meanwhile.
    it("is the one recorded when it comes while the session is configured", async () => {
      const sessionKey = newKey();
      const seen: Array<[OpenedSession, boolean]> = [];
      const result = await sharedDriver({ MOCK_SET_MODE: "high" }).runTurn(
        turn(work.dir, "@config", {
          sessionKey,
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
      const sessionKey = newKey();
      const driver = sharedDriver();
      const first = await driver.runTurn(
        turn(work.dir, "@effort high later", { sessionKey }),
      );
      expect(first.reasoning).toEqual({ level: "low", source: "default" });
      await levelChanged(driver, state.dir);
      const next = await driver.runTurn(
        turn(work.dir, "@config", { sessionKey }),
      );
      expect(next.resumed).toBe(true);
      expect(JSON.parse(next.text)).toMatchObject({ effort: "high" });
      expect(next.reasoning).toEqual({ level: "high", source: "default" });
    });
  },
);

describe("what a level the agent announces changes", BESIDE, () => {
  // The agent opens at low and moves to high as the mode changes; the worker asked for low, so
  // the runtime must select low again rather than take the opening snapshot as still true.
  it("is seen by the selection that follows it", async () => {
    const sessionKey = newKey();
    const result = await sharedDriver({ MOCK_SET_MODE: "high" }).runTurn(
      turn(work.dir, "@config", {
        sessionKey,
        worker: worker({}, { reasoningLevel: "low" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "low" });
    expect(result.reasoning).toEqual({ level: "low", source: "selected" });
  });

  // A model the mode change moved is named with the level it moved with.
  it("comes with the model the agent announced with it", async () => {
    const sessionKey = newKey();
    const seen: OpenedSession[] = [];
    const result = await sharedDriver({
      MOCK_SET_MODE: "high",
      MOCK_SET_MODE_MODEL: "mock-large",
    }).runTurn(
      turn(work.dir, "@config", { sessionKey, onSession: (o) => seen.push(o) }),
    );
    expect(result.model).toBe("mock-large");
    expect(seen.map((s) => [s.model, s.reasoning?.level])).toEqual([
      ["mock-large", "high"],
    ]);
  });

  // The agent opens at low, the worker asks for low, and the model change fails before the level
  // is selected: low is the agent's own level, not one the runtime selected.
  it("is not called selected when configuration failed before it", async () => {
    const sessionKey = newKey();
    const seen: Array<[OpenedSession, boolean]> = [];
    await expect(
      sharedDriver({ MOCK_MODELS: "sticky" }).runTurn(
        turn(work.dir, "@config", {
          sessionKey,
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
  it("is reported on a kept session before a turn that fails", async (test) => {
    const sessionKey = newKey();
    const seen: OpenedSession[] = [];
    const onSession = (o: OpenedSession) => seen.push(o);
    const own = tempDir("state");
    test.onTestFinished(() => own.cleanup());
    const driver = makeDriver(test, {}, own.dir);
    await driver.runTurn(
      turn(work.dir, "@effort high later", { sessionKey, onSession }),
    );
    await levelChanged(driver, own.dir);
    await expect(
      driver.runTurn(turn(work.dir, "@crash", { sessionKey, onSession })),
    ).rejects.toThrow();
    expect(seen.map((s) => [s.action, s.reasoning])).toEqual([
      ["new", { level: "low", source: "default" }],
      ["reuse", { level: "high", source: "default" }],
    ]);
  });
});
