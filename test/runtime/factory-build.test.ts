/**
 * A long-running `ofs start` keeps a build of a factory while its tasks run. When the files
 * change under it, the build is older than the files, not the tasks: a task created under the
 * new files runs on a new build right away, with no `factory.changed`, and a task whose digest
 * differs from the files is stopped with the files' digest, never the kept build's
 * (decision 260).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  factoryDigest,
  StaleBuildError,
} from "../../src/exec/factory-digest.js";
import { validateFactory } from "../../src/load/index.js";
import type { AgentDriver, TurnRequest } from "../../src/model/types.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime, type DriverFactory } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const PROMPTS = [
  "Report what was done.",
  "Report what was done, in one line.",
  "Report what was done, in two lines.",
];

const nothing = (): void => undefined;

/** Holds the next `implement` turn until the test lets it go. */
interface Hold {
  arm: () => void;
  /** Resolves when the held turn has started. */
  entered: () => Promise<void>;
  release: () => void;
}

interface Holding {
  factory: DriverFactory;
  hold: Hold;
  /** How many drivers were built, and how many of them were closed. */
  built: () => number;
  closed: () => number;
}

function holdingDrivers(): Holding {
  const drivers = fakeDrivers();
  let built = 0;
  let closed = 0;
  let armed = false;
  let release: () => void = nothing;
  let held = Promise.resolve();
  let markEntered: () => void = nothing;
  let entered = Promise.resolve();
  const hold: Hold = {
    arm: () => {
      armed = true;
      held = new Promise<void>((r) => {
        release = r;
      });
      entered = new Promise<void>((r) => {
        markEntered = r;
      });
    },
    entered: () => entered,
    release: () => release(),
  };
  const factory: DriverFactory = (ctx) => {
    const inner = drivers.factory(ctx);
    built += 1;
    const wrapped: AgentDriver = {
      async runTurn(request: TurnRequest) {
        if (armed && request.meta.stage === "implement") {
          armed = false;
          markEntered();
          await held;
        }
        return inner.runTurn(request);
      },
      close: () => {
        closed += 1;
        return inner.close();
      },
    };
    return wrapped;
  };
  return { factory, hold, built: () => built, closed: () => closed };
}

/**
 * Waits for a condition of a running `ofs start`. The deadline only finds a wait that will never
 * end: the loop leaves as soon as the condition holds, so a longer one costs a passing run
 * nothing, while a machine that runs this suite beside another one takes a task to its gate well
 * past five seconds — the reason `vitest.config.ts` raises its own limits for a loaded machine.
 */
async function until(test: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (!test()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function setup(prefix: string) {
  const home = temp(`${prefix}-home`);
  const name = `${prefix}-factory`;
  const dir = writeFactory(temp(prefix), { name, repositories: [] });
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(dir, { env });
  const entry = present(readConfig(env).factories[0], "the registered factory");
  const file = join(dir, "factory.yaml");
  let prompt = 0;
  /** Edits the `report` prompt to the next text, as a person or an agent can at any time. */
  const edit = () => {
    const text = readFileSync(file, "utf8");
    const from = present(PROMPTS[prompt], "a prompt to edit");
    const to = present(PROMPTS[prompt + 1], "a prompt to edit to");
    writeFileSync(file, text.replace(from, to));
    prompt += 1;
  };
  /** The digest of the files as they are now. */
  const filesDigest = async () => {
    const { effective } = await validateFactory(dir);
    return factoryDigest(present(effective, "a valid factory"));
  };
  const other = (args: string[]) =>
    cli(args, { home, cwd: home, driverFactory: fakeDrivers().factory });
  return { home, name, env, entry, file, edit, filesDigest, other };
}

describe("a long-running ofs start whose kept build is older than the files", () => {
  it("runs a task created under the new files on a new build, with no factory.changed, while an older task still runs", async () => {
    const s = await setup("stale-new");
    const drivers = holdingDrivers();
    const { factory, hold } = drivers;
    const runtime = openRuntime({
      env: s.env,
      driverFactory: factory,
      pollMs: 10,
    });
    const controller = new AbortController();
    try {
      const older = taskIdFrom(
        (await s.other(["run", "older", "--detach", "--factory", s.name])).out,
      );
      hold.arm();
      const loop = runStartLoop(runtime, { signal: controller.signal });
      // The older task is in flight on the build of the first files.
      await hold.entered();
      const firstFiles = await s.filesDigest();

      s.edit();
      // Another process creates a task under the files as they are now.
      const created = await s.other([
        "run",
        "newer",
        "--detach",
        "--factory",
        s.name,
      ]);
      const newer = taskIdFrom(created.out);
      const store = runtime.store(s.entry);
      // It runs to its gate while the older task is still held mid-turn.
      await until(
        () => store.getTask(newer)?.status === "waiting_gate",
        "the newer task reaches its gate",
      );
      expect(store.eventsOf(newer, ["factory.changed"])).toEqual([]);
      expect(store.getTask(older)?.status).toBe("running");
      // Two builds are open: the first files' for the older task, the new files' for the newer.
      expect([drivers.built(), drivers.closed()]).toEqual([2, 0]);

      hold.release();
      await until(
        () => store.getTask(older)?.status === "waiting_gate",
        "the older task reaches its gate",
      );
      expect(store.eventsOf(older, ["factory.changed"])).toEqual([]);
      // With no run left on either build, both are closed.
      await until(() => drivers.closed() === 2, "both builds are closed");

      // At its next run the older task is checked against the files as they are now.
      const gate = present(
        store.listGates({ taskId: older, status: "open" })[0],
        "the older task's gate",
      );
      const answered = await s.other([
        "answer",
        gate.id,
        "approve",
        "--no-run",
      ]);
      expect(answered.code, answered.err).toBe(0);
      await until(
        () => store.eventsOf(older, ["factory.changed"]).length > 0,
        "the older task is stopped",
      );
      expect(
        store
          .eventsOf(older, ["factory.changed"])
          .map((e) => [e.payload.from, e.payload.to]),
      ).toEqual([[firstFiles, await s.filesDigest()]]);
      controller.abort();
      await loop;
    } finally {
      controller.abort();
      await runtime.close();
    }
  });

  it("stops a task whose files changed with the files' digest, not the digest of the build it kept", async () => {
    const s = await setup("stale-old");
    // A task waits at its gate under the first files.
    const first = await s.other(["run", "first", "--factory", s.name]);
    expect(first.code, first.err).toBe(0);
    const waiting = taskIdFrom(first.out);
    const gateId = gateIdFrom(first.out);
    const created = await s.filesDigest();

    // The loop builds the second files and keeps them while another task runs on them.
    s.edit();
    const kept = await s.filesDigest();
    const busy = taskIdFrom(
      (await s.other(["run", "busy", "--detach", "--factory", s.name])).out,
    );
    const { factory, hold } = holdingDrivers();
    const runtime = openRuntime({
      env: s.env,
      driverFactory: factory,
      pollMs: 10,
    });
    const controller = new AbortController();
    try {
      hold.arm();
      const loop = runStartLoop(runtime, {
        signal: controller.signal,
        retryDelayMs: 60_000,
      });
      await hold.entered();

      // The files change again, and the waiting task's gate is answered for the loop to run.
      s.edit();
      const now = await s.filesDigest();
      const answered = await s.other(["answer", gateId, "approve", "--no-run"]);
      expect(answered.code, answered.err).toBe(0);

      const store = runtime.store(s.entry);
      await until(
        () => store.eventsOf(waiting, ["factory.changed"]).length > 0,
        "the waiting task is stopped",
      );
      const changes = store.eventsOf(waiting, ["factory.changed"]);
      expect(changes.map((e) => [e.payload.from, e.payload.to])).toEqual([
        [created, now],
      ]);
      expect(now).not.toBe(kept);
      expect(store.getTask(busy)?.status).toBe("running");
      hold.release();
      await until(
        () => store.getTask(busy)?.status === "waiting_gate",
        "the busy task finishes its run on its own build",
      );
      expect(store.eventsOf(busy, ["factory.changed"])).toEqual([]);
      controller.abort();
      await loop;
    } finally {
      controller.abort();
      await runtime.close();
    }
  });
});

describe("a build older than the files, used directly", () => {
  it("does not run a task on it, and logs nothing for it", async () => {
    const s = await setup("stale-direct");
    const runtime = openRuntime({
      env: s.env,
      driverFactory: fakeDrivers().factory,
    });
    try {
      // This process keeps its build of the first files.
      const kept = await runtime.prepare(s.entry);
      s.edit();
      const created = await s.other([
        "run",
        "newer",
        "--detach",
        "--factory",
        s.name,
      ]);
      const taskId = taskIdFrom(created.out);
      await expect(kept.executor.run(taskId)).rejects.toBeInstanceOf(
        StaleBuildError,
      );
      expect(kept.store.eventsOf(taskId, ["factory.changed"])).toEqual([]);
      expect(kept.store.getTask(taskId)?.status).toBe("queued");
      // A run that asks for the files as they are now gets a build of them.
      const use = await runtime.use(s.entry);
      try {
        expect(use.build).not.toBe(kept);
        expect(use.build.digest).toBe(await s.filesDigest());
        const outcome = await use.build.executor.run(taskId);
        expect(outcome.status).toBe("waiting_gate");
      } finally {
        await use.done();
      }
      expect(kept.store.eventsOf(taskId, ["factory.changed"])).toEqual([]);
    } finally {
      await runtime.close();
    }
  });
});

describe("a long-running ofs start and files that do not validate", () => {
  it("looks at the factory again after the retry delay, says why once, and runs its task once the files are valid", async () => {
    const s = await setup("broken-then-fixed");
    const taskId = taskIdFrom(
      (await s.other(["run", "work", "--detach", "--factory", s.name])).out,
    );
    // A file caught half-way through an edit: it does not validate when the loop reads it.
    const valid = readFileSync(s.file, "utf8");
    writeFileSync(s.file, valid.replace('"0.2.0"', '"9.9.9"'));
    const lines: string[] = [];
    const skipped = () =>
      lines.filter((line) => line.startsWith("skipping factory"));
    const runtime = openRuntime({
      env: s.env,
      driverFactory: fakeDrivers().factory,
      pollMs: 10,
    });
    const controller = new AbortController();
    try {
      const loop = runStartLoop(runtime, {
        signal: controller.signal,
        retryDelayMs: 30,
        log: (line) => lines.push(line),
      });
      await until(() => skipped().length > 0, "the factory is skipped");
      // Several retry delays pass with the same reason: it is said once.
      await new Promise((r) => setTimeout(r, 200));
      expect(skipped()).toHaveLength(1);
      const store = runtime.store(s.entry);
      expect(store.getTask(taskId)?.status).toBe("queued");

      writeFileSync(s.file, valid);
      await until(
        () => store.getTask(taskId)?.status === "waiting_gate",
        "the task runs once the files are valid",
      );
      expect(store.eventsOf(taskId, ["factory.changed"])).toEqual([]);
      controller.abort();
      await loop;
    } finally {
      controller.abort();
      await runtime.close();
    }
  });
});
