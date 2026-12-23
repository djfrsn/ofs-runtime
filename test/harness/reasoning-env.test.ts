/**
 * An adapter that passes the reasoning level in the agent's environment as well as through the
 * agent's option (decision 440): an agent offers its option only for the models its own list
 * knows, and a model newer than that list still gets the level. Scripted ACP agent; no model.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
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

async function rejection(promise: Promise<unknown>): Promise<HarnessError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HarnessError);
    if (error instanceof HarnessError) return error;
  }
  throw new Error("expected the turn to fail");
}

describe("the reasoning level of an adapter that also passes it in the environment", () => {
  function envDriver(
    agentEnv: Record<string, string>,
    events: HarnessEvent[] = [],
  ): AcpAgentDriver {
    const driver = new AcpAgentDriver({
      adapters: {
        mock: mockAdapter(
          state.dir,
          {
            reasoningVia: {
              configOptions: ["effort"],
              category: "thought_level",
              env: "MOCK_LEVEL_FROM_ENV",
            },
          },
          agentEnv,
        ),
      },
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: process.env["HOME"] ?? "",
      },
      onEvent: (event) => events.push(event),
    });
    drivers.push(driver);
    return driver;
  }

  // What a model newer than the agent's list ran at was not recorded at all (D-level-env-1).
  it("runs the turn when the agent offers no option, and records the level and the way", async () => {
    const events: HarnessEvent[] = [];
    const asked = worker({}, { reasoningLevel: "high" });
    const driver = envDriver({ MOCK_EFFORT: "0" }, events);
    const opened: OpenedSession[] = [];
    const result = await driver.runTurn(
      turn(work.dir, "@env", {
        worker: asked,
        onSession: (session) => opened.push(session),
      }),
    );
    // What `session.configured` is written from, before the prompt.
    expect(opened.map((session) => session.reasoning)).toEqual([
      { level: "high", source: "selected" },
    ]);
    expect(z.array(z.string()).parse(JSON.parse(result.text))).toContain(
      "MOCK_LEVEL_FROM_ENV",
    );
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "config",
        setting: "reasoningLevel",
        requested: "high",
        via: "env",
      }),
    );
  });

  it("still selects and confirms the level when the agent offers the option", async () => {
    const events: HarnessEvent[] = [];
    const result = await envDriver({}, events).runTurn(
      turn(work.dir, "@config", {
        worker: worker({}, { model: "mock-large", reasoningLevel: "high" }),
      }),
    );
    expect(result.reasoning).toEqual({ level: "high", source: "selected" });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "config",
        setting: "reasoningLevel",
        via: "configOption",
      }),
    );
  });

  it("still refuses a level the agent's option does not list", async () => {
    const error = await rejection(
      envDriver({}).runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { reasoningLevel: "ultra" }),
        }),
      ),
    );
    expect(error.message).toContain("does not offer reasoning level `ultra`");
  });

  it("sets nothing in the environment for a worker without a level", async () => {
    const result = await envDriver({ MOCK_EFFORT: "0" }).runTurn(
      turn(work.dir, "@env"),
    );
    expect(result).not.toHaveProperty("reasoning");
    expect(z.array(z.string()).parse(JSON.parse(result.text))).not.toContain(
      "MOCK_LEVEL_FROM_ENV",
    );
  });
});
