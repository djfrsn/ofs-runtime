/**
 * `ofs stop`, `ofs stop --now` and `ofs restart` on a real `ofs start` process of the built CLI,
 * whose agent is the mock ACP agent held in its turn by a file (`@until`). That a process exits,
 * and that one command returns after another process is gone, is what is tested, so the processes
 * are real. No signal is sent, and nothing waits for a time: each test waits for a line one of the
 * processes prints, for a file the agent writes, or for a process to exit; so the tests run beside
 * each other, each in a home of its own. The first test runs the entry a person runs; the others
 * run it with a shorter pause between two looks (`quick`).
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import type { OfsEvent } from "../../src/exec/events.js";
import { registerFactory } from "../../src/registry/registry.js";
import { readControlRoomState } from "../../src/runtime/control-room-state.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { alive, mockAdapter } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { http } from "../ui/helpers.js";
import {
  cli,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const built = useBuiltCli("quick");
const temp = useTemp("file");

/** A running `ofs` process: what it printed, and its exit. */
class Ofs {
  out = "";
  code: number | null = null;
  readonly pid: number;
  readonly exited: Promise<number | null>;
  private readonly child;
  private readonly waiting = new Set<() => void>();

  constructor(entry: string, args: string[], home: string) {
    this.child = spawn(process.execPath, [entry, ...args], {
      env: personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.pid = present(this.child.pid, "the pid");
    const heard = (text: Buffer) => {
      this.out += text.toString();
      for (const look of this.waiting) look();
    };
    this.child.stdout.on("data", heard);
    this.child.stderr.on("data", heard);
    this.exited = new Promise((resolve) => {
      this.child.on("close", (code) => {
        this.code = code;
        for (const look of this.waiting) look();
        resolve(code);
      });
    });
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null;
  }

  /** Resolves once the process printed `text`; rejects when it exits without having done so. */
  said(text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const look = () => {
        if (this.out.includes(text)) resolve();
        else if (this.running) return;
        else reject(new Error(`exited without saying "${text}":\n${this.out}`));
        this.waiting.delete(look);
      };
      this.waiting.add(look);
      look();
    });
  }

  kill(): void {
    this.child.kill("SIGKILL");
  }
}

/** Waits until nothing answers on the port. */
async function gone(port: number): Promise<void> {
  for (;;) {
    const answered = await http(port, "/api/tasks").then(
      () => true,
      () => false,
    );
    if (!answered) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

const processes: Ofs[] = [];
// The tests run beside each other, so what one left running is ended when all have ended.
afterAll(async () => {
  for (const p of processes.splice(0)) {
    if (p.running) p.kill();
    await p.exited;
  }
});

const startOf =
  (entry: () => string) =>
  (home: string, ...args: string[]): Ofs => {
    const p = new Ofs(entry(), args, home);
    processes.push(p);
    return p;
  };
const ofs = startOf(built.entry);
/** The entry a person runs. */
const shipped = startOf(built.modules);

/** A home with one queued task, whose `implement` turn is held until `go` is written. */
interface Held {
  home: string;
  task: string;
  go: string;
}

async function heldTask(): Promise<Held> {
  const home = temp("home");
  const go = join(temp("hold"), "go");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapter(temp("mock-state")) },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
    }),
  );
  const dir = writeFactory(temp("factory"), {
    name: "stop-factory",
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
    ["run", "held work", "--detach", "--factory", "stop-factory"],
    { home },
  );
  expect(queued.code, queued.err).toBe(0);
  return { home, task: taskIdFrom(queued.out), go };
}

/** The task's events, read by a process that runs nothing. */
async function eventsOf({ home, task }: Held): Promise<OfsEvent[]> {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: home }) });
  try {
    const entry = present(runtime.factories()[0], "the factory");
    return runtime.store(entry).events(task);
  } finally {
    await runtime.close();
  }
}

/** The steps the task committed, in order. */
const steps = (events: readonly OfsEvent[]) =>
  events.flatMap((e) => (e.type === "step.committed" ? [e.payload.step] : []));

const count = (events: readonly OfsEvent[], type: OfsEvent["type"]) =>
  events.filter((e) => e.type === type).length;

describe.concurrent("stopping a real runtime process", () => {
  it("ofs stop: the turn ends and is committed, no step follows, the process exits, then stop returns", async () => {
    const held = await heldTask();
    const start = shipped(held.home, "start");
    await fileWritten(`${held.go}.asked`);

    const stop = shipped(held.home, "stop");
    await start.said(
      "ofs stop: no new step starts; waiting for 1 running step",
    );
    // The process has seen the request, and still waits for its turn.
    expect(start.running).toBe(true);
    expect(stop.running).toBe(true);
    expect(count(await eventsOf(held), "turn.completed")).toBe(0);

    writeFileSync(held.go, "");
    expect(await stop.exited, stop.out).toBe(0);
    expect(alive(start.pid)).toBe(false);
    expect(await start.exited, start.out).toBe(0);
    expect(stop.out).toContain(
      `stopping the runner (pid ${start.pid}): waiting for 1 running step to end`,
    );
    expect(stop.out).toMatch(/stopped: waited \d+s for 1 running step\n$/);

    const events = await eventsOf(held);
    expect(count(events, "turn.completed")).toBe(1);
    // The turn's own step is the last: its check, the next step, did not run.
    expect(steps(events).at(-1)).toBe("turn");
    expect(count(events, "check.ran")).toBe(0);
    expect(events.at(-1)?.type).toBe("runner.stopped");
  });

  it("ofs stop --now: the process exits without the turn; the next start goes on from the last committed step", async () => {
    const held = await heldTask();
    const start = ofs(held.home, "start");
    await fileWritten(`${held.go}.asked`);
    const before = steps(await eventsOf(held));

    // The turn is never let go: the process can only exit without it.
    const stop = ofs(held.home, "stop", "--now");
    expect(await stop.exited, stop.out).toBe(0);
    expect(alive(start.pid)).toBe(false);
    expect(await start.exited, start.out).toBe(130);
    expect(stop.out).toMatch(/quit in \d+s without waiting for 1 running step/);
    const left = await eventsOf(held);
    expect(steps(left)).toEqual(before);
    expect(count(left, "turn.completed")).toBe(0);
    // The quit was asked for: the log says so, and nothing counts as an error.
    expect(count(left, "error")).toBe(0);
    expect(left.find((e) => e.type === "work.stopped")?.payload).toMatchObject({
      during: "turn",
      reason: "quit",
    });
    expect(start.out).toContain(
      `${held.task} stopped during turn; the next start runs that step again`,
    );
    expect(start.out).toContain("runner stopped: 1 run, 0 with errors");

    writeFileSync(held.go, "");
    const next = ofs(held.home, "start", "--drain");
    expect(await next.exited, next.out).toBe(0);
    expect(next.out).toContain(`stop-factory ${held.task} waiting_gate`);
    const events = await eventsOf(held);
    // Only the turn was asked again; the steps before it did not run twice.
    expect(steps(events).slice(0, before.length)).toEqual(before);
    expect(count(events, "stage.started")).toBe(1);
    expect(count(events, "turn.started")).toBe(2);
    expect(count(events, "turn.completed")).toBe(1);
  });

  it("ofs stop that waits says so when an ofs stop --now overtakes it", async () => {
    const held = await heldTask();
    const start = ofs(held.home, "start");
    await fileWritten(`${held.go}.asked`);

    const waiting = ofs(held.home, "stop");
    await waiting.said("waiting for 1 running step to end");
    const now = ofs(held.home, "stop", "--now");
    expect(await now.exited, now.out).toBe(0);
    expect(await waiting.exited, waiting.out).toBe(0);
    expect(await start.exited, start.out).toBe(130);
    expect(waiting.out).toMatch(
      /quit at once: after \d+s an ofs stop --now overtook this wait for 1 running step;/,
    );
    expect(waiting.out).not.toContain("stopped: waited");
  });

  it("ofs restart: the old process exits after its step, the new one holds the home and the task goes on", async () => {
    const held = await heldTask();
    const start = ofs(held.home, "start");
    await fileWritten(`${held.go}.asked`);

    const restart = ofs(held.home, "restart");
    await start.said("ofs stop: no new step starts");
    expect(restart.out).not.toContain("runner started");
    writeFileSync(held.go, "");
    await restart.said("runner started");
    expect(alive(start.pid)).toBe(false);
    expect(await start.exited, start.out).toBe(0);
    await restart.said(`stop-factory ${held.task} waiting_gate`);

    const events = await eventsOf(held);
    // The turn the old process finished was not paid for again.
    expect(count(events, "turn.started")).toBe(1);
    expect(count(events, "check.ran")).toBe(1);
    expect(count(events, "runner.started")).toBe(2);

    const stop = ofs(held.home, "stop");
    expect(await stop.exited, stop.out).toBe(0);
    // The process that held the home was the one `ofs restart` became.
    expect(stop.out).toContain(`(pid ${restart.pid}) stopped`);
    expect(await restart.exited, restart.out).toBe(0);
  });
});

describe.concurrent("stopping a real runtime process that serves the control room", () => {
  it("ofs start --serve: quit at once, the page goes with the runner, and the next one goes on with the task and serves again", async () => {
    const held = await heldTask();
    const start = ofs(held.home, "start", "--serve", "--port", "0");
    await fileWritten(`${held.go}.asked`);
    const port = Number(
      /control room: http:\/\/127\.0\.0\.1:(\d+)\//.exec(start.out)?.[1],
    );
    // One process: the page's server answers from the process that holds the turn.
    const before = await http(port, "/api/tasks");
    expect(before.status).toBe(200);
    expect(before.body).toContain(held.task);

    const stop = ofs(held.home, "stop", "--now");
    expect(await stop.exited, stop.out).toBe(0);
    expect(await start.exited, start.out).toBe(130);
    // The server is a process of its own: it ends when it finds its runner gone.
    await gone(port);

    writeFileSync(held.go, "");
    const next = ofs(held.home, "restart", "--serve", "--port", "0");
    await next.said(`stop-factory ${held.task} waiting_gate`);
    const again = Number(
      /control room: http:\/\/127\.0\.0\.1:(\d+)\//.exec(next.out)?.[1],
    );
    expect((await http(again, "/api/tasks")).body).toContain(held.task);
    const events = await eventsOf(held);
    expect(count(events, "stage.started")).toBe(1);
    expect(count(events, "turn.completed")).toBe(1);

    const last = ofs(held.home, "stop");
    expect(await last.exited, last.out).toBe(0);
    expect(await next.exited, next.out).toBe(0);
    expect(next.out).toMatch(
      /runner stopped: 1 run, 0 with errors\ncontrol room stopped\n$/,
    );
  });

  it("ofs start --serve: a runner that is killed takes its server with it, and the port is free", async () => {
    const held = await heldTask();
    const start = ofs(held.home, "start", "--serve", "--port", "0");
    await fileWritten(`${held.go}.asked`);
    const port = Number(
      /control room: http:\/\/127\.0\.0\.1:(\d+)\//.exec(start.out)?.[1],
    );
    const server = present(
      readControlRoomState(personEnv({ OFS_HOME: held.home }))?.pid,
      "the server's process",
    );
    expect(server).not.toBe(start.pid);
    expect(alive(server)).toBe(true);
    expect((await http(port, "/api/tasks")).status).toBe(200);

    start.kill();
    await start.exited;
    await gone(port);
    while (alive(server)) await new Promise((r) => setTimeout(r, 10));
    // What the dead runner wrote about its server is read as nothing.
    expect(
      readControlRoomState(personEnv({ OFS_HOME: held.home })),
    ).toBeUndefined();
  });
});
