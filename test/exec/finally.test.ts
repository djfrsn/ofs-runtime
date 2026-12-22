/**
 * `x-ofs.finally`: the steps the runtime runs each time a task reaches an end, however it ends
 * (docs/execution.md). The steps run in order, after the event of the end; a step that fails does
 * not stop the next one and changes nothing about the task; a step that started and has no end in
 * the log is not run again.
 *
 * Deterministic: the steps are `sh` one-liners in a scratch `OFS_HOME`, and each writes a line to
 * a file of the task folder, so the test reads the order they ran in.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { cancelTask, retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { OfsEvent } from "../../src/exec/events.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A step that appends its name and the end the task reached to `order` in the task folder. */
function step(name: string, extra: JsonObject = {}): JsonObject {
  return {
    name,
    shell: "sh",
    command: `printf '%s:%s\\n' ${name} "$OFS_TASK_STATUS" >> order`,
    ...extra,
  };
}

/**
 * `work` ends the task as the scripted agent says, and `x-ofs.finally` holds `steps`. The stage
 * has a check that fails when the request asks for it, which is how the task is made to fail.
 */
function factory(home: string, steps: JsonObject[], checks: JsonObject[] = []) {
  return makeFactory({
    name: "cleanup",
    root: `${home}/checkouts/cleanup`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: {
        work: {
          worker: "foreman",
          prompt: "Do the work.",
          x: checks.length > 0 ? { checks, maxAttempts: 0 } : {},
          to: "end",
        },
      },
    },
    blueprintX: { finally: steps },
  });
}

const WORK = [
  {
    kind: "stage" as const,
    stage: "work",
    reply: reply.done({ summary: "done" }),
  },
];

function newExecutor(effective: EffectiveFactory, store: Store): Executor {
  return new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(scriptTable(WORK), { sessions: store.sessions }),
  });
}

/** The lines the steps appended, in the order they ran. */
function order(store: Store, taskId: string): string[] {
  const file = join(taskWorkspacePath(store.paths, taskId), "order");
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

/** `<step>:<result>` of every `finally.ended` of the log, in order. */
function ended(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "finally.ended"
      ? [`${e.payload.step}:${e.payload.result}:${e.payload.end}`]
      : [],
  );
}

describe("a runtime that is asked to stop while a step of x-ofs.finally runs", () => {
  it("leaves the steps after it to the next run", async () => {
    const effective = factory(ctx.home, [step("notify"), step("cleanup")]);
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    const stop = new AbortController();
    await executor.run(task.id, {
      stop: stop.signal,
      // The request is there once the first step has ended.
      look: () => {
        if (ended(store.events(task.id)).length > 0) stop.abort();
      },
    });
    expect(order(store, task.id)).toEqual(["notify:completed"]);
    await executor.run(task.id);
    expect(order(store, task.id)).toEqual([
      "notify:completed",
      "cleanup:completed",
    ]);
  });
});

describe("the steps of x-ofs.finally", () => {
  it("run in order after a completed task, and change nothing about it", async () => {
    const effective = factory(ctx.home, [step("notify"), step("cleanup")]);
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    const outcome = await executor.run(task.id);

    expect(outcome.status).toBe("completed");
    expect(order(store, task.id)).toEqual([
      "notify:completed",
      "cleanup:completed",
    ]);
    expect(ended(store.events(task.id))).toEqual([
      "notify:success:completed",
      "cleanup:success:completed",
    ]);
    // Every step's start is in the log before its end, and the end of the task before both.
    const types = store.events(task.id).map((e) => e.type);
    expect(types.indexOf("task.completed")).toBeLessThan(
      types.indexOf("finally.started"),
    );
    expect(store.getTask(task.id)?.status).toBe("completed");
    expect(verifyTaskState(store, task.id).differences).toEqual([]);
    store.close();
  });

  it("run after a failed task, with the reason in the environment", async () => {
    const effective = factory(
      ctx.home,
      [
        {
          name: "notify",
          shell: "sh",
          command:
            'printf \'%s:%s:%s\\n\' notify "$OFS_TASK_STATUS" "$OFS_TASK_REASON" >> order',
        },
      ],
      [{ name: "tests", run: "exit 1" }],
    );
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    const outcome = await executor.run(task.id);

    expect(outcome.status).toBe("failed");
    const line = order(store, task.id)[0] ?? "";
    expect(line.startsWith("notify:failed:")).toBe(true);
    expect(line).toContain("check tests failed");
    // The step changed nothing: the task is still failed, with its own reason.
    expect(store.getTask(task.id)?.status).toBe("failed");
    expect(store.getTask(task.id)?.failureReason).toBe(outcome.failureReason);
    store.close();
  });

  it("run after a cancelled task, with the cancel reason", async () => {
    const effective = factory(ctx.home, [
      {
        name: "notify",
        shell: "sh",
        command:
          'printf \'%s:%s:%s\\n\' notify "$OFS_TASK_STATUS" "$OFS_TASK_REASON" >> order',
      },
    ]);
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    cancelTask(store, task.id, {
      by: "person",
      channel: "cli",
      reason: "not needed",
    });
    const outcome = await executor.run(task.id);

    expect(outcome.status).toBe("cancelled");
    expect(order(store, task.id)).toEqual(["notify:cancelled:not needed"]);
    store.close();
  });

  it("keep going when one step fails, and the task's result is unchanged", async () => {
    const effective = factory(ctx.home, [
      { name: "broken", shell: "sh", command: "exit 3" },
      step("cleanup"),
    ]);
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    const outcome = await executor.run(task.id);

    expect(outcome.status).toBe("completed");
    expect(outcome.failureReason).toBeUndefined();
    // The second step ran although the first failed.
    expect(order(store, task.id)).toEqual(["cleanup:completed"]);
    expect(ended(store.events(task.id))).toEqual([
      "broken:fail:completed",
      "cleanup:success:completed",
    ]);
    const failed = store
      .events(task.id)
      .find((e) => e.type === "finally.ended" && e.payload.result === "fail");
    expect(
      failed?.type === "finally.ended" ? failed.payload.reason : undefined,
    ).toContain("exit code 3");
    store.close();
  });

  it("run again after `ofs retry` and a second end, logged with the end each run belongs to", async () => {
    const effective = factory(
      ctx.home,
      [step("notify")],
      // A check runs through this machine's shell (`cmd.exe` on Windows), so it is written
      // for both: node decides, and the line holds nothing either shell expands.
      [
        {
          name: "tests",
          run: `node -e "process.exit(require('fs').existsSync(process.env.OFS_TASK_ID + '.pass') ? 0 : 1)"`,
        },
      ],
    );
    const store = Store.open(effective);
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Do it.");
    expect((await executor.run(task.id)).status).toBe("failed");
    expect(order(store, task.id)).toEqual(["notify:failed"]);

    // The check passes now, so the retry reaches the end of the blueprint.
    const dir = taskWorkspacePath(store.paths, task.id);
    writeFileSync(join(dir, `${task.id}.pass`), "");
    retryTask(store, task.id, { by: "person", channel: "cli" });
    expect((await executor.run(task.id)).status).toBe("completed");

    expect(order(store, task.id)).toEqual([
      "notify:failed",
      "notify:completed",
    ]);
    // The step itself succeeds both times; `end` says which end of the task each run follows.
    expect(ended(store.events(task.id))).toEqual([
      "notify:success:failed",
      "notify:success:completed",
    ]);
    // Each run names the end it belongs to by the sequence number of that end's event.
    const ends = store
      .events(task.id)
      .flatMap((e) => (e.type === "finally.ended" ? [e.payload.endSeq] : []));
    expect(new Set(ends).size).toBe(2);
    store.close();
  });
});

describe("the crash rule of the finally steps", () => {
  it("completes the steps the end still owes, and never runs one that started again", async () => {
    const effective = factory(ctx.home, [
      step("notify"),
      step("cleanup"),
      step("report"),
    ]);
    const store = Store.open(effective);
    const task = newExecutor(effective, store).createTask("Do it.");
    // A process that reached the end and died in the middle of the steps: `notify` ended,
    // `cleanup` started and never ended, `report` never started.
    const crashing = new Executor({
      factory: effective,
      store,
      driver: new FakeAgent(scriptTable(WORK), { sessions: store.sessions }),
    });
    // Run with no steps declared, so the end is reached and nothing of `finally` runs.
    // It stands for the same process and files (the digest says so): an end owes the steps of
    // the factory the task ran under.
    const bare = new Executor({
      factory: factory(ctx.home, []),
      factoryDigest: crashing.digest,
      store,
      driver: new FakeAgent(scriptTable(WORK), { sessions: store.sessions }),
    });
    expect((await bare.run(task.id)).status).toBe("completed");
    const endSeq =
      store.events(task.id).find((e) => e.type === "task.completed")?.seq ?? 0;
    store.append(
      task.id,
      [
        {
          type: "finally.started",
          payload: {
            end: "completed",
            endSeq,
            step: "cleanup",
            index: 1,
            shell: "sh",
            command: "cleanup",
          },
        },
      ],
      { runId: `${task.id}/root` },
    );

    // The next process that looks at the factory finishes what is left.
    await crashing.run(task.id);
    expect(order(store, task.id)).toEqual([
      "notify:completed",
      "report:completed",
    ]);
    // `cleanup` is not run again, and the task is still completed.
    expect(ended(store.events(task.id)).map((e) => e.split(":")[0])).toEqual([
      "notify",
      "report",
    ]);
    expect(store.getTask(task.id)?.status).toBe("completed");
    // Looking again changes nothing: every step of the end is accounted for.
    const count = store.countTaskEvents(task.id);
    await crashing.run(task.id);
    expect(store.countTaskEvents(task.id)).toBe(count);
    store.close();
  });
});
