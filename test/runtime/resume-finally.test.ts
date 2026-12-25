/**
 * `ofs resume` on a terminal task whose `x-ofs.finally` steps a dead process left mid-run: the
 * crash rule (docs/execution.md, spec point 15) says the next process that looks at the factory
 * completes what is left, and names `ofs start` and `ofs resume` as that process. `ofs start`
 * (via `continueTask`/`Executor.run`, see `runnable` in `src/runtime/run.ts`) already does this;
 * `ofs resume`'s CLI layer used to return early for every terminal task before checking.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { factoryState } from "../../src/exec/factory-digest.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath, type FactoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { cli, fakeDrivers, present, useTemp, saysOf } from "./helpers.js";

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
    expect(resumed.out).toMatch(saysOf(taskId, "completed"));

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

/** Runs a task of the registered factory to its end and stops after `first`; returns its id. */
async function stoppedAfterFirst(env: NodeJS.ProcessEnv): Promise<string> {
  const entry = present(readConfig(env).factories[0], "the registered factory");
  const work = {
    kind: "stage" as const,
    stage: "work",
    reply: reply.done({ summary: "done" }),
  };
  const rt = openRuntime({ env, driverFactory: fakeDrivers([work]).factory });
  try {
    const { executor, store } = await rt.prepare(entry);
    const { id } = executor.createTask("Do it.");
    const stop = new AbortController();
    const ran = await executor.run(id, {
      stop: stop.signal,
      look: () => {
        if (store.eventsOf(id, ["finally.ended"]).length > 0) stop.abort();
      },
    });
    expect(ran.status).toBe("completed");
    expect(order(store.paths, id)).toEqual(["first"]);
    return id;
  } finally {
    await rt.close();
  }
}

/** The state store of the one registered factory. */
function openStore(env: NodeJS.ProcessEnv): Store {
  const entry = present(readConfig(env).factories[0], "the factory");
  return Store.open({ name: entry.name, root: entry.path }, { env });
}

describe("steps a stop left to the next process, under changed factory files", () => {
  const changes: [string, (yaml: string) => string][] = [
    ["still declare the step", (y) => y.replace("Do the work", "Do")],
    [
      "declare no steps",
      (y) => y.replace(/ {2}x-ofs:[\s\S]*(?= {2}stages:)/, ""),
    ],
  ];

  it.each(changes)(
    "run under the files the task ran under, with one event, when the files %s",
    async (_files, change) => {
      const home = temp("home");
      const factory = temp("factory");
      writeFinallyFactory(factory);
      const env = { ...process.env, OFS_HOME: home };
      await registerFactory(factory, { env });
      const taskId = await stoppedAfterFirst(env);
      const file = join(factory, "factory.yaml");
      writeFileSync(file, change(readFileSync(file, "utf8")));
      for (let i = 0; i < 2; i += 1) {
        const started = await cli(["start", "--drain"], {
          home,
          driverFactory: fakeDrivers().factory,
        });
        expect(started.code, started.err).toBe(0);
      }

      const store = openStore(env);
      try {
        expect(order(store.paths, taskId)).toEqual(["first", "second"]);
        expect(store.eventsOf(taskId, ["finally.not_run"])).toEqual([]);
        const went = store.eventsOf(taskId, ["factory.continued"]);
        expect(went).toHaveLength(1);
        const { from, to } = present(went[0], "the event").payload;
        expect(from).toBe(factoryState(store, taskId).digest);
        expect(to).not.toBe(from);
      } finally {
        store.close();
      }
    },
  );

  // The names of the steps come from the log: the changed files may not declare them any more.
  it.each(changes)(
    "are recorded once as not run, and shown, without a copy of the task's files, when the files %s",
    async (_files, change) => {
      const home = temp("home");
      const factory = temp("factory");
      writeFinallyFactory(factory);
      const env = { ...process.env, OFS_HOME: home };
      await registerFactory(factory, { env });
      const taskId = await stoppedAfterFirst(env);
      const file = join(factory, "factory.yaml");
      const original = readFileSync(file, "utf8");
      const changed = change(original);
      expect(changed).not.toBe(original);
      writeFileSync(file, changed);
      // A task last run by a version that kept no copies has none.
      const before = openStore(env);
      const { digest } = factoryState(before, taskId);
      rmSync(join(before.blobDir, present(digest, "the task's digest")));
      before.close();

      const run = async (...args: string[]): Promise<string> => {
        const done = await cli(args, {
          home,
          driverFactory: fakeDrivers().factory,
        });
        expect(done.code, done.out + done.err).toBe(0);
        return done.out;
      };
      // The second process finds the event and adds none.
      await run("start", "--drain");
      await run("start", "--drain");

      const entry = present(readConfig(env).factories[0], "the factory");
      const store = Store.open({ name: entry.name, root: entry.path }, { env });
      try {
        expect(order(store.paths, taskId)).toEqual(["first"]);
        const events = store.eventsOf(taskId, ["finally.not_run"]);
        expect(events.map((e) => [e.payload.end, e.payload.steps])).toEqual([
          ["completed", ["second"]],
        ]);
        const reason = present(events[0], "the event").payload.reason;
        expect(reason).toContain(
          "the factory's files are not the ones the task ran under",
        );
        expect(await run("show", taskId)).toContain(
          `  finally second (after completed): not-run — ${reason}\n`,
        );

        // When the steps run is unchanged: with the task's own files back, a next process runs it.
        writeFileSync(file, original);
        await run("start", "--drain");
        expect(order(store.paths, taskId)).toEqual(["first", "second"]);
        expect(await run("show", taskId)).not.toContain("not-run");
      } finally {
        store.close();
      }
    },
  );
});

describe("finished tasks that owe no step, while ofs start polls", () => {
  it.each([
    ["declares steps", (y: string) => y],
    [
      "declares no steps",
      (y: string) => y.replace(/ {2}x-ofs:[\s\S]*(?= {2}stages:)/, ""),
    ],
  ])(
    "are not read again until their log or the steps change, in a factory that %s",
    async (_name, edit) => {
      const home = temp("home");
      const factory = temp("factory");
      writeFinallyFactory(factory);
      const file = join(factory, "factory.yaml");
      const yaml = edit(readFileSync(file, "utf8"));
      writeFileSync(file, yaml);
      const env = { ...process.env, OFS_HOME: home };
      await registerFactory(factory, { env });
      const entry = present(readConfig(env).factories[0], "the factory");
      const work = {
        kind: "stage" as const,
        stage: "work",
        reply: reply.done({ summary: "done" }),
      };
      const rt = openRuntime({
        env,
        pollMs: 2,
        driverFactory: fakeDrivers([work]).factory,
      });
      const quit = new AbortController();
      let loop: Promise<unknown> = Promise.resolve();
      try {
        const { executor, store } = await rt.prepare(entry);
        const ids = ["One.", "Two."].map((r) => executor.createTask(r).id);
        for (const id of ids)
          expect((await executor.run(id)).status).toBe("completed");

        // Every read of one task's events or lease; each poll lists the tasks once.
        const reads = [
          vi.spyOn(store, "rawTaskEvents"),
          vi.spyOn(store, "leaseOwner"),
        ];
        const readsOf = (id: string) =>
          reads.flatMap((r) => r.mock.calls).filter(([task]) => task === id)
            .length;
        const listed = vi.spyOn(store, "listTasks");
        const polls = (more: number) => {
          const until = listed.mock.calls.length + more;
          return vi.waitFor(
            () => expect(listed.mock.calls.length).toBeGreaterThan(until),
            { interval: 2, timeout: 10_000 },
          );
        };
        const said: string[] = [];
        loop = runStartLoop(rt, {
          signal: quit.signal,
          log: (line) => said.push(line),
        });
        await polls(2);
        const first = ids.map(readsOf);
        for (const n of first) expect(n).toBeGreaterThan(0);
        await polls(10);
        expect(ids.map(readsOf)).toEqual(first);
        expect(said).toEqual([]);

        // An end event another process adds: that task is looked at again, the other is not.
        const [one, two] = [present(ids[0], "one"), present(ids[1], "two")];
        const end = present(
          store.eventsOf(one, ["task.completed"])[0],
          "the end",
        );
        store.append(
          one,
          [
            {
              type: "finally.owed",
              payload: { end: "completed", endSeq: end.seq, steps: ["other"] },
            },
          ],
          { runId: `${one}/root` },
        );
        const running = (id: string) =>
          `running ${entry.name} ${id} (completed)`;
        await vi.waitFor(() => expect(said).toContain(running(one)), {
          timeout: 10_000,
        });
        await polls(2);
        expect(said).not.toContain(running(two));

        // Other steps in the registered folder: every finished task may owe one of them.
        writeFileSync(
          file,
          yaml.replace(
            "  stages:\n",
            `${yaml.includes("finally:") ? "" : "  x-ofs:\n    finally:\n"}      - name: third\n        shell: sh\n        command: "true"\n  stages:\n`,
          ),
        );
        await vi.waitFor(() => expect(said).toContain(running(two)), {
          timeout: 10_000,
        });
      } finally {
        quit.abort();
        await loop;
        await rt.close();
      }
    },
  );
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
