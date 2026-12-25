/**
 * A long-running `ofs start` holds one build for each copy of a factory's files that its tasks run
 * under: a task created after an edit runs on a new build right away, beside an older task that
 * goes on with the files it started with, and files that do not validate stop neither.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryDigest } from "../../src/exec/factory-digest.js";
import { validateFactory } from "../../src/load/index.js";
import type { AgentDriver, TurnRequest } from "../../src/model/types.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime, type DriverFactory } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const PROMPTS = ["Report what was done.", "Report what was done, in one line."];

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
  /** The prompts of every turn of a task. */
  prompts: (taskId: string) => string[];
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
  const prompts = (taskId: string) =>
    drivers
      .calls()
      .filter((call) => call.sessionKey.includes(taskId))
      .map((call) => call.prompt);
  return {
    factory,
    hold,
    built: () => built,
    closed: () => closed,
    prompts,
  };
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

describe("a long-running ofs start while the files are edited", () => {
  it("runs a task created under the new files on a new build while an older task still runs, and ends both on their own files", async () => {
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
      expect(store.getTask(older)?.status).toBe("running");

      hold.release();
      await until(
        () => store.getTask(older)?.status === "waiting_gate",
        "the older task reaches its gate",
      );
      // With no run left on any build, all are closed.
      await until(
        () => drivers.closed() === drivers.built(),
        "every build is closed",
      );

      for (const id of [older, newer]) {
        const gate = present(
          store.listGates({ taskId: id, status: "open" })[0],
          "the task's gate",
        );
        const answered = await s.other([
          "answer",
          gate.id,
          "approve",
          "--no-run",
        ]);
        expect(answered.code, answered.err).toBe(0);
        await until(
          () => store.getTask(id)?.status === "completed",
          "the task ends",
        );
      }
      const reports = (id: string) =>
        drivers.prompts(id).filter((p) => p.includes("Report what was done"));
      expect(reports(older)).toEqual([
        expect.stringContaining(present(PROMPTS[0], "the first prompt")),
      ]);
      expect(reports(newer)).toEqual([
        expect.stringContaining(present(PROMPTS[1], "the second prompt")),
      ]);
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
      const events = kept.store.events(taskId).length;
      await expect(kept.executor.run(taskId)).rejects.toThrow(
        "runs under other files of factory",
      );
      expect(kept.store.events(taskId)).toHaveLength(events);
      expect(kept.store.getTask(taskId)?.status).toBe("queued");
      // A run of the task gets a build of its own files.
      const use = await runtime.useFor(s.entry, taskId);
      try {
        expect(use.build).not.toBe(kept);
        expect(use.build.digest).toBe(await s.filesDigest());
        const outcome = await use.build.executor.run(taskId);
        expect(outcome.status).toBe("waiting_gate");
      } finally {
        await use.done();
      }
    } finally {
      await runtime.close();
    }
  });
});

describe("a long-running ofs start and files that do not validate", () => {
  it("runs the open tasks to their gate, on the files they started with", async () => {
    const s = await setup("broken");
    const taskId = taskIdFrom(
      (await s.other(["run", "work", "--detach", "--factory", s.name])).out,
    );
    // A file caught half-way through an edit: it does not validate when the loop reads it.
    const valid = readFileSync(s.file, "utf8");
    writeFileSync(s.file, valid.replace('"0.2.0"', '"9.9.9"'));
    const runtime = openRuntime({
      env: s.env,
      driverFactory: fakeDrivers().factory,
      pollMs: 10,
    });
    const controller = new AbortController();
    const lines: string[] = [];
    try {
      const loop = runStartLoop(runtime, {
        signal: controller.signal,
        log: (line) => lines.push(line),
      });
      await until(
        () => runtime.store(s.entry).getTask(taskId)?.status === "waiting_gate",
        "the task runs to its gate",
      );
      controller.abort();
      await loop;
      expect(lines.join("\n")).not.toContain("skipping factory");
    } finally {
      controller.abort();
      await runtime.close();
    }
  });
});
