/**
 * `ofs resume` on a terminal task whose `x-ofs.finally` steps a dead process left mid-run: the
 * crash rule (docs/execution.md, spec point 15) says the next process that looks at the factory
 * completes what is left, and names `ofs start` and `ofs resume` as that process. `ofs start`
 * (via `continueTask`/`Executor.run`, see `runnable` in `src/runtime/run.ts`) already does this;
 * `ofs resume`'s CLI layer used to return early for every terminal task before checking.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath, type FactoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { cli, fakeDrivers, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** A factory with one trivial stage and two `x-ofs.finally` steps that each append a line to `order`. */
function writeFinallyFactory(dir: string): void {
  mkdirSync(join(dir, "workers/foreman"), { recursive: true });
  writeFileSync(
    join(dir, "factory.yaml"),
    `schemaVersion: "0.2.0"
name: finally-crash-factory
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: work
  x-ofs:
    finally:
      - name: first
        shell: sh
        command: printf 'first\\n' >> order
      - name: second
        shell: sh
        command: printf 'second\\n' >> order
  stages:
    work:
      worker: foreman
      prompt: Do the work.
      outputs: A summary.
      to: end
`,
  );
  writeFileSync(
    join(dir, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
}

/** Lines the finally steps appended to the task's workspace, in the order they ran. */
function order(paths: FactoryPaths, taskId: string): string[] {
  const file = join(taskWorkspacePath(paths, taskId), "order");
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

describe("ofs resume completes x-ofs.finally steps a crash left unfinished", () => {
  it("runs the step the end still owes, never the one already started, then returns promptly next time", async () => {
    const home = temp("home");
    const factory = temp("factory");
    writeFinallyFactory(factory);
    const env = { ...process.env, OFS_HOME: home };
    await registerFactory(factory, { env });
    const entry = present(
      readConfig(env).factories[0],
      "the registered factory",
    );

    let taskId!: string;
    const rt = openRuntime({ env, driverFactory: fakeDrivers().factory });
    try {
      const prepared = await rt.prepare(entry);
      // Drives the task to its end with no `x-ofs.finally` declared, so the crash below can be
      // set up by hand: a bare clone of the real effective factory, sharing the same store.
      const bare: EffectiveFactory = { ...prepared.effective };
      if (bare.blueprint) bare.blueprint = { ...bare.blueprint, ext: {} };
      const bareExecutor = new Executor({
        factory: bare,
        // The task runs under the registered factory's files: an end owes the steps of the
        // factory the task ran under, and of no other.
        factoryDigest: prepared.executor.digest,
        store: prepared.store,
        driver: new FakeAgent(
          scriptTable([
            {
              kind: "stage",
              stage: "work",
              reply: reply.done({ summary: "done" }),
            },
          ]),
          { sessions: prepared.store.sessions },
        ),
      });
      const task = bareExecutor.createTask("Do it.");
      taskId = task.id;
      const outcome = await bareExecutor.run(taskId);
      expect(outcome.status).toBe("completed");
      expect(order(prepared.store.paths, taskId)).toEqual([]);

      // The crash: `first` started and the process died before its end was logged (no
      // `finally.ended`); `second` never started.
      const endSeq = present(
        prepared.store.events(taskId).find((e) => e.type === "task.completed")
          ?.seq,
        "the end's sequence number",
      );
      prepared.store.append(
        taskId,
        [
          {
            type: "finally.started",
            payload: {
              end: "completed",
              endSeq,
              step: "first",
              index: 0,
              shell: "sh",
              command: "printf 'first\\n' >> order",
            },
          },
        ],
        { runId: `${taskId}/root` },
      );
    } finally {
      await rt.close();
    }

    // `ofs resume` on the now-terminal task: it still owes `second`, and must not re-run `first`.
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: fakeDrivers().factory,
    });
    expect(resumed.code, resumed.out + resumed.err).toBe(0);
    // The run-through-continueHere wording ("completed"), not the early-return one ("is completed").
    expect(resumed.out).toContain(`task ${taskId} completed`);

    const store = Store.open({ name: entry.name, root: entry.path }, { env });
    try {
      expect(order(store.paths, taskId)).toEqual(["second"]);
      const finallyEvents = store
        .events(taskId)
        .filter(
          (e) => e.type === "finally.started" || e.type === "finally.ended",
        )
        .map((e) =>
          e.type === "finally.started" || e.type === "finally.ended"
            ? [e.type, e.payload.step]
            : [],
        );
      expect(finallyEvents).toEqual([
        ["finally.started", "first"],
        ["finally.started", "second"],
        ["finally.ended", "second"],
      ]);
    } finally {
      store.close();
    }

    // Resumed again: every step of the end is accounted for (`first` dangling forever, `second`
    // done), so this is the prompt early-return path, not another run.
    const again = await cli(["resume", taskId], {
      home,
      driverFactory: fakeDrivers().factory,
    });
    expect(again.code, again.out + again.err).toBe(0);
    expect(again.out).toBe(`task ${taskId} is completed\n`);
  });
});

describe("a step declared after a task ended", () => {
  it("is not run for that task: an end owes the steps of the factory the task ran under", async () => {
    const home = temp("home");
    const factory = temp("factory");
    writeFinallyFactory(factory);
    const env = { ...process.env, OFS_HOME: home };
    await registerFactory(factory, { env });
    const entry = present(
      readConfig(env).factories[0],
      "the registered factory",
    );
    const ran = await cli(
      ["run", "--factory", "finally-crash-factory", "Do it."],
      {
        home,
        driverFactory: fakeDrivers([
          {
            kind: "stage",
            stage: "work",
            reply: { result: { status: "done", outputs: { summary: "done" } } },
          },
        ]).factory,
      },
    );
    expect(ran.code, ran.out + ran.err).toBe(0);
    const taskId = present(/task (t-[a-z0-9]+)/.exec(ran.out)?.[1], "task id");

    // The factory gains a step after the task has ended.
    const file = join(factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "  stages:\n",
        "      - name: third\n        shell: sh\n        command: printf 'third\\n' >> order\n  stages:\n".replace(
          /^ {6}- name: third/,
          "      - name: third",
        ),
      ),
    );
    const moved = readFileSync(file, "utf8");
    expect(moved).toContain("name: third");

    for (const command of [
      ["resume", taskId],
      ["start", "--drain"],
    ]) {
      const out = await cli(command, {
        home,
        driverFactory: fakeDrivers().factory,
      });
      expect(out.code, out.out + out.err).toBe(0);
    }
    const store = Store.open({ name: entry.name, root: entry.path }, { env });
    try {
      expect(order(store.paths, taskId)).toEqual(["first", "second"]);
      const types = store.events(taskId).map((e) => e.type);
      expect(types.filter((t) => t === "finally.started")).toHaveLength(2);
      // Nothing is logged on the finished task either: it is not held and waits for nobody.
      expect(types).not.toContain("factory.changed");
    } finally {
      store.close();
    }
  });
});
