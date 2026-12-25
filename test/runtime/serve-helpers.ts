/**
 * What the tests of `ofs start --serve` share: the command started in this process, with what it
 * printed so far, an agent whose turn waits for the test, and a home with one queued task.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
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
 * The tests' folders. They are removed when the file has ended, since its tests may run beside each
 * other: by then every runner is stopped. Windows refuses to remove a folder whose files a process
 * still holds open.
 */
export const temp = useTemp("file");
const built = useBuiltCli("quick");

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

/** The command whose code is running: a listener it adds to this process is its own. */
const commands = new AsyncLocalStorage<Started>();
const heard = (event: string | symbol, listener: () => void) => {
  if (event === "SIGTERM") commands.getStore()?.onSignal.push(listener);
};
beforeAll(() => void process.on("newListener", heard));
afterAll(() => void process.off("newListener", heard));

/** `ofs start` in this process: what it printed so far, and its end. */
export class Started {
  out = "";
  err = "";
  /** What this command does on SIGTERM. The commands of the tests beside it have their own. */
  readonly onSignal: Array<() => void> = [];
  /** The test has ended it, or waits for its end itself. */
  forgotten = false;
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
    const run = () =>
      runCli(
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
    this.done = commands.run(this, run);
  }

  /** Tells this command, and no other of this process, that the process got SIGTERM. */
  signal(): void {
    for (const stop of this.onSignal.splice(0)) stop();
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

/** What one test left to end: its commands, and the turns it holds. */
class Left {
  private readonly held: Array<() => void> = [];
  private readonly running: Started[] = [];

  /** An agent whose turn of `implement` waits until the test lets it go. */
  readonly heldAgent = () => {
    const go = latch();
    const asked = latch();
    const script = scriptTable(sampleRules());
    const factory: NonNullable<CliOptions["runtime"]>["driverFactory"] = (
      ctx,
    ) =>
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
    this.held.push(go.resolve);
    return { factory, release: go.resolve, asked: asked.promise };
  };

  readonly start = (
    args: string[],
    home: string,
    options: ConstructorParameters<typeof Started>[2] = {},
  ): Started => {
    const started = new Started(args, home, options);
    this.running.push(started);
    return started;
  };

  async end(): Promise<void> {
    // A test that failed with a turn still held: let it go, or its runner never stops.
    for (const release of this.held.splice(0)) release();
    for (const started of this.running.splice(0)) {
      if (started.forgotten) continue;
      started.signal();
      await started.done;
    }
  }
}

const left = new Left();
afterEach(() => left.end());

/** `ofs start` in this process, ended after the test, in a file whose tests run one after another. */
export const { start } = left;

/**
 * `start` and `heldAgent` of one test that runs beside others. What it leaves is ended with it:
 * give the `onTestFinished` of its context.
 */
export function runners(
  onTestFinished: (end: () => Promise<void>) => void,
): Pick<Left, "start" | "heldAgent"> {
  const mine = new Left();
  onTestFinished(() => mine.end());
  return mine;
}

/** The test has ended this command itself (`ofs stop`): nothing is left to interrupt. */
export function forget(started: Started): void {
  started.forgotten = true;
}

/** Ends a started command as Ctrl-C does, and returns its exit code. */
export async function interrupt(started: Started): Promise<number> {
  forget(started);
  started.signal();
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
