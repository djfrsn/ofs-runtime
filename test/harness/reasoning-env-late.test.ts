/**
 * The reasoning level of a model the agent's list does not know, when the agent takes its option
 * away a moment after it answered the model request: the list the runtime read still holds the
 * option, and the agent refuses it. With the level in the agent's environment the session is
 * configured all the same (decision 440). No agent process: the two calls are scripted.
 */
import { describe, expect, it } from "vitest";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import {
  type ConfigureContext,
  configureSession,
} from "../../src/harness/session-setup.js";
import { ConfigWatch } from "../../src/harness/turn.js";
import type { OpenedSession } from "../../src/model/types.js";
import { mockAdapter, turn, worker } from "./helpers.js";

type Options = ConfigureContext["configOptions"];

const EFFORT: Options[number] = {
  id: "effort",
  name: "Effort",
  category: "thought_level",
  type: "select",
  currentValue: "low",
  options: [
    { value: "low", name: "low" },
    { value: "high", name: "high" },
  ],
};

function context(
  over: Partial<ConfigureContext>,
  events: HarnessEvent[],
): ConfigureContext {
  return {
    process: {
      setMode: () => Promise.resolve(),
      setConfigOption: () =>
        Promise.reject(new Error("Unknown config option: effort")),
    },
    adapterName: "mock",
    adapter: mockAdapter("unused", { mode: "" }),
    worker: worker({}, { reasoningLevel: "high" }),
    sessionId: "s-1",
    sessionKey: "task-1:coder",
    configOptions: [EFFORT],
    modelInEnv: false,
    emit: (event) => events.push(event),
    ...over,
  };
}

const refused = () =>
  Promise.reject(
    new HarnessError("protocol", "mock", "Unknown config option: effort"),
  );

describe("a reasoning option the agent takes away after the list was read", () => {
  it("is not a failure when the level went in the environment", async () => {
    const events: HarnessEvent[] = [];
    const ctx = context({ reasoningInEnv: true }, events);
    ctx.process = {
      setMode: () => Promise.resolve(),
      setConfigOption: refused,
    };
    await expect(configureSession(ctx)).resolves.toEqual({
      reasoning: { level: "high", source: "selected" },
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        setting: "reasoningLevel",
        requested: "high",
        via: "env",
      }),
    );
  });

  // The list the watch holds still shows the option on the agent's own level (`low`): the
  // session was recorded as `low (default)` while it ran at the worker's (D-level-env-1).
  it("is recorded with the worker's level, not the one of the list the agent withdrew", async () => {
    const asked = worker({}, { reasoningLevel: "high" });
    const told: OpenedSession[] = [];
    const watch = new ConfigWatch(
      {
        setMode: () => Promise.resolve(),
        setConfigOption: refused,
        detach: () => {},
      },
      turn("unused", "go", { worker: asked, onSession: (s) => told.push(s) }),
      {
        adapterName: "mock",
        adapter: mockAdapter("unused", { mode: "" }),
        worker: asked,
        sessionKey: "task-1:coder",
        modelInEnv: false,
        reasoningInEnv: true,
      },
    );
    const settings = await watch.configure(
      { sessionId: "s-1", action: "new" },
      { configOptions: [EFFORT] },
    );
    expect(settings.reasoning).toEqual({ level: "high", source: "selected" });
    expect(told).toEqual([]);
  });

  // An exit, a timeout or a missing sign-in is the agent's own state, not an answer (401).
  it("fails as before when the agent did not answer the request", async () => {
    const ctx = context({ reasoningInEnv: true }, []);
    ctx.process = {
      setMode: () => Promise.resolve(),
      setConfigOption: () =>
        Promise.reject(new HarnessError("timeout", "mock", "no answer")),
    };
    await expect(configureSession(ctx)).rejects.toThrow("no answer");
  });

  it("fails as before without the level in the environment", async () => {
    const ctx = context({}, []);
    ctx.process = {
      setMode: () => Promise.resolve(),
      setConfigOption: refused,
    };
    await expect(configureSession(ctx)).rejects.toThrow(
      "Unknown config option",
    );
  });
});
