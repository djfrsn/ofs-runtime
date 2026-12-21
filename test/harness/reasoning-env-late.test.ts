/**
 * The reasoning level of a model the agent's list does not know, when the agent takes its option
 * away a moment after it answered the model request: the list the runtime read still holds the
 * option, and the agent refuses it. With the level in the agent's environment the session is
 * configured all the same (decision 440). No agent process: the two calls are scripted.
 */
import { describe, expect, it } from "vitest";
import type { HarnessEvent } from "../../src/harness/events.js";
import {
  type ConfigureContext,
  configureSession,
} from "../../src/harness/session-setup.js";
import { mockAdapter, worker } from "./helpers.js";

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

describe("a reasoning option the agent takes away after the list was read", () => {
  it("is not a failure when the level went in the environment", async () => {
    const events: HarnessEvent[] = [];
    let asked = false;
    const ctx = context({ reasoningInEnv: true }, events);
    ctx.process = {
      setMode: () => Promise.resolve(),
      setConfigOption: () => {
        asked = true;
        return Promise.reject(new Error("Unknown config option: effort"));
      },
    };
    // Until the agent is asked, the newest list still holds the option; after, it does not.
    ctx.latest = () => (asked ? [] : [EFFORT]);
    await expect(configureSession(ctx)).resolves.toEqual({});
    expect(events).toContainEqual(
      expect.objectContaining({
        setting: "reasoningLevel",
        requested: "high",
        via: "env",
      }),
    );
  });

  it("fails as before when the option is still offered", async () => {
    const ctx = context({ reasoningInEnv: true, latest: () => [EFFORT] }, []);
    await expect(configureSession(ctx)).rejects.toThrow(
      "Unknown config option",
    );
  });

  it("fails as before without the level in the environment", async () => {
    let asked = false;
    const ctx = context({}, []);
    ctx.process = {
      setMode: () => Promise.resolve(),
      setConfigOption: () => {
        asked = true;
        return Promise.reject(new Error("Unknown config option: effort"));
      },
    };
    ctx.latest = () => (asked ? [] : [EFFORT]);
    await expect(configureSession(ctx)).rejects.toThrow(
      "Unknown config option",
    );
  });
});
