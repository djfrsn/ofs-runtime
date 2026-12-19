import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import { makeFactory, useTempHome } from "../exec/helpers.js";

describe("Executor stopAfterStage", () => {
  const home = useTempHome();

  it("completes a task entered at a nested scope stage when that stage ends, before its edges", async () => {
    const factory = makeFactory({
      name: "stopper",
      root: `${home.home}/factory`,
      workers: { lead: { role: "foreman" }, dev: {} },
      blueprint: {
        worker: "lead",
        start: "build",
        stages: {
          build: {
            worker: "dev",
            to: "report",
            scope: {
              start: "code",
              stages: { code: { worker: "dev", to: "end" } },
            },
          },
          report: { worker: "lead", to: "end" },
        },
      },
    });
    const store = Store.open(factory);
    const agent = new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "code", reply: reply.done({ diff: "small" }) },
      ]),
    );
    const executor = new Executor({
      factory,
      store,
      driver: agent,
      stopAfterStage: "build",
    });
    const task = executor.createTask("Build it.", { entryStage: "build" });
    const outcome = await executor.run(task.id);

    expect(outcome.status).toBe("completed");
    expect(agent.calls.map((c) => c.meta.stage)).toEqual(["code"]);
    expect(store.getTask(task.id)?.result).toEqual({
      stages: {
        build: { stages: { code: { diff: "small" } }, endedAt: "code" },
      },
      endedAt: "build",
    });
    expect(rebuildTaskState(store.events(task.id))).toEqual(
      store.taskState(task.id),
    );
    store.close();
  });
});
