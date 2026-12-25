/**
 * A level the agent announces around the answers the driver reads: an update sent before its
 * answer is read or before its session is claimed, one sent during a turn that then fails, and
 * how an update changes what a live session holds. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  SessionConfigOption,
  SessionUpdate,
} from "@agentclientprotocol/sdk";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import type { SessionSettings } from "../../src/harness/session-setup.js";
import { noteConfigUpdate } from "../../src/harness/turn.js";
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
  agentEnv: Record<string, string>,
  options: Partial<AcpAgentDriverOptions> = {},
  adapter: Partial<AdapterConfig> = {},
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir, adapter, agentEnv) },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
    ...options,
  });
  drivers.push(driver);
  return driver;
}

describe("a level the agent announces right after an answer", () => {
  // The update follows the `session/set_config_option` answer in the same read: the answer's
  // options are older than it and must not replace it.
  it("is kept over the answer to the selection before it", async () => {
    const result = await makeDriver({ MOCK_AFTER_SET: "low" }).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { reasoningLevel: "high" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({ effort: "low" });
    expect(result.reasoning).toEqual({ level: "low", source: "default" });
  });

  // Antigravity repeats each answer as an update, which arrives after the next change is asked for.
  it("is not taken from an update that repeats an earlier answer", async () => {
    const result = await makeDriver(
      { MOCK_ECHO: "1" },
      {},
      { ways: { echoesAnswers: true } },
    ).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large", reasoningLevel: "high" }),
      }),
    );
    expect(result.model).toBe("mock-large");
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
  });

  // The update comes with the `session/new` answer, before the driver has claimed the session.
  // The adapter asks for the mode the agent opens on, so no later answer carries the level.
  it("is not lost when it comes before the driver claims the new session", async () => {
    const seen: OpenedSession[] = [];
    const result = await makeDriver(
      { MOCK_AFTER_NEW: "high" },
      {},
      { mode: "auto" },
    ).runTurn(turn(work.dir, "@config", { onSession: (o) => seen.push(o) }));
    expect(JSON.parse(result.text)).toMatchObject({ effort: "high" });
    expect(result.reasoning).toEqual({ level: "high", source: "default" });
    expect(seen.map((s) => s.reasoning)).toEqual([
      { level: "high", source: "default" },
    ]);
  });
});

describe("a level the agent changes during a turn that fails", () => {
  it("is reported before the turn ends", async () => {
    const seen: OpenedSession[] = [];
    await expect(
      makeDriver({}).runTurn(
        turn(work.dir, "@effort high crash", {
          onSession: (o) => seen.push(o),
        }),
      ),
    ).rejects.toThrow();
    expect(seen.map((s) => [s.action, s.reasoning])).toEqual([
      ["new", { level: "low", source: "default" }],
      ["reuse", { level: "high", source: "default" }],
    ]);
  });
});

/** A select option on `value`. */
function select(id: string, value: string): SessionConfigOption {
  return {
    id,
    name: id,
    type: "select",
    currentValue: value,
    options: [{ value, name: value }],
  };
}

/** The options an agent announces: a model and a reasoning level. */
function announced(model: string, level: string): SessionUpdate {
  return {
    sessionUpdate: "config_option_update",
    configOptions: [select("model", model), select("effort", level)],
  };
}

/** The settings of a live session as the driver holds them, the level one it selected. */
function live(model: string, level: string): SessionSettings {
  return { model, reasoning: { level, source: "selected" } };
}

const adapter = mockAdapter("unused", {}, {});

describe("what an update changes on a live session", () => {
  it("replaces the model with the level", () => {
    const session = live("mock-small", "low");
    expect(
      noteConfigUpdate(
        session,
        announced("mock-large", "high"),
        adapter,
        false,
      ),
    ).toBe(true);
    expect(session.model).toBe("mock-large");
    expect(session.reasoning).toEqual({ level: "high", source: "default" });
  });

  it("keeps a model the worker pins in the environment", () => {
    const session = live("mock-small", "low");
    noteConfigUpdate(session, announced("mock-large", "low"), adapter, true);
    expect(session.model).toBe("mock-small");
  });

  // The runtime selected low; the agent moves to high and back. Low is now the agent's choice,
  // not the runtime's, although it is the level that was asked for.
  it("calls a level the agent changes back its own", () => {
    const session = live("mock-small", "low");
    noteConfigUpdate(session, announced("mock-small", "high"), adapter, false);
    noteConfigUpdate(session, announced("mock-small", "low"), adapter, false);
    expect(session.reasoning).toEqual({ level: "low", source: "default" });
  });

  it("keeps the source of a level the update leaves as it was", () => {
    const session = live("mock-small", "low");
    noteConfigUpdate(session, announced("mock-small", "low"), adapter, false);
    expect(session.reasoning).toEqual({ level: "low", source: "selected" });
  });

  // The agent lists no reasoning option for a model its list does not know (847).
  it("keeps the worker's level over an update without the option when it is in the environment", () => {
    const viaEnv = mockAdapter("unused", {
      reasoningVia: { configOptions: ["effort"], env: "MOCK_LEVEL_FROM_ENV" },
    });
    const update: SessionUpdate = {
      sessionUpdate: "config_option_update",
      configOptions: [select("model", "mock-new")],
    };
    const session = live("mock-new", "low");
    noteConfigUpdate(session, update, viaEnv, true);
    expect(session.reasoning).toEqual({ level: "low", source: "selected" });

    const agents: SessionSettings = {
      reasoning: { level: "low", source: "default" },
    };
    noteConfigUpdate(agents, update, viaEnv, true);
    expect(agents).not.toHaveProperty("reasoning");

    const optionOnly = live("mock-new", "low");
    noteConfigUpdate(optionOnly, update, adapter, true);
    expect(optionOnly).not.toHaveProperty("reasoning");
  });

  it("ignores any other update", () => {
    const session = live("mock-small", "low");
    const text: SessionUpdate = {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "hi" },
    };
    expect(noteConfigUpdate(session, text, adapter, false)).toBe(false);
    expect(session.reasoning).toEqual({ level: "low", source: "selected" });
  });
});
