/**
 * `ofs start --serve`: one process that runs the tasks and serves the control room. Both end on
 * one signal and on `ofs stop`, neither is left behind when the other cannot start, and a server
 * that other machines could reach is refused before anything is opened unless access control is
 * configured. The agent is the fake one; the access token is made here at run time.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { CliOptions } from "../../src/cli/context.js";
import { runCli } from "../../src/cli/program.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { SECURITY_HEADERS } from "../../src/ui/server/http.js";
import { http } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const ACCESS_DIGEST = "OFS_ACCESS_TOKEN_SHA256";
const token = randomBytes(32).toString("hex");
const digest = createHash("sha256").update(token).digest("hex");

const SECOND_LOOPBACK = "127.0.0.2";
const hasSecondLoopback = await new Promise<boolean>((done) => {
  const probe = createServer();
  probe.once("error", () => done(false));
  probe.listen(0, SECOND_LOOPBACK, () => probe.close(() => done(true)));
});

/** A promise and the function that settles it. */
function latch() {
  const settle: Array<() => void> = [];
  const promise = new Promise<void>((done) => {
    settle.push(done);
  });
  return { promise, resolve: () => settle.forEach((done) => done()) };
}

/** A turn of `implement` that waits until the test lets it go. */
function heldAgent() {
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
  return { factory, release: go.resolve, asked: asked.promise };
}

/** `ofs start` in this process: what it printed so far, and its end. */
class Started {
  out = "";
  err = "";
  readonly done: Promise<number>;

  constructor(
    args: string[],
    home: string,
    options: {
      env?: NodeJS.ProcessEnv;
      driverFactory?: NonNullable<CliOptions["runtime"]>["driverFactory"];
    } = {},
  ) {
    this.done = runCli(
      ["start", ...args],
      {
        stdout: (t) => void (this.out += t),
        stderr: (t) => void (this.err += t),
      },
      {
        env: personEnv({ ...options.env, OFS_HOME: home }),
        interactive: true,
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
  for (const started of running.splice(0)) {
    process.emit("SIGTERM", "SIGTERM");
    await started.done;
  }
});

function start(
  args: string[],
  home: string,
  options: ConstructorParameters<typeof Started>[2] = {},
): Started {
  const started = new Started(args, home, options);
  running.push(started);
  return started;
}

/** Ends a started command as Ctrl-C does, and returns its exit code. */
async function interrupt(started: Started): Promise<number> {
  running.splice(running.indexOf(started), 1);
  process.emit("SIGTERM", "SIGTERM");
  return started.done;
}

/** Whether anything accepts a connection on the port. */
function listening(port: number): Promise<boolean> {
  return http(port, "/api/overview").then(
    () => true,
    () => false,
  );
}

/** A home with one factory and one queued task. */
async function queued(): Promise<{ home: string; task: string }> {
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

const taskList = z.object({
  tasks: z.array(z.object({ id: z.string(), status: z.string() })),
});

/** The status the task list of the API gives `task`. */
const statusOf = (body: string, task: string): string[] =>
  parseJson(taskList, body)
    .tasks.filter((t) => t.id === task)
    .map((t) => t.status);

describe("ofs start --serve: one process", () => {
  it("runs a task and shows it, and one signal ends both after the running step", async () => {
    const { home, task } = await queued();
    const agent = heldAgent();
    const started = start(["--serve", "--port", "0"], home, {
      driverFactory: agent.factory,
    });
    const port = await started.port();
    await agent.asked;
    const tasks = "/api/tasks";
    // The runner's own task, read while its turn runs, through the server of the same process.
    expect(statusOf((await http(port, tasks)).body, task)).toEqual(["running"]);

    const ended = interrupt(started);
    await started.said(/stopping: waiting for running steps to finish/);
    // The page is served until the last running step has ended.
    expect((await http(port, "/api/overview")).status).toBe(200);
    expect(started.out).not.toContain("control room stopped");
    agent.release();
    expect(await ended, started.err).toBe(0);
    expect(started.out).toMatch(
      /^control room: http:\/\/127\.0\.0\.1:\d+\/\nrunner started: 1 factory, up to \d+ tasks at a time\n/,
    );
    expect(started.out).toMatch(
      /runner stopped: 1 run, 0 with errors\ncontrol room stopped\n$/,
    );
    expect(await listening(port)).toBe(false);

    // The lock was given up and the task goes on where it was: its turn is not run again.
    const next = await cli(["start", "--serve", "--port", "0", "--drain"], {
      home,
      driverFactory: heldAgent().factory,
    });
    expect(next.code, next.err).toBe(0);
    expect(next.out).toContain(`serve-factory ${task} waiting_gate`);
    expect(next.out).toContain("control room stopped");
  });

  it("keeps every rule of the server while the runner runs beside it", async () => {
    const { home, task } = await queued();
    const agent = heldAgent();
    const started = start(["--serve", "--port", "0"], home, {
      driverFactory: agent.factory,
    });
    const port = await started.port();
    await agent.asked;
    const own = { host: `127.0.0.1:${port}` };
    const replies = {
      data: await http(port, "/api/overview", own),
      task: await http(port, `/api/task/${task}`, own),
      missing: await http(port, "/api/nothing", own),
      file: await http(port, "/state.db", own),
      foreign: await http(port, "/api/overview", { host: "evil.example" }),
      rebound: await http(port, "/api/overview", {
        host: `evil.example:${port}`,
      }),
      write: await http(port, `/api/task/${task}`, { method: "POST" }),
      preflight: await http(port, "/api/overview", {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example" },
      }),
    };
    expect(
      Object.fromEntries(
        Object.entries(replies).map(([name, r]) => [name, r.status]),
      ),
    ).toEqual({
      data: 200,
      task: 200,
      missing: 404,
      file: 404,
      foreign: 403,
      rebound: 403,
      write: 405,
      preflight: 405,
    });
    expect(replies.write.headers["allow"]).toBe("GET");
    for (const [name, reply] of Object.entries(replies)) {
      for (const [header, value] of Object.entries(SECURITY_HEADERS))
        expect(reply.headers[header.toLowerCase()], `${name}: ${header}`).toBe(
          value,
        );
      expect(
        Object.keys(reply.headers).filter((h) =>
          h.startsWith("access-control-"),
        ),
        name,
      ).toEqual([]);
      expect(reply.headers["set-cookie"], name).toBeUndefined();
    }
    // The task the runner holds was not changed by any of it.
    expect(statusOf((await http(port, "/api/tasks")).body, task)).toEqual([
      "running",
    ]);
    agent.release();
    await started.said(new RegExp(`${task} waiting_gate`));
  });

  it("ends on a signal while a page follows the event stream", async () => {
    const started = start(["--serve", "--port", "0"], temp("home"));
    const port = await started.port();
    const closed = new Promise<void>((streamClosed, reject) => {
      get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
        res.resume();
        res.once("data", () => void interrupt(started));
        res.once("close", () => streamClosed());
      }).on("error", reject);
    });
    await closed;
    await started.done;
    expect(started.out).toContain("control room stopped");
    expect(await listening(port)).toBe(false);
  });

  it("ends both on ofs stop", async () => {
    const home = temp("home");
    const started = start(["--serve", "--port", "0"], home);
    const port = await started.port();
    await started.said(/runner started/);
    const stop = await cli(["stop"], { home });
    expect(stop.code, stop.err).toBe(0);
    running.splice(0);
    expect(await started.done).toBe(0);
    expect(started.out).toMatch(
      /runner stopped: 0 runs.*\ncontrol room stopped\n$/,
    );
    expect(await listening(port)).toBe(false);
  });
});

describe("ofs start --serve: when one of the two cannot start", () => {
  it("starts no runner when the port is taken", async () => {
    const home = temp("home");
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", r));
    const address = blocker.address();
    if (!(address instanceof Object)) throw new Error("not listening");
    try {
      const busy = await cli(
        ["start", "--serve", "--port", `${address.port}`],
        {
          home,
        },
      );
      expect(busy.code).toBe(2);
      expect(busy.err).toContain(`port ${address.port} on 127.0.0.1 is in use`);
      expect(busy.out).toBe("");
      expect(existsSync(join(home, "runtime.db"))).toBe(false);
    } finally {
      blocker.close();
    }
  });

  it("leaves no server behind when another runner holds the home", async () => {
    const home = temp("home");
    const other = openRuntime({ env: personEnv({ OFS_HOME: home }) });
    const lock = other.machine.acquireRuntimeLock();
    try {
      const second = await cli(["start", "--serve", "--port", "0"], { home });
      expect(second.code).toBe(2);
      expect(second.err).toContain("another runner");
      const port = Number(/127\.0\.0\.1:(\d+)/.exec(second.out)?.[1]);
      expect(second.out).toContain("control room stopped");
      expect(await listening(port)).toBe(false);
    } finally {
      lock.held?.release();
      await other.close();
    }
  });

  it("refuses its options without --serve, and a port that is none", async () => {
    const home = temp("home");
    for (const args of [
      ["--port", "0"],
      ["--host", "127.0.0.1"],
    ]) {
      const refused = await cli(["start", "--drain", ...args], { home });
      expect(refused.code).toBe(2);
      expect(refused.err).toBe(
        "error: --port and --host are options of ofs start --serve\n",
      );
    }
    const bad = await cli(["start", "--serve", "--port", "70000"], { home });
    expect([bad.code, bad.err]).toEqual([
      2,
      'error: --port must be a port number from 0 to 65535, not "70000"\n',
    ]);
    expect(existsSync(join(home, "runtime.db"))).toBe(false);
  });
});

/** Every file under `dir`, as text. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? filesUnder(path)
      : [readFileSync(path, "latin1")];
  });
}

describe("ofs start --serve --host: a server other machines reach", () => {
  it("refuses to start open, before anything is opened", async () => {
    for (const host of ["192.0.2.10", "10.1.2.3", "ofs.example", "fd00::5"]) {
      for (const value of [undefined, "", "  "]) {
        const home = temp("home");
        const refused = await cli(
          ["start", "--serve", "--port", "0", "--host", host],
          { home, env: { [ACCESS_DIGEST]: value } },
        );
        expect(refused.code, host).toBe(2);
        expect(refused.err).toBe(
          `error: --host ${host}: a control room that other machines can reach does not start without access control; set ${ACCESS_DIGEST} to the SHA-256 of an access token (docs/ui.md, "One process, and a hosted one")\n`,
        );
        expect(refused.out).toBe("");
        expect(readdirSync(home)).toEqual([]);
      }
    }
  });

  it("refuses every address at once, and a digest that is none, the same way", async () => {
    const home = temp("home");
    for (const host of ["0.0.0.0", "::"]) {
      const refused = await cli(["start", "--serve", "--host", host], {
        home,
        env: { [ACCESS_DIGEST]: digest },
      });
      expect(refused.code, host).toBe(2);
      expect(refused.err).toContain(
        `--host ${host}: name the one address or host name`,
      );
    }
    // The token itself where its digest belongs: refused, and not repeated.
    const mistaken = await cli(["start", "--serve", "--host", "192.0.2.10"], {
      home,
      env: { [ACCESS_DIGEST]: token.slice(0, 50) },
    });
    expect(mistaken.code).toBe(2);
    expect(mistaken.err).toContain(`${ACCESS_DIGEST} must be the SHA-256`);
    expect(mistaken.err + mistaken.out).not.toContain(token.slice(0, 50));
    expect(readdirSync(home)).toEqual([]);
  });

  it("ofs restart refuses the same while the old runner still runs", async () => {
    const home = temp("home");
    const old = start([], home);
    await old.said(/runner started/);
    const refused = await cli(["restart", "--serve", "--host", "192.0.2.10"], {
      home,
    });
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("does not start without access control");
    expect(old.out).not.toContain("runner stopped");
  });

  it("stays on loopback for this machine's own names, with no token asked", async () => {
    const home = temp("home");
    const started = start(
      ["--serve", "--port", "0", "--host", "localhost"],
      home,
    );
    const port = await started.port();
    expect((await http(port, "/api/overview")).status).toBe(200);
    expect(started.out).not.toContain("access token");
  });

  it("with the digest set, answers only with the token, and keeps the token nowhere", async () => {
    const { home, task } = await queued();
    const started = start(["--serve", "--port", "0"], home, {
      env: { [ACCESS_DIGEST]: digest },
      driverFactory: fakeDrivers().factory,
    });
    const port = await started.port();
    expect(started.out).toContain("(answers only with the access token)");
    expect((await http(port, "/api/overview")).status).toBe(401);
    const known = await http(port, "/api/overview", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(known.status).toBe(200);
    // The runner has worked with the variable set: a task ran to its gate.
    await started.said(new RegExp(`${task} waiting_gate`));
    expect(await interrupt(started)).toBe(0);
    expect(started.out + started.err).not.toContain(token);
    expect(filesUnder(home).some((text) => text.includes(token))).toBe(false);
  });

  // An address that is not one of this machine's own names and still needs no network: Linux and
  // Windows have the whole of 127.0.0.0/8, macOS has 127.0.0.1 alone and skips this.
  it.skipIf(!hasSecondLoopback)(
    "starts on another address with the digest set, and answers only there, to the token",
    async () => {
      const host = SECOND_LOOPBACK;
      const home = temp("home");
      const started = start(["--serve", "--port", "0", "--host", host], home, {
        env: { [ACCESS_DIGEST]: digest },
      });
      const port = await started.port();
      expect(started.out).toContain(
        `control room: http://${host}:${port}/ (answers only with the access token)`,
      );
      const at = { address: host, host: `${host}:${port}` };
      expect((await http(port, "/api/overview", at)).status).toBe(401);
      expect(
        (
          await http(port, "/api/overview", {
            ...at,
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status,
      ).toBe(200);
      // Not on loopback as well.
      expect(await listening(port)).toBe(false);
    },
  );
});
