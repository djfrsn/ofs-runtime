// @module-tag data
/**
 * What a runner does beside its tasks while another one takes over from it (docs/execution.md, "A
 * runner that takes over"): a trial and a poll that the old runner still runs are neither lost nor
 * run a second time by the new one. Both runners are in this process, over one scratch home.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime, type Runtime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { thisBuild } from "../../src/runtime/taking-over.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import { benchHome } from "./bench-kit.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp("file");
const soon = (check: () => void) =>
  vi.waitFor(check, { timeout: 20_000, interval: 5 });

it("a benchmark trial that the old runner still runs is not taken for lost: it ends its step there, and only then runs again", async () => {
  const bench = await benchHome(temp, { tasks: 1, places: 2 });
  const runId = await bench.queue("--configuration", "small", "--trials", "1");
  const old = bench.start();
  await soon(() => expect(bench.turns).toHaveLength(1));
  const next = bench.start({ takeOver: true });
  await soon(() =>
    expect(old.lines.join("\n")).toContain("no new step starts here"),
  );
  // The new runner takes a task to its gate: it looked at the benchmark many times by then.
  bench.auto.on = true;
  const queued = await bench.cli(["run", "a real task", "--detach"]);
  const taskId = taskIdFrom(queued.out);
  await soon(() =>
    expect(next.lines.join("\n")).toContain(`${taskId} waiting_gate`),
  );
  expect(bench.state(runId).attempts).toMatchObject([{ index: 1 }]);
  expect(bench.state(runId).attempts[0]?.ended).toBeUndefined();

  bench.endAll();
  await old.ended;
  await soon(() => expect(bench.state(runId).status).toBe("succeeded"));
  // A trial is cut before its next step, as by `ofs stop`, by the runner that ran it.
  expect(old.lines.join("\n")).toMatch(/benchmark trial .* cut/);
  expect(next.lines.join("\n")).not.toContain("the runner stopped while");
  expect(bench.state(runId).attempts).toMatchObject([
    { index: 1, ended: { cut: true } },
    { index: 2 },
  ]);
  await next.stop();
});

/** The poll's command: it notes that it began, and lists one item once `go` is there. */
const LIST = `import { appendFileSync, existsSync } from "node:fs";
const here = (name) => new URL(name, import.meta.url);
appendFileSync(here("began.txt"), "x");
while (!existsSync(here("go"))) await new Promise((r) => setTimeout(r, 5));
console.log(JSON.stringify({ key: "one", request: "the listed item" }));
`;

/** A home whose one automation polls with `LIST`, and runners of this process over it. */
async function pollHome() {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const dir = writeFactory(temp("factory"), {
    name: "poll-factory",
    repositories: [],
  });
  writeFileSync(join(dir, "list.mjs"), LIST);
  mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
  writeFileSync(
    join(dir, "automations", "inbox", "automation.md"),
    `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 0 1 1 *"\nx-ofs:\n  poll:\n    run: node list.mjs\n---\nWork on it.\n`,
  );
  const { factory: entry } = await registerFactory(dir, { env });
  const began = join(dir, "began.txt");
  const polls = () => (existsSync(began) ? readFileSync(began, "utf8") : "");
  const runner = (takeOver: boolean) => {
    const runtime: Runtime = openRuntime({
      env,
      driverFactory: fakeDrivers().factory,
      pollMs: 5,
      onNotice: () => {},
    });
    const lines: string[] = [];
    const stop = new AbortController();
    const ended = runStartLoop(runtime, {
      log: (line) => lines.push(line),
      signal: stop.signal,
      ...(takeOver && { takeOver: { actor: RUNTIME_ACTOR } }),
    });
    closeBeforeRemoval(async () => {
      writeFileSync(join(dir, "go"), "");
      stop.abort();
      await ended.catch(() => undefined);
      await runtime.close();
    });
    return { runtime, lines, ended };
  };
  const old = runner(false);
  const asked = await cli(["triggers", "run", "inbox"], { home, cwd: dir });
  expect(asked.code, asked.err).toBe(0);
  await soon(() => expect(polls()).toBe("x"));
  return { home, env, dir, entry, polls, runner, old };
}

it("a poll that the old runner still runs is not started a second time, and tasks go on meanwhile", async () => {
  const { home, dir, entry, polls, runner, old } = await pollHome();

  const next = runner(true);
  await soon(() =>
    expect(next.runtime.machine.leaving()).toMatchObject([
      { steps: 1, busy: [`poll ${entry.id}/inbox`] },
    ]),
  );
  // The new runner takes a task to its gate: it looked at the request of the poll, which still
  // stands, many times by then.
  const queued = await cli(["run", "a task", "--detach"], { home, cwd: dir });
  const taskId = taskIdFrom(queued.out);
  const store = next.runtime.store(entry);
  await soon(() => expect(store.getTask(taskId)?.status).toBe("waiting_gate"));
  expect(polls()).toBe("x");

  writeFileSync(join(dir, "go"), "");
  await old.ended;
  expect(old.lines.join("\n")).toContain("1 item, 1 new");
  const started = () => store.startedBy("inbox");
  // The new runner runs the task that the old one's poll started.
  await soon(() =>
    expect(started().map(({ id }) => store.getTask(id)?.status)).toEqual([
      "waiting_gate",
    ]),
  );
  expect(polls()).toBe("x");
  expect(store.recentPolls("inbox", 5).polls).toHaveLength(1);
  expect(old.lines.join("\n")).not.toContain("running poll-factory");
});

it("a poll that began before the takeover is not started again by the same runner when it starts steps again", async () => {
  const { home, env, dir, entry, polls, old } = await pollHome();
  // Another runner takes over, and is gone: its process, and its heartbeat for long.
  const other = MachineState.open(env);
  const took = other.acquireRuntimeLock({
    build: thisBuild(),
    takeOver: { actor: RUNTIME_ACTOR },
  });
  expect(took.held).toBeDefined();
  await soon(() =>
    expect(old.lines.join("\n")).toContain("no new step starts here"),
  );
  other.close();
  const db = new DatabaseSync(join(home, "runtime.db"));
  db.prepare(
    "UPDATE processes SET pid = ?, heartbeat_at = 0 WHERE name = 'start'",
  ).run(DEAD_PID);
  db.close();
  await soon(() =>
    expect(old.lines.join("\n")).toContain("this one starts steps again"),
  );
  // It takes a task to its gate: it looked at the request of the poll many times by then.
  const queued = await cli(["run", "a task", "--detach"], { home, cwd: dir });
  const store = old.runtime.store(entry);
  const taskId = taskIdFrom(queued.out);
  await soon(() => expect(store.getTask(taskId)?.status).toBe("waiting_gate"));
  expect(polls()).toBe("x");
  writeFileSync(join(dir, "go"), "");
  await soon(() =>
    expect(store.startedBy("inbox").map(({ status }) => status)).toEqual([
      "waiting_gate",
    ]),
  );
  expect(polls()).toBe("x");
});
