/**
 * Starting, draining and stopping the runner from the control room, on real processes of the built
 * CLI whose agent is the mock ACP agent held in its turn by a file. What is tested is which process
 * holds the home, that it outlives the server that started it, that there is never a second one,
 * and that a terminal and the page stop each other's runner: so the processes are real. The first
 * test runs them from the build as it ships, the others from its quick form (`built-cli.ts`). Nothing
 * waits for a time: each test waits for a file the agent writes, a line a process prints, a process
 * to exit, or what the read says.
 *
 * Most of a test is waiting for a process to come up. So on the forge the tests run beside each
 * other, and everywhere the runners that a terminal started come up ahead, during the first test:
 * each has a home, a task and an agent of its own, and only one test ever uses it.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RUNNER_ACT_PATH,
  RunnerActed,
  type RunnerAct,
} from "../../src/app/act.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { alive } from "../harness/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  endBeforeRemoval,
  exited,
  heldRunner,
  heldTask,
  PERSON,
  refusal,
  room,
  runnerOn,
  runnerSays,
  send,
  Terminal,
} from "./act-runner-beside.js";
import { ACT_TOKEN_HEADER, Session, SESSION_PATH } from "../../src/app/act.js";
import { startAppServer } from "../../src/app/server/server.js";
import { updateConfig } from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import { closeBeforeRemoval, personEnv } from "../runtime/helpers.js";
import { http, PAGE_ROOT } from "../ui/helpers.js";

const { entry: main, modules: shipped } = useBuiltCli("quick");

/** A coding agent's shell that names the delegate it acts as. */
const AGENT = { CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" };

const pathOf = (act: RunnerAct) => `${RUNNER_ACT_PATH}/${act}`;
const acted = (body: string) => RunnerActed.parse(JSON.parse(body));
/** The control room of a person over `home`, whose "start" runs the CLI built for this suite. */
const personRoom = (home: string, entry = main()) =>
  room(home, PERSON, { runner: { entry } });

/** The runners a terminal started, one for each test that needs one. */
const comeUp = () => ({
  drained: heldRunner(main()),
  stopped: heldRunner(main()),
  serving: heldRunner(main(), ["--serve", "--port", "0"]),
  commanded: heldRunner(main(), [], (home) =>
    updateConfig(personEnv({ OFS_HOME: home }), (config) => {
      config.delegates = {
        "foreman-bot": {
          gates: [
            { factory: "page-factory", gate: "ship", answers: ["approve"] },
          ],
        },
      };
    }),
  ),
});
let ahead: ReturnType<typeof comeUp>;
beforeAll(() => {
  ahead = comeUp();
  // One that does not come up fails the test that awaits it, and no other.
  for (const runner of Object.values(ahead)) runner.catch(() => undefined);
});
// Hooks after a file run last registered first, so this is before the homes and the build go: a runner
// still on its way up in a run of one short test is then a process the cleanup knows and ends.
afterAll(() => Promise.allSettled(Object.values(ahead)));

describe("the runner, started from the page", BESIDE, () => {
  it("is a process of its own that takes up the queued task, outlives the page's request, and is stopped from a terminal", async () => {
    const held = await heldTask();
    const r = await personRoom(held.home, shipped());
    expect(await runnerOn(r.port)).toMatchObject({ alive: false, running: 0 });

    const sent = await r.act(pathOf("start"), {});
    expect(sent.status, sent.body).toBe(200);
    const started = acted(sent.body);
    expect(started).toMatchObject({ act: "start", outcome: "started" });
    const pid = started.pid ?? 0;
    endBeforeRemoval(pid);
    expect(pid).not.toBe(process.pid);
    expect(alive(pid)).toBe(true);
    // The answer came only once that process held the home.
    expect(await runnerOn(r.port)).toMatchObject({
      alive: true,
      pid,
      serves: false,
    });
    // It runs the task that waited: the agent's turn has begun.
    await fileWritten(`${held.go}.asked`);
    expect(await runnerSays(r.port, (s) => s.running === 1)).toMatchObject({
      pid,
    });
    // What it prints is kept in the home, as a terminal would have shown it.
    expect(readFileSync(join(held.home, "runner.log"), "utf8")).toContain(
      "runner started",
    );

    // A terminal stops the runner the page started, after its step.
    const stop = new Terminal(shipped(), held.home, ["stop"]);
    await stop.said(/waiting for 1 running step to end/);
    expect(await runnerOn(r.port)).toMatchObject({
      alive: true,
      stopping: "after-steps",
    });
    writeFileSync(held.go, "");
    expect(await stop.exited, stop.out).toBe(0);
    expect(stop.out).toContain(`(pid ${pid})`);
    await exited(pid);
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
  });

  it("is one: a second click, two clicks at once and a click beside a terminal's runner all answer with the runner there is", async () => {
    const held = await heldTask();
    const r = await personRoom(held.home);
    const [one, two] = await Promise.all([
      r.act(pathOf("start"), {}),
      r.act(pathOf("start"), {}),
    ]);
    const [first, second] = [acted(one.body), acted(two.body)];
    const pid = first.pid ?? 0;
    endBeforeRemoval(pid);
    expect(second.pid).toBe(pid);
    expect(await runnerOn(r.port)).toMatchObject({ alive: true, pid });
    const again = acted((await r.act(pathOf("start"), {})).body);
    expect(again).toEqual({ act: "start", outcome: "running", pid });
    // A terminal's `ofs start` beside it is refused by the home's lock, as beside any runner.
    const other = new Terminal(main(), held.home, ["start"]);
    expect(await other.exited, other.out).toBe(2);
    expect(other.out).toContain(`pid ${pid}`);
    expect(await runnerOn(r.port)).toMatchObject({ alive: true, pid });

    // Quit at once, from the page: the turn is not waited for.
    await fileWritten(`${held.go}.asked`);
    const stopped = acted((await r.act(pathOf("stop"), {})).body);
    expect(stopped).toEqual({ act: "stop", outcome: "asked", pid, steps: 1 });
    await exited(pid);
    expect(readFileSync(join(held.home, "runner.log"), "utf8")).toContain(
      "runner stopped",
    );
  });

  it("goes on when the server that started it is closed", async () => {
    const held = await heldTask();
    const read = new ReadHome({
      env: personEnv({ OFS_HOME: held.home, ...PERSON }),
    });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
      runner: { entry: main() },
    });
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await server.close();
      read.close();
    };
    closeBeforeRemoval(close);
    const origin = `http://127.0.0.1:${server.port}`;
    const session = Session.parse(
      JSON.parse((await http(server.port, SESSION_PATH)).body),
    );
    const sent = await send(
      server.port,
      "POST",
      pathOf("start"),
      {
        Origin: origin,
        "Content-Type": "application/json",
        [ACT_TOKEN_HEADER]: session.token ?? "",
      },
      "{}",
    );
    const pid = acted(sent.body).pid ?? 0;
    endBeforeRemoval(pid);
    await fileWritten(`${held.go}.asked`);
    await close();
    await expect(http(server.port, "/api/runner")).rejects.toThrow();
    expect(alive(pid)).toBe(true);
    // Another control room over the same home finds that runner, and stops it.
    const later = await personRoom(held.home);
    expect(await runnerOn(later.port)).toMatchObject({
      alive: true,
      pid,
      running: 1,
    });
    writeFileSync(held.go, "");
    const drained = acted((await later.act(pathOf("drain"), {})).body);
    expect(drained).toMatchObject({ act: "drain", outcome: "asked", pid });
    await exited(pid);
  });

  it("is refused in the config's own words where the machine's config is invalid, and nothing is started", async () => {
    const held = await heldTask();
    writeFileSync(
      join(held.home, "config.yaml"),
      "limits:\n  parallelRuns: none\n",
    );
    const r = await personRoom(held.home);
    const sent = await r.act(pathOf("start"), {});
    expect(sent.status, sent.body).toBe(422);
    expect(refusal(sent)).toMatchObject({ command: "ofs start" });
    expect(refusal(sent).error).toContain("parallelRuns");
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
    expect(existsSync(join(held.home, "runner.log"))).toBe(false);
  });
});

describe("a terminal's runner, from the page", BESIDE, () => {
  it("drain: it starts no new step, the page's answer does not wait, the read says it is stopping, and it exits after its step", async () => {
    const { held, start } = await ahead.drained;
    await fileWritten(`${held.go}.asked`);
    const r = await personRoom(held.home);

    const sent = await r.act(pathOf("drain"), {});
    expect(sent.status, sent.body).toBe(200);
    expect(acted(sent.body)).toEqual({
      act: "drain",
      outcome: "asked",
      pid: start.pid,
      steps: 1,
    });
    // The answer is there while the step still runs.
    await start.said(
      /ofs stop: no new step starts; waiting for 1 running step/,
    );
    expect(start.running).toBe(true);
    expect(await runnerOn(r.port)).toMatchObject({
      alive: true,
      pid: start.pid,
      stopping: "after-steps",
      running: 1,
    });
    // No runner is started beside one that is stopping.
    const beside = await r.act(pathOf("start"), {});
    expect(beside.status).toBe(409);
    expect(refusal(beside).error).toContain("is stopping");

    writeFileSync(held.go, "");
    expect(await start.exited, start.out).toBe(0);
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
    // With none left, there is nothing to ask.
    expect(acted((await r.act(pathOf("drain"), {})).body)).toEqual({
      act: "drain",
      outcome: "none",
    });
    expect(acted((await r.act(pathOf("stop"), {})).body)).toEqual({
      act: "stop",
      outcome: "none",
    });
  });

  it("stop: it quits at once, without its turn, and a stop overtakes a drain", async () => {
    const { held, start } = await ahead.stopped;
    await fileWritten(`${held.go}.asked`);
    const r = await personRoom(held.home);
    expect(acted((await r.act(pathOf("drain"), {})).body).outcome).toBe(
      "asked",
    );
    await runnerSays(r.port, (s) => s.stopping === "after-steps");
    expect(acted((await r.act(pathOf("stop"), {})).body)).toMatchObject({
      act: "stop",
      outcome: "asked",
      pid: start.pid,
    });
    // The turn is never let go: the process can only exit without it.
    expect(await start.exited, start.out).toBe(130);
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
  });

  it("that serves the control room says so in the read, and takes the page with it when the page drains it", async () => {
    const { held, start } = await ahead.serving;
    const port = Number(
      (await start.said(/control room: http:\/\/127\.0\.0\.1:(\d+)\//))[1],
    );
    await fileWritten(`${held.go}.asked`);
    expect(await runnerSays(port, (s) => s.serves)).toMatchObject({
      alive: true,
      pid: start.pid,
    });
    // A control room beside it, started by hand, is not the one that runner serves.
    const beside = await personRoom(held.home);
    expect(await runnerOn(beside.port)).toMatchObject({
      alive: true,
      serves: false,
    });

    const origin = `http://127.0.0.1:${port}`;
    const session = Session.parse(
      JSON.parse((await http(port, SESSION_PATH)).body),
    );
    const sent = await send(
      port,
      "POST",
      pathOf("drain"),
      {
        Origin: origin,
        "Content-Type": "application/json",
        [ACT_TOKEN_HEADER]: session.token ?? "",
      },
      "{}",
    );
    expect(sent.status, sent.body).toBe(200);
    expect(acted(sent.body)).toMatchObject({ outcome: "asked", steps: 1 });
    // The page is still served while the step runs.
    expect(
      await runnerSays(port, (s) => s.stopping !== undefined),
    ).toMatchObject({ serves: true, stopping: "after-steps" });
    writeFileSync(held.go, "");
    expect(await start.exited, start.out).toBe(0);
    expect(start.out).toMatch(/control room stopped\n$/);
    await expect(http(port, "/api/runner")).rejects.toThrow();
  });
});

describe("who may command the runner", BESIDE, () => {
  it("a delegate and a session that only reads get the command, and nothing is started or asked", async () => {
    const { held, start } = await ahead.commanded;
    await fileWritten(`${held.go}.asked`);
    const delegate = await room(held.home, AGENT, {
      runner: { entry: main() },
    });
    const commands = {
      start: "ofs start",
      drain: "ofs stop",
      stop: "ofs stop --now",
    } as const;
    for (const act of ["start", "drain", "stop"] as const) {
      const sent = await delegate.act(pathOf(act), {});
      expect([act, sent.status]).toEqual([act, 403]);
      expect(refusal(sent)).toMatchObject({ command: commands[act] });
      expect(refusal(sent).error).toContain("a person's commands");
    }
    const reader = await room(held.home, PERSON, { readOnly: true });
    for (const act of ["start", "drain", "stop"] as const) {
      const sent = await send(reader.port, "POST", pathOf(act), {
        Origin: reader.origin,
        "Content-Type": "application/json",
      });
      expect([act, sent.status]).toEqual([act, 403]);
    }
    // The runner was asked nothing.
    expect(await runnerOn(reader.port)).toMatchObject({
      alive: true,
      pid: start.pid,
    });
    expect((await runnerOn(reader.port)).stopping).toBeUndefined();
    writeFileSync(held.go, "");
    const stop = new Terminal(main(), held.home, ["stop"]);
    expect(await stop.exited, stop.out).toBe(0);
    expect(await start.exited, start.out).toBe(0);
  });

  it("an act is refused without the session's token, from another origin, with a body, and by another method", async () => {
    const held = await heldTask();
    const r = await personRoom(held.home);
    const headers = {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: (await r.session()).token ?? "",
    };
    const post = (over: Record<string, string>, body = "{}") =>
      send(r.port, "POST", pathOf("start"), { ...headers, ...over }, body);
    expect((await post({ [ACT_TOKEN_HEADER]: "no" })).status).toBe(403);
    expect((await post({ Origin: "http://elsewhere.example" })).status).toBe(
      403,
    );
    expect((await post({}, '{"entry":"x"}')).status).toBe(400);
    expect((await send(r.port, "GET", pathOf("start"), headers)).status).toBe(
      405,
    );
    expect(
      (await send(r.port, "POST", `${RUNNER_ACT_PATH}/restart`, headers, "{}"))
        .status,
    ).toBe(404);
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
    expect(existsSync(join(held.home, "runner.log"))).toBe(false);
  });
});
