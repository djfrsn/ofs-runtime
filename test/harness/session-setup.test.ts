/**
 * How a session's model is confirmed. The cases come from one real adapter (Claude, 0.118.1):
 * it names a model it knows by a name of its own (`claude-opus-5-5` reads back as `opus`),
 * refuses an id it does not know, and already reports the model it took from its environment.
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import {
  configureSession,
  type ConfigureContext,
} from "../../src/harness/session-setup.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { mockAdapter, worker } from "./helpers.js";

const NAMES = new Map([
  ["big-2", "big"],
  ["big", "big"],
  ["small-1", "small-1"],
]);

function modelOption(current: string): SessionConfigOption {
  return {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: current,
    // The picker lists the agent's own names, not every id it resolves to one (as Claude's does).
    options: [...new Set(NAMES.values())].map((value) => ({
      value,
      name: value,
    })),
  };
}

/** The mode the mock adapter asks for is already selected, so only the model is at stake. */
const MODE: SessionConfigOption = {
  id: "mode",
  name: "Mode",
  category: "mode",
  type: "select",
  currentValue: "ask",
  options: [{ value: "ask", name: "ask" }],
};

/** A session that starts on `start` and names models as `NAMES` says. */
function session(start: string, wanted: string, modelInEnv: boolean) {
  const events: HarnessEvent[] = [];
  const ctx: ConfigureContext = {
    process: {
      setConfigOption: (_session, _id, value) => {
        const name = NAMES.get(String(value));
        if (name === undefined)
          return Promise.reject(new Error("no such model"));
        return Promise.resolve([modelOption(name)]);
      },
      setMode: () => Promise.resolve(),
    },
    adapterName: "mock",
    adapter: mockAdapter("unused"),
    worker: worker({}, { model: wanted }),
    sessionId: "s",
    sessionKey: "k",
    configOptions: [MODE, modelOption(start)],
    modelInEnv,
    emit: (event) => events.push(event),
  };
  return { run: () => configureSession(ctx), events };
}

describe("confirming a session's model", () => {
  it("takes the agent's own name for a model it switched to", async () => {
    const s = session("small-1", "big-2", false);
    await expect(s.run()).resolves.toEqual({ model: "big" });
    expect(s.events).toEqual([
      expect.objectContaining({
        setting: "model",
        requested: "big-2",
        selected: "big",
      }),
    ]);
  });

  it("accepts a model the environment selected, reported under the agent's own name", async () => {
    const s = session("big", "big-2", true);
    await expect(s.run()).resolves.toEqual({ model: "big-2" });
    expect(s.events).toEqual([
      expect.objectContaining({
        setting: "model",
        requested: "big-2",
        selected: "big",
        via: "env",
      }),
    ]);
  });

  it("refuses when nothing was in the environment and the reported model did not move", async () => {
    const s = session("big", "big-2", false);
    await expect(s.run()).rejects.toThrow(/did not switch to model `big-2`/);
  });

  it("refuses a model the agent does not know, also with the model in the environment", async () => {
    const s = session("big", "huge-9", true);
    await expect(s.run()).rejects.toThrow(/rejected model `huge-9`/);
  });
});
