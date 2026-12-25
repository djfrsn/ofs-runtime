/**
 * `ofs start --serve` supervises the control room's server as a process of its own: the server
 * ending, however it ends, does not reach the runner or a running task; the runner starts it
 * again, waiting longer each time it fails and never giving up; `ofs doctor` says so; and the
 * server's process ends with the runner. The server is a real process of the built CLI.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readControlRoomState } from "../../src/runtime/control-room-state.js";
import { alive } from "../harness/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { http } from "../ui/helpers.js";
import { cli, parseJson, personEnv, present } from "./helpers.js";
import {
  builtEntry,
  forget,
  interrupt,
  listening,
  runners,
  queued,
  type Started,
  temp,
} from "./serve-helpers.js";

/** How a killed process is seen to have ended: by its signal, and on Windows by an exit code. */
const KILLED = "(?:ended by SIGKILL|exit code 1)";

const stateOf = (home: string) =>
  readControlRoomState(personEnv({ OFS_HOME: home }));

/** Waits until `look` gives something. */
async function until<T>(look: () => T | undefined | Promise<T | undefined>) {
  for (;;) {
    const found = await look();
    if (found !== undefined) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** The server's process, once it serves. */
const serverPid = (home: string): Promise<number> =>
  until(() => {
    const state = stateOf(home);
    return state?.state === "serving" ? state.pid : undefined;
  });

const doctorChecks = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

/** What `ofs doctor` says about the control room. */
async function doctor(home: string) {
  const ran = await cli(["doctor", "--no-sessions", "--offline", "--json"], {
    home,
  });
  return parseJson(doctorChecks, ran.out).checks.find(
    (c) => c.check === "control room",
  );
}

/** The waits the runner announced before each restart, in order. */
const waits = (started: Started): number[] =>
  [...started.out.matchAll(/starts it again in (\d+) ms \(restart \d+\)/g)].map(
    (m) => Number(m[1]),
  );

describe(
  "ofs start --serve: the server is a process the runner supervises",
  BESIDE,
  () => {
    it("a server killed in the middle of a request leaves the runner and its task alone, and is back", async ({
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
      const pid = await serverPid(home);
      expect(pid).not.toBe(process.pid);

      // A request that is being answered: the event stream, open.
      // The cut shows as the answer's end or as an error of either side (Windows: a reset on the
      // request); before any answer, an error is the test's failure.
      const cut = new Promise<void>((streamCut, reject) => {
        let answering = false;
        get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
          answering = true;
          res.resume();
          res.once("data", () => process.kill(pid, "SIGKILL"));
          res.once("close", () => streamCut());
          res.once("error", () => streamCut());
        }).on("error", (error) => (answering ? streamCut() : reject(error)));
      });
      await cut;
      await started.said(
        new RegExp(
          `control room stopped \\(${KILLED}\\); the runner goes on, and starts it again in 20 ms \\(restart 1\\)`,
        ),
      );
      await started.said(/control room: \S+ \(back after restart 1\)/);
      const again = await serverPid(home);
      expect(again).not.toBe(pid);
      // On the same port, and it shows the task the runner still holds in its turn.
      const tasks = await http(port, "/api/tasks");
      expect(tasks.status).toBe(200);
      expect(tasks.body).toContain(task);
      expect(started.out).not.toContain("stopped with an error");
      expect(await doctor(home)).toMatchObject({
        status: "ok",
        detail: expect.stringMatching(
          new RegExp(`started again 1 time; last stopped \\S+: ${KILLED}$`),
        ),
      });

      agent.release();
      await started.said(new RegExp(`${task} waiting_gate`));
      expect(await interrupt(started)).toBe(0);
      expect(started.out).toMatch(
        /runner stopped: 1 run, 0 with errors\ncontrol room stopped \(the runner started it again 1 time\)\n$/,
      );
    });

    it("a server that fails every time it starts is tried again with longer waits, while the runner works", async ({
      onTestFinished,
    }) => {
      const { heldAgent, start } = runners(onTestFinished);
      const { home, task } = await queued();
      // The built CLI, behind a switch the test holds: while `broken` exists, it fails at once.
      const broken = join(temp("switch"), "broken");
      const entry = join(temp("entry"), "main.mjs");
      writeFileSync(
        entry,
        `import { existsSync } from "node:fs";
if (existsSync(${JSON.stringify(broken)})) {
  console.error("error: the test broke the server");
  process.exit(1);
}
await import(${JSON.stringify(pathToFileURL(builtEntry()).href)});
`,
      );
      const agent = heldAgent();
      const started = start(["--serve", "--port", "0"], home, {
        driverFactory: agent.factory,
        entry,
      });
      const port = await started.port();
      await agent.asked;

      writeFileSync(broken, "");
      process.kill(await serverPid(home), "SIGKILL");
      await started.said(/\(restart 4\)/);
      // 20 ms, doubled after every failure, and never more than the longest wait.
      expect(waits(started).slice(0, 4)).toEqual([20, 40, 80, 80]);
      expect(started.out).toContain(
        "control room stopped (the test broke the server); the runner goes on",
      );
      expect(await listening(port)).toBe(false);
      const down = present(await doctor(home), "the doctor's line");
      expect(down.status).toBe("warn");
      expect(down.detail).toMatch(
        /^not serving at \S+: the runner \(pid \d+\) is starting it again and its tasks go on; started again \d+ times; last stopped \S+: the test broke the server$/,
      );

      // The runner has not noticed: its task runs to its gate with the server down.
      agent.release();
      await started.said(new RegExp(`${task} waiting_gate`));
      expect(await listening(port)).toBe(false);

      // It never gave up: once the server can start, it is back on its port.
      rmSync(broken);
      await serverPid(home);
      expect((await http(port, "/api/tasks")).body).toContain(task);
      expect((await doctor(home))?.status).toBe("ok");
      expect(await interrupt(started)).toBe(0);
      expect(started.out).toContain("runner stopped: 1 run, 0 with errors");
    });
  },
);

describe("ofs start --serve: the server's process at the edges", BESIDE, () => {
  it("a home where the server's state cannot be written costs the doctor its line, not the runner its server", async ({
    onTestFinished,
  }) => {
    const { start } = runners(onTestFinished);
    const home = temp("home");
    const started = start(["--serve", "--port", "0"], home);
    const port = await started.port();
    const pid = await serverPid(home);
    // The state's file is now a folder: every write of it fails.
    rmSync(join(home, "control-room.json"));
    mkdirSync(join(home, "control-room.json"));
    process.kill(pid, "SIGKILL");
    await started.said(/control room: \S+ \(back after restart 1\)/);
    expect(started.out).toContain(
      "control room: its state for ofs doctor could not be written (",
    );
    expect((await http(port, "/api/overview")).status).toBe(200);
    expect(await doctor(home)).toBeUndefined();
    expect(await interrupt(started)).toBe(0);
    expect(started.out).toContain("runner stopped: 0 runs, 0 with errors");
    expect(await listening(port)).toBe(false);
  });

  it("the server's process, started by hand, refuses a network without access control as the runner does", async () => {
    const refused = await cli(["control-room", "--host", "192.0.2.10"], {
      home: temp("home"),
    });
    expect(refused.code).toBe(2);
    expect(refused.out).toBe("");
    expect(refused.err).toContain(
      "error: --host 192.0.2.10: a control room that other machines can reach does not start without access control",
    );
  });

  it("ofs restart --serve serves again on the same port: it waits for the old server's process to be gone", async ({
    onTestFinished,
  }) => {
    const { start } = runners(onTestFinished);
    const home = temp("home");
    const old = start(["--serve", "--port", "0"], home);
    const port = await old.port();
    const before = await serverPid(home);
    await old.said(/runner started/);
    const next = start(["--serve", "--port", `${port}`], home, {
      command: "restart",
    });
    forget(old);
    expect(await old.done).toBe(0);
    expect(await next.port()).toBe(port);
    await next.said(/runner started/);
    expect(await serverPid(home)).not.toBe(before);
    expect((await http(port, "/api/overview")).status).toBe(200);
    expect(await interrupt(next)).toBe(0);
  });

  it("the server's process ends when the runner stops, and nothing is left of it", async ({
    onTestFinished,
  }) => {
    const { start } = runners(onTestFinished);
    const home = temp("home");
    const started = start(["--serve", "--port", "0"], home);
    const port = await started.port();
    const pid = await serverPid(home);
    expect(alive(pid)).toBe(true);
    expect(await interrupt(started)).toBe(0);
    expect(alive(pid)).toBe(false);
    expect(await listening(port)).toBe(false);
    expect(existsSync(join(home, "control-room.json"))).toBe(false);
    expect(stateOf(home)).toBeUndefined();
    expect(await doctor(home)).toBeUndefined();
  });
});
