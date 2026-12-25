/**
 * What `act-runner.test.ts` needs to have several homes, runners and control rooms at once: they
 * are kept until the file's end. `act-helpers.ts` and `act-runner-helpers.ts` have the same for
 * tests that run one after another: importing either removes every folder, and ends every process
 * over one, after each test, which would take them from the tests beside it.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { expect } from "vitest";
import { stringify } from "yaml";
import {
  ACT_TOKEN_HEADER,
  Refused,
  RUNNER_PATH,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import {
  type AppServerOptions,
  startAppServer,
} from "../../src/app/server/server.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { RunnerResponse } from "../../src/ui/server/api/runner-types.js";
import { alive, mockAdapterSetting } from "../harness/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  personEnv,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT, type Reply } from "../ui/helpers.js";

const temp = useTemp("file");

/** The person these tests are: a fixture names no user of the machine it runs on. */
export const PERSON = { OFS_ACTOR: "sam" };

/** A home with one queued task, whose `implement` turn is held until `go` is written. */
export interface Held {
  home: string;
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
  return { home, go };
}

/** Resolves once no process has this id. */
export async function exited(pid: number): Promise<void> {
  while (alive(pid)) await new Promise((r) => setTimeout(r, 10));
}

/** Ends a runner the page started, which is no child of the test, before its home is removed. */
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

/** A terminal's runner over a held task of its own. */
export interface HeldRunner {
  held: Held;
  start: Terminal;
}

/** A held task and `ofs start` with `args` over it, after `before` has set up its home. */
export async function heldRunner(
  entry: string,
  args: string[] = [],
  before: (home: string) => void = () => undefined,
): Promise<HeldRunner> {
  const held = await heldTask();
  before(held.home);
  return { held, start: new Terminal(entry, held.home, ["start", ...args]) };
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

/** A request with a body, and with the headers given and no others. */
export function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<Reply> {
  return new Promise((done, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          done({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

export const refusal = (sent: Reply) => Refused.parse(JSON.parse(sent.body));

export interface Room {
  port: number;
  origin: string;
  session(): Promise<Session>;
  /** Any act as the page sends it, to the route at `path`. */
  act(path: string, body: unknown): Promise<Reply>;
}

/** The control room over `home`, started in the environment `started` adds to a person's. */
export async function room(
  home: string,
  started: NodeJS.ProcessEnv = PERSON,
  options: Partial<AppServerOptions> = {},
): Promise<Room> {
  const read = new ReadHome({ env: personEnv({ OFS_HOME: home, ...started }) });
  const server = await startAppServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    ...options,
  });
  // The server holds the stores it read open until it closes: it closes before any home goes.
  closeBeforeRemoval(async () => {
    await server.close();
    read.close();
  });
  const { port } = server;
  const origin = `http://127.0.0.1:${port}`;
  /** No answer of the room, a refusal included, names the home's folder on this machine. */
  const pathless = async (sent: Promise<Reply>) => {
    const answer = await sent;
    expect(answer.body).not.toContain(home);
    return answer;
  };
  const session = async () =>
    Session.parse(
      JSON.parse((await pathless(send(port, "GET", SESSION_PATH, {}))).body),
    );
  return {
    port,
    origin,
    session,
    act: async (path, body) =>
      pathless(
        send(
          port,
          "POST",
          path,
          {
            Origin: origin,
            "Content-Type": "application/json",
            [ACT_TOKEN_HEADER]: (await session()).token ?? "",
          },
          JSON.stringify(body),
        ),
      ),
  };
}
