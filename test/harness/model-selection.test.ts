/**
 * Which model a **turn** ends up on, at the session: the agent may answer a model request under a
 * name of its own, and the driver has to tell that from an agent that answered without selecting
 * anything. `ofs models --model` decides it with the same function (`selectedModel`), so the
 * command and a turn never disagree about a model (decision D-run-4, test/runtime/models.test.ts).
 * Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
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

function makeDriver(adapter: AdapterConfig): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: adapter },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
  });
  drivers.push(driver);
  return driver;
}

/** The mock adapter with a model environment variable, as Claude's has `ANTHROPIC_MODEL`. */
function envModelAdapter(): AdapterConfig {
  return mockAdapter(state.dir, {
    modelVia: {
      configOptions: ["model"],
      category: "model",
      env: "MOCK_MODEL",
    },
  });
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

describe("the model of a turn's session", () => {
  // The scripted agent resolves `<id>-alias` to `<id>`, as Claude resolves `claude-sonnet-4-5`
  // to the `sonnet` its picker reports. The variable already put the session on that model, so
  // the picker answering with its own name for it is the model asked for, not a failed switch.
  it("takes an alias the agent reports under a name of its own", async () => {
    const result = await makeDriver(envModelAdapter()).runTurn(
      turn(work.dir, "@config", {
        // `extra` is a level only `mock-large` offers, so the reasoning level would fail to be
        // selected if the alias had left the session on the model the agent starts with.
        worker: worker(
          {},
          { model: "mock-large-alias", reasoningLevel: "extra" },
        ),
      }),
    );
    // The session really is on the model the alias names, under the agent's own name for it.
    expect(JSON.parse(result.text)).toMatchObject({
      model: "mock-large",
      effort: "extra",
    });
  });

  // The same adapter, with an id the variable cannot resolve: the agent keeps its own model, and
  // what it reports is what the turn runs on. The driver records **that**, not the id it asked
  // for: an agent that answered the picker while keeping the model it had would look the same
  // from the outside, so the request is never taken for a model in use (D-run-4).
  it("records the model the agent reports, not the id the environment was given", async () => {
    const result = await makeDriver(envModelAdapter()).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-hoge" }),
      }),
    );
    expect(result.model).toBe("mock-small");
  });

  // An agent nothing can move: it ignores the variable and answers its picker while keeping the
  // model it had. The event reports both, so the two can be told apart in the log.
  it("reports the request and the agent's model apart when the agent keeps its own", async () => {
    const events: HarnessEvent[] = [];
    const blind = mockAdapter(
      state.dir,
      {
        modelVia: {
          configOptions: ["model"],
          category: "model",
          env: "MOCK_MODEL",
        },
      },
      { MOCK_MODELS: "sticky-blind" },
    );
    const driver = new AcpAgentDriver({
      adapters: { mock: blind },
      env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
      onEvent: (event) => events.push(event),
    });
    drivers.push(driver);
    const result = await driver.runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large" }),
      }),
    );
    // `@config` lists what was set on the session; nothing was, because the picker was not
    // asked. What the driver read off it is the model it recorded for the turn.
    expect(result.model).toBe("mock-small");
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "config",
        setting: "model",
        requested: "mock-large",
        selected: "mock-small",
        via: "env",
      }),
    );
  });

  // Without a variable there is no second route, so an agent that answers the request and keeps
  // the model it had selected nothing: the turn would run on a model nobody asked for.
  it("fails when the agent answers the request without switching", async () => {
    const sticky = mockAdapter(state.dir, {}, { MOCK_MODELS: "sticky" });
    const error = await rejection(
      makeDriver(sticky).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain(
      "did not switch to model `mock-large` (it reports `mock-small`)",
    );
  });
});
