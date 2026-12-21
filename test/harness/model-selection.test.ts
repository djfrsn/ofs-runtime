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

  // A variable the agent cannot resolve leaves its own model selected, so the picker is asked for
  // the id as well and refuses it. The turn fails on the id, rather than running quietly on a
  // model nobody asked for — the thing an environment read as proof would hide (D-run-4).
  it("fails on an id the picker refuses, though the variable carried it", async () => {
    const error = await rejection(
      makeDriver(envModelAdapter()).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-hoge" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain("rejected model `mock-hoge`");
    expect(error.message).toContain("mock-small, mock-large");
  });

  // An agent nothing can move: it ignores the variable and answers its picker while keeping the
  // model it had. The id is one the picker lists, so an unchanged answer is a failure to select
  // and not an alias the agent resolved — and the turn is not sent on the model it kept.
  it("fails when the agent keeps its own model, variable or not", async () => {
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
    const error = await rejection(
      makeDriver(blind).runTurn(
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

  // The same without a variable, which is how the check has always read a sticky agent.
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

  // The exact id a variable selects is what the turn is recorded as running on, because a
  // picker's name can stand for several versions of a model and the prices are keyed by the
  // id: the built-in table has `claude-haiku-4-5`, not the `haiku` Claude's option reports.
  it("records the exact id the environment selected, not the picker's name for it", async () => {
    const result = await makeDriver(envModelAdapter()).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large-alias" }),
      }),
    );
    // The session is on `mock-large`, which is the name the agent has for the id it was given.
    expect(JSON.parse(result.text)).toMatchObject({ model: "mock-large" });
    expect(result.model).toBe("mock-large-alias");
  });
});
