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
  // The scripted agent resolves `<id>-alias` to `<id>`, as Claude resolves `claude-sonnet-4-5` to
  // the `sonnet` its picker reports. The option moves to a name it did not hold, which is the
  // agent saying it took the request: that name is the model, and the levels are its.
  it("takes an id the agent moved to a name of its own", async () => {
    const result = await makeDriver(mockAdapter(state.dir)).runTurn(
      turn(work.dir, "@config", {
        // `extra` is a level only `mock-large` offers, so the reasoning level would fail to be
        // selected if the alias had left the session on the model the agent starts with.
        worker: worker(
          {},
          { model: "mock-large-alias", reasoningLevel: "extra" },
        ),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({
      model: "mock-large",
      effort: "extra",
    });
  });

  // The same id where the session already reports the name it resolves to. Nothing in the reply
  // then tells "the agent resolved my id to the name it already had" from "the agent ignored me",
  // so the turn is not sent at all: the message names the value to configure instead.
  it("fails when the answer leaves the name the option already held", async () => {
    const error = await rejection(
      makeDriver(envModelAdapter()).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-large-alias" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain(
      "did not switch to model `mock-large-alias` (it reports `mock-large`)",
    );
  });

  // An agent that ignores the variable *and* answers its picker while keeping the model it had,
  // asked for an id its picker does not list: the reply is the same as a resolved alias, and the
  // strict reading is what keeps the turn off `mock-small` (the model nobody asked for).
  it("fails on an unchanged answer even for an id the agent does not list", async () => {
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
          worker: worker({}, { model: "mock-large-alias" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain(
      "did not switch to model `mock-large-alias` (it reports `mock-small`)",
    );
  });

  // The environment route on its own: the session opens on the id and its picker reports it, so
  // nothing has to be selected and the turn runs on the model that was asked for.
  it("takes a model the environment put the session on", async () => {
    const result = await makeDriver(envModelAdapter()).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large", reasoningLevel: "extra" }),
      }),
    );
    expect(JSON.parse(result.text)).toMatchObject({
      model: "mock-large",
      effort: "extra",
    });
    expect(result.model).toBe("mock-large");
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

  // An agent that answers the request and keeps the model it had selected nothing, with a
  // variable behind it or without one: the turn would run on a model nobody asked for.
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
