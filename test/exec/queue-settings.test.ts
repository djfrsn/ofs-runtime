/**
 * `queue` on a check, on a command stage's `x-ofs.run` and on a gate's `x-ofs.openIf`: one key
 * says both whether the command is heavy and which queue it belongs to (docs/execution.md).
 */
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  factoryDefaults,
  gateSettings,
  runSettings,
  stageSettings,
} from "../../src/exec/config.js";
import type { JsonObject, LeafStage } from "../../src/model/types.js";
import { makeFactory } from "./helpers.js";

/** A factory with one leaf stage carrying `x`, and that stage. */
function stageWith(x: JsonObject): LeafStage {
  const factory = makeFactory({
    name: "queues",
    root: "/tmp/queues",
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: {
        work: {
          worker: "foreman",
          to: "end",
          gates: {
            release: { prompt: "Release?", outputs: "yes or no", x: x },
          },
          x,
        },
      },
    },
  });
  const stage = factory.blueprint?.root.stages["work"];
  if (stage === undefined || stage.kind !== "leaf")
    throw new Error("the test needs one leaf stage");
  return stage;
}

const defaults = factoryDefaults(
  makeFactory({
    name: "queues",
    root: "/tmp/queues",
    workers: { foreman: { role: "foreman" } },
    blueprint: { worker: "foreman", start: "end", stages: {} },
  }),
);

describe("the queue of a command the runtime runs", () => {
  it("makes every check heavy and lets a factory take one out of the queue", () => {
    const stage = stageWith({
      checks: [
        { name: "gate", run: "npm run check" },
        {
          name: "one-file",
          run: "npx vitest run test/x.test.ts",
          queue: "none",
        },
        { name: "pages", run: "npx playwright test", queue: "browser" },
      ],
    });
    expect(
      stageSettings(stage, defaults).checks.map((c) => [c.name, c.queue]),
    ).toEqual([
      ["gate", "heavy"],
      ["one-file", undefined],
      ["pages", "browser"],
    ]);
  });

  it("leaves a command stage and an openIf out of every queue unless one is named", () => {
    const plain = stageWith({ run: { shell: "sh", command: "build" } });
    expect(runSettings(plain)?.queue).toBeUndefined();
    const named = stageWith({
      run: { shell: "sh", command: "build", queue: "heavy" },
    });
    expect(runSettings(named)?.queue).toBe("heavy");
    const gate = stageWith({ openIf: { run: "git diff --quiet" } });
    const release = gate.gates[0];
    if (release === undefined) throw new Error("the test needs the gate");
    expect(gateSettings(gate, release).openIf?.queue).toBeUndefined();
    const heavyGate = stageWith({
      openIf: { run: "npm run check", queue: "heavy" },
    });
    const heavyRelease = heavyGate.gates[0];
    if (heavyRelease === undefined) throw new Error("the test needs the gate");
    expect(gateSettings(heavyGate, heavyRelease).openIf?.queue).toBe("heavy");
  });

  it("refuses a value that is not a queue name", () => {
    const stage = stageWith({
      checks: [{ name: "gate", run: "npm run check", queue: "Heavy Queue" }],
    });
    expect(() => stageSettings(stage, defaults)).toThrow(ConfigError);
    expect(() => stageSettings(stage, defaults)).toThrow(
      /must be none or a queue name/,
    );
  });
});
