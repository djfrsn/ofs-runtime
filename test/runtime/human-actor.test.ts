// @module-tag protection
/**
 * The human-only functions record who acted and through which channel when a caller (the control
 * room, a chat bridge) names them, instead of the CLI's defaults.
 */
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { startTask } from "../../src/runtime/api.js";
import { cancelTask, retryTask } from "../../src/runtime/human.js";
import { locateTask } from "../../src/runtime/records.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  fakeDrivers,
  personEnv,
  sampleRules,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

describe("the actor of a retry and a cancel", () => {
  it("a retry and a cancel record the person and channel the caller names", async () => {
    const home = temp("home");
    const env = personEnv({ OFS_HOME: home });
    await registerFactory(
      writeFactory(temp("actor"), { name: "actor-factory", repositories: [] }),
      { env },
    );
    // `implement` fails its check every time: no change file.
    const failing = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ]),
    );
    const rt = openRuntime({ env, driverFactory: failing.factory });
    try {
      const started = await startTask(rt, {
        request: "will fail",
        factory: "actor-factory",
      });
      expect(started.outcome?.status).toBe("failed");
      const id = started.task.id;
      const actor = { by: "dana", channel: "ui", interactive: true };

      expect(retryTask(rt, id, { ...actor, note: "try again" }).status).toBe(
        "queued",
      );
      expect(
        (await cancelTask(rt, id, { ...actor, reason: "not needed" })).status,
      ).toBe("cancelled");

      const { store } = locateTask(rt, id);
      const payload = (type: string) =>
        store.events(id).find((e) => e.type === type)?.payload;
      expect(payload("task.retried")).toMatchObject({
        by: "dana",
        channel: "ui",
        interactive: true,
        note: "try again",
      });
      expect(payload("task.cancelled")).toMatchObject({
        by: "dana",
        channel: "ui",
        interactive: true,
        reason: "not needed",
      });
    } finally {
      await rt.close();
    }
  });
});
