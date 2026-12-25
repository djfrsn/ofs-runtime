/**
 * Shared by the tests that start and stop a real runner from the control room: a scratch home
 * with one queued task whose turn the mock agent holds until a file is written, `ofs` as a process
 * of a terminal, and the runners the page started, which are ended before their home is removed.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { stringify } from "yaml";
import { RUNNER_PATH } from "../../src/app/act.js";
import { registerFactory } from "../../src/registry/registry.js";
import type { RunnerResponse } from "../../src/ui/server/api/runner-types.js";
import { alive, mockAdapterSetting } from "../harness/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http } from "../ui/helpers.js";

const temp = useTemp();

/** A home with one queued task, whose `implement` turn is held until `go` is written. */
export interface Held {
  home: string;
  task: string;
  go: string;
}

export async function heldTask(): Promise<Held> {
  const home = temp("home");
  const go = join(temp("hold"), "go");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapterSetting(temp("mock-state")) },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
    }),
  );
  const dir = writeFactory(temp("factory"), {
    name: "page-factory",
    repositories: [],
    implementerExtra: "x-role: worker\n",
  });
  const yaml = join(dir, "factory.yaml");
  const result = { status: "done", outputs: { summary: "wrote change.txt" } };
  const prompt = `Make the change.\n@write change.txt ready\n@until ${go}\n@result ${JSON.stringify(result)}\n`;
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8").replace(
      "prompt: Make the change and write change.txt.",
      () => `prompt: ${JSON.stringify(prompt)}`,
    ),
  );
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const queued = await cli(
    ["run", "held work", "--detach", "--factory", "page-factory"],
    { home },
  );
  expect(queued.code, queued.err).toBe(0);
  return { home, task: taskIdFrom(queued.out), go };
}

/** Resolves once no process has this id. */
export async function exited(pid: number): Promise<void> {
  while (alive(pid)) await new Promise((r) => setTimeout(r, 10));
}

/**
 * A runner the page started is no child of the test: it is ended, if a test left it, before the
 * home it holds open is removed.
 */
export function endBeforeRemoval(pid: number): void {
  closeBeforeRemoval(async () => {
    if (!alive(pid)) return;
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Gone between the look and the signal.
    }
    await exited(pid);
  });
}

/** `ofs` with these arguments as a terminal's process over `home`: what it printed and its exit. */
export class Terminal {
  out = "";
  readonly pid: number;
  readonly exited: Promise<number | null>;
  private readonly child: ChildProcess;

  constructor(entry: string, home: string, args: string[]) {
    this.child = spawn(process.execPath, [entry, ...args], {
      env: personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (this.child.pid === undefined) throw new Error("ofs did not start");
    this.pid = this.child.pid;
    const heard = (text: Buffer) => {
      this.out += text.toString();
    };
    this.child.stdout?.on("data", heard);
    this.child.stderr?.on("data", heard);
    this.exited = new Promise((resolve) => {
      this.child.on("close", resolve);
    });
    closeBeforeRemoval(async () => {
      if (this.running) this.child.kill("SIGKILL");
      await this.exited;
    });
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null;
  }

  /** Resolves once the process printed what `pattern` finds, with the match; rejects when it exits without. */
  async said(pattern: RegExp): Promise<RegExpExecArray> {
    for (;;) {
      const found = pattern.exec(this.out);
      if (found !== null) return found;
      if (!this.running)
        throw new Error(`exited without saying ${pattern}:\n${this.out}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}

/** What `GET /api/runner` says on a port. */
export const runnerOn = async (port: number): Promise<RunnerResponse> =>
  JSON.parse((await http(port, RUNNER_PATH)).body);

/** Waits until the read says of the runner what `wanted` asks. */
export async function runnerSays(
  port: number,
  wanted: (runner: RunnerResponse) => boolean,
): Promise<RunnerResponse> {
  for (;;) {
    const runner = await runnerOn(port);
    if (wanted(runner)) return runner;
    await new Promise((r) => setTimeout(r, 20));
  }
}
