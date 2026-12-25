/**
 * `ofs start --serve`: one process that runs the tasks and serves the control room. Both end on
 * one signal and on `ofs stop`, and neither is left behind when the other cannot start. The agent
 * is the fake one. `serve-host.test.ts` has the server that other machines reach.
 */
import { existsSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openRuntime } from "../../src/runtime/runtime.js";
import { SECURITY_HEADERS } from "../../src/ui/server/http.js";
import { BESIDE } from "../helpers/beside.js";
import { http } from "../ui/helpers.js";
import { cli, parseJson, personEnv } from "./helpers.js";
import {
  finished,
  forget,
  interrupt,
  listening,
  runners,
  queued,
  temp,
} from "./serve-helpers.js";

const taskList = z.object({
  tasks: z.array(z.object({ id: z.string(), status: z.string() })),
});

/** The status the task list of the API gives `task`. */
const statusOf = (body: string, task: string): string[] =>
  parseJson(taskList, body)
    .tasks.filter((t) => t.id === task)
    .map((t) => t.status);

describe("ofs start --serve: one process", BESIDE, () => {
  it("runs a task and shows it, and one signal ends both after the running step", async ({
    onTestFinished,
  }) => {
    const { heldAgent, start } = runners(onTestFinished);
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
    const next = await finished(["--serve", "--port", "0", "--drain"], home, {
      driverFactory: heldAgent().factory,
    });
    expect(next.code, next.err).toBe(0);
    expect(next.out).toContain(`serve-factory ${task} waiting_gate`);
    expect(next.out).toContain("control room stopped");
  });

  it("keeps every rule of the server while the runner runs beside it", async ({
    onTestFinished,
  }) => {
    const { heldAgent, start } = runners(onTestFinished);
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

  it("ends on a signal while a page follows the event stream", async ({
    onTestFinished,
  }) => {
    const { start } = runners(onTestFinished);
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

  it("ends both on ofs stop", async ({ onTestFinished }) => {
    const { start } = runners(onTestFinished);
    const home = temp("home");
    const started = start(["--serve", "--port", "0"], home);
    const port = await started.port();
    await started.said(/runner started/);
    const stop = await cli(["stop"], { home });
    expect(stop.code, stop.err).toBe(0);
    forget(started);
    expect(await started.done).toBe(0);
    expect(started.out).toMatch(
      /runner stopped: 0 runs.*\ncontrol room stopped\n$/,
    );
    expect(await listening(port)).toBe(false);
  });
});

describe("ofs start --serve: when one of the two cannot start", BESIDE, () => {
  it("starts no runner when the port is taken", async () => {
    const home = temp("home");
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", r));
    const address = blocker.address();
    if (!(address instanceof Object)) throw new Error("not listening");
    try {
      const busy = await finished(
        ["--serve", "--port", `${address.port}`],
        home,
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
      const second = await finished(["--serve", "--port", "0"], home);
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
      ["--read-only"],
    ]) {
      const refused = await cli(["start", "--drain", ...args], { home });
      expect(refused.code).toBe(2);
      expect(refused.err).toBe(
        "error: --port, --host and --read-only are options of ofs start --serve\n",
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
