/**
 * What the tests of `ofs start --serve` share: the command started in this process, with what it
 * printed so far, an agent whose turn waits for the test, and a home with one queued task.
 */
import { afterEach, expect } from "vitest";
import type { CliOptions } from "../../src/cli/context.js";
import { runCli } from "../../src/cli/program.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { http } from "../ui/helpers.js";
import {
  cli,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

/**
 * The tests' folders. They are made here, before the hook below that stops what a test left
 * running: hooks run last-registered first, so a runner is stopped before its home is removed.
 * Windows refuses to remove a folder whose files a process still holds open.
 */
export const temp = useTemp();
const built = useBuiltCli("modules");

/** The built CLI entry the tests' servers run from. */
export const builtEntry = () => built.entry();

/** A promise and the function that settles it. */
function latch() {
  const settle: Array<() => void> = [];
  const promise = new Promise<void>((done) => {
    settle.push(done);
  });
  return { promise, resolve: () => settle.forEach((done) => done()) };
}

/** A turn of `implement` that waits until the test lets it go. */
const held: Array<() => void> = [];

export function heldAgent() {
  const go = latch();
  const asked = latch();
  const script = scriptTable(sampleRules());
  const factory: NonNullable<CliOptions["runtime"]>["driverFactory"] = (ctx) =>
    new FakeAgent(
      async (turn) => {
        if (turn.meta.stage === "implement") {
          asked.resolve();
          await go.promise;
        }
        return script(turn);
      },
      { sessions: ctx.sessions },
    );
  held.push(go.resolve);
  return { factory, release: go.resolve, asked: asked.promise };
}

/** `ofs start` in this process: what it printed so far, and its end. */
export class Started {
  out = "";
  err = "";
  readonly done: Promise<number>;

  constructor(
    args: string[],
    home: string,
    options: {
      env?: NodeJS.ProcessEnv;
      driverFactory?: NonNullable<CliOptions["runtime"]>["driverFactory"];
      /** The CLI entry the server's process is started from. Default: the built one. */
      entry?: string;
      /** `restart` in place of `start`. */
      command?: "restart";
    } = {},
  ) {
    this.done = runCli(
      [options.command ?? "start", ...args],
      {
        stdout: (t) => void (this.out += t),
        stderr: (t) => void (this.err += t),
      },
      {
        env: personEnv({ ...options.env, OFS_HOME: home }),
        interactive: true,
        // The server is a process of its own: started from a build, restarted without the real waits.
        serve: {
          entry: options.entry ?? built.entry(),
          firstMs: 20,
          capMs: 80,
        },
        runtime: {
          pollMs: 20,
          ...(options.driverFactory && {
            driverFactory: options.driverFactory,
          }),
        },
      },
    );
  }

  /** Resolves once it printed something that matches; fails when it ended without. */
  async said(pattern: RegExp): Promise<RegExpExecArray> {
    let ended = false;
    void this.done.then(() => {
      ended = true;
    });
    for (;;) {
      const found = pattern.exec(this.out);
      if (found) return found;
      if (ended)
        throw new Error(
          `ended without ${String(pattern)}:\n${this.out}${this.err}`,
        );
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  async port(): Promise<number> {
    const [, port] = await this.said(/control room: http:\/\/[^\s/]+:(\d+)\//);
    return Number(port);
  }
}

const running: Started[] = [];
afterEach(async () => {
  // A test that failed with a turn still held: let it go, or its runner never stops.
  for (const release of held.splice(0)) release();
  for (const started of running.splice(0)) {
    process.emit("SIGTERM", "SIGTERM");
    await started.done;
  }
});

export function start(
  args: string[],
  home: string,
  options: ConstructorParameters<typeof Started>[2] = {},
): Started {
  const started = new Started(args, home, options);
  running.push(started);
  return started;
}

/** The test has ended this command itself (`ofs stop`): nothing is left to interrupt. */
export function forget(started: Started): void {
  running.splice(running.indexOf(started), 1);
}

/** Ends a started command as Ctrl-C does, and returns its exit code. */
export async function interrupt(started: Started): Promise<number> {
  forget(started);
  process.emit("SIGTERM", "SIGTERM");
  return started.done;
}

/** `ofs start` run to its end in this process. */
export async function finished(
  args: string[],
  home: string,
  options: ConstructorParameters<typeof Started>[2] = {},
): Promise<{ code: number; out: string; err: string }> {
  const started = new Started(args, home, options);
  const code = await started.done;
  return { code, out: started.out, err: started.err };
}

/** Whether anything accepts a connection on the port. */
export function listening(port: number): Promise<boolean> {
  return http(port, "/api/overview").then(
    () => true,
    () => false,
  );
}

/** A home with one factory and one queued task. */
export async function queued(): Promise<{ home: string; task: string }> {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: "serve-factory",
    repositories: [],
  });
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const run = await cli(
    ["run", "served work", "--detach", "--factory", "serve-factory"],
    { home },
  );
  expect(run.code, run.err).toBe(0);
  return { home, task: taskIdFrom(run.out) };
}
