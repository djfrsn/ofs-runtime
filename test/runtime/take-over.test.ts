// @module-tag data
/**
 * `ofs start --take-over` with two real runners over one scratch home, whose agent is the mock ACP
 * agent held in its turn by a file (`@until`). Each runner says which build it is, so one is another
 * build than the other. Nothing waits for a time: each test waits for a line a process prints, for
 * a file the agent writes, for what the log says, or for a process to exit.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { beforeEach, expect, it } from "vitest";
import { stringify } from "yaml";
import { EVENT_SCHEMA_VERSION, type OfsEvent } from "../../src/exec/events.js";
import { SCHEMA_VERSION } from "../../src/exec/store.js";
import { readMachineStatus } from "../../src/runtime/machine-status.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { Terminal } from "../app/act-runner-helpers.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { mockAdapterSetting } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  cli,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const built = useBuiltCli("quick");
const temp = useTemp();
const FACTORY = "handed-factory";

/** How long a killed runner's task is held for it. */
const LEASE_MS = 1000;

/** An entry of the built CLI that says it is this build. */
function entryOf(version: string, store = SCHEMA_VERSION): string {
  const file = join(temp("entry"), "main.mjs");
  const program = pathToFileURL(join(dirname(built.entry()), "cli.mjs")).href;
  const options = {
    build: { version, store, events: EVENT_SCHEMA_VERSION },
    runtime: { pollMs: 20, leaseTtlMs: LEASE_MS },
  };
  writeFileSync(
    file,
    `const { runCli } = await import(${JSON.stringify(program)});
process.exitCode = await runCli(process.argv.slice(2), undefined, ${JSON.stringify(options)});
`,
  );
  return file;
}

let home: string;
let oldBuild: string;
let newBuild: string;

/** A check that waits for the file that `change.txt` names, unless it says `none`. */
const CHECK = `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const go = readFileSync("change.txt", "utf8").trim();
if (go !== "none") {
  writeFileSync(go + ".checks", "");
  while (!existsSync(go)) await new Promise((r) => setTimeout(r, 5));
}
`;

interface Limits {
  parallelRuns: number;
  work?: { units: number };
}

/** A home whose factory's agent writes `change.txt` and is held where the request says so. */
async function homeWith(limits: Limits): Promise<void> {
  home = temp("home");
  oldBuild = entryOf("1.0.0");
  newBuild = entryOf("2.0.0");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapterSetting(temp("mock-state")) },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
      limits,
    }),
  );
  const dir = writeFactory(temp("factory"), {
    name: FACTORY,
    repositories: [],
    implementerExtra: "x-role: worker\n",
  });
  const check = join(temp("check"), "check.mjs");
  writeFileSync(check, CHECK);
  const yaml = join(dir, "factory.yaml");
  const result = { status: "done", outputs: { summary: "wrote change.txt" } };
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8")
      .replace(
        "prompt: Make the change and write change.txt.",
        () =>
          `prompt: ${JSON.stringify(`Make the change.\n@result ${JSON.stringify(result)}\n`)}`,
      )
      .replace(
        "run: test -f change.txt",
        () => `run: ${JSON.stringify(`node ${JSON.stringify(check)}`)}`,
      ),
  );
  const registered = await cli(["register", dir], { home });
  expect(registered.code, registered.err).toBe(0);
}

beforeEach(() => homeWith({ parallelRuns: 4 }));

interface Task {
  id: string;
  /** Lets its turn end. */
  go: () => void;
  /** Its turn is under way. */
  asked: Promise<void>;
}

/** Queues a task whose turn is held until `go`; `check`: the file its check waits for. */
async function queue(name: string, check = "none"): Promise<Task> {
  const hold = join(temp("hold"), "go");
  const request = `${name}\n@write change.txt ${check}\n@until ${hold}`;
  const queued = await cli(
    ["run", request, "--name", name, "--detach", "--factory", FACTORY],
    { home },
  );
  expect(queued.code, queued.err).toBe(0);
  return {
    id: taskIdFrom(queued.out),
    go: () => writeFileSync(hold, ""),
    asked: fileWritten(`${hold}.asked`),
  };
}

/** The task's events, read by a process that runs nothing. */
async function eventsOf({ id }: Task): Promise<OfsEvent[]> {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: home }) });
  try {
    const entry = present(runtime.factories()[0], "the factory");
    return runtime.store(entry).events(id);
  } finally {
    await runtime.close();
  }
}

const count = (events: readonly OfsEvent[], type: OfsEvent["type"]) =>
  events.filter((e) => e.type === type).length;

const runner = (entry: string, ...args: string[]) =>
  new Terminal(entry, home, ["start", ...args]);
const status = () => readMachineStatus({ OFS_HOME: home });

/** Reads until `found` gives something. */
async function until<T>(found: () => T | undefined): Promise<T> {
  for (;;) {
    const value = found();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 5));
  }
}

const atGate = ({ id }: Task) => new RegExp(`${id} waiting_gate`);

/** Every step of the task ran once. */
function ranOnce(events: readonly OfsEvent[]): void {
  expect(count(events, "turn.started")).toBe(1);
  expect(count(events, "turn.completed")).toBe(1);
  expect(count(events, "check.ran")).toBe(1);
}

it("a task whose step ends in the old runner goes on at once in the new one, while the long step goes on in the old one", async () => {
  const long = await queue("long");
  const short = await queue("short");
  const old = runner(oldBuild);
  await Promise.all([long.asked, short.asked]);

  const next = runner(newBuild, "--take-over");
  await next.said(
    /took over from the runner \(pid \d+, version 1\.0\.0\): it ends 2 running steps and starts no other/,
  );
  await old.said(
    /another runner \(pid \d+, version 2\.0\.0\) takes over: no new step starts here; waiting for 2 running steps to end/,
  );
  const said = await cli(["status"], { home });
  expect(said.out).toContain(`runner online (pid ${next.pid}, version 2.0.0`);
  expect(said.out).toContain(
    `handing over, 2 steps left: the runner before it (pid ${old.pid}, version 1.0.0)`,
  );

  short.go();
  await next.said(atGate(short));
  const events = await eventsOf(short);
  ranOnce(events);
  // The old runner let go of it after its turn, and the new one ran its check.
  expect(old.out).not.toMatch(atGate(short));
  expect(events.filter((e) => e.type === "runner.handover")).toMatchObject([
    {
      payload: {
        from: { pid: old.pid, version: "1.0.0" },
        to: { pid: next.pid, version: "2.0.0" },
        steps: 2,
      },
    },
  ]);

  // A task that is queued now is the new runner's, and the long step still runs in the old one.
  const later = await queue("later");
  later.go();
  await next.said(atGate(later));
  expect(old.running).toBe(true);
  expect(count(await eventsOf(long), "turn.completed")).toBe(0);
  const left = await cli(["status", "--json"], { home });
  expect(JSON.parse(left.out)).toMatchObject({
    alive: true,
    pid: next.pid,
    version: "2.0.0",
    handingOver: [{ pid: old.pid, version: "1.0.0", steps: 1 }],
  });

  long.go();
  // It ends by itself, and what its last step gave is kept.
  expect(await old.exited, old.out).toBe(0);
  expect(old.out).toContain("runner stopped: 2 runs, 0 with errors");
  await next.said(atGate(long));
  ranOnce(await eventsOf(long));
  expect((await cli(["status"], { home })).out).not.toContain("handing over");
});

it("both together run no more tasks at once than the machine's limit", async () => {
  await homeWith({ parallelRuns: 2 });
  const long = await queue("long");
  const short = await queue("short");
  const old = runner(oldBuild);
  await Promise.all([long.asked, short.asked]);
  const third = await queue("third");
  runner(newBuild, "--take-over");
  // The new runner asked for a place for the third task and got none.
  const next = await until(() =>
    status().handingOver.length === 1 ? status().runtimeProcess : undefined,
  );
  const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
  try {
    const waits = db.prepare(
      "SELECT 1 AS waits FROM waiters WHERE pid = ? AND task_id = ?",
    );
    await until(() => waits.get(next.pid, third.id));
  } finally {
    db.close();
  }
  expect(status().slots.map(({ pid }) => pid)).toEqual([old.pid, old.pid]);
  expect(count(await eventsOf(third), "turn.started")).toBe(0);

  short.go();
  // One place is free: it goes to the third task or to the next step of the short one.
  await third.asked;
  expect(status().slots).toHaveLength(2);
  third.go();
  long.go();
  await old.exited;
  await until(() => (status().slots.length === 0 ? true : undefined));
  // The runs of the three tasks as their logs have them: never three at a moment.
  const spans = (await Promise.all([long, short, third].map(eventsOf)))
    .flatMap((events) =>
      events.flatMap((e) =>
        e.type === "turn.started"
          ? [{ at: Date.parse(e.time), by: 1 }]
          : e.type === "turn.completed"
            ? [{ at: Date.parse(e.time), by: -1 }]
            : [],
      ),
    )
    .toSorted((a, b) => a.at - b.at || a.by - b.by);
  let now = 0;
  let most = 0;
  for (const { by } of spans) most = Math.max(most, (now += by));
  expect(most).toBe(2);
});

it("both together take no more weight of the work pool than its size", async () => {
  await homeWith({ parallelRuns: 4, work: { units: 1 } });
  const hold = join(temp("hold"), "check");
  const heavy = await queue("heavy", hold);
  const other = await queue("other");
  const old = runner(oldBuild);
  heavy.go();
  await Promise.all([fileWritten(`${hold}.checks`), other.asked]);
  const next = runner(newBuild, "--take-over");
  await old.said(/takes over: no new step starts here/);
  other.go();
  // The new runner's check waits for the unit that the old runner's check holds.
  const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
  try {
    const entries = db.prepare(
      "SELECT task_id, pid, granted FROM work_entries ORDER BY enqueued_at",
    );
    const both = await until(() => {
      const rows = entries.all();
      return rows.length === 2 ? rows : undefined;
    });
    expect(both).toEqual([
      { task_id: heavy.id, pid: old.pid, granted: 1 },
      { task_id: other.id, pid: next.pid, granted: null },
    ]);
  } finally {
    db.close();
  }
  expect(count(await eventsOf(other), "check.ran")).toBe(0);
  writeFileSync(hold, "");
  await next.said(atGate(other));
  await next.said(atGate(heavy));
  ranOnce(await eventsOf(heavy));
  ranOnce(await eventsOf(other));
});

it("the new runner resumes the step of an old one that was killed, and no finished step runs again", async () => {
  const cut = await queue("cut");
  const short = await queue("short");
  const old = runner(oldBuild);
  await Promise.all([cut.asked, short.asked]);
  const next = runner(newBuild, "--take-over");
  await old.said(/takes over/);
  short.go();
  await next.said(atGate(short));

  process.kill(old.pid, "SIGKILL");
  await old.exited;
  expect(status().handingOver).toEqual([]);
  cut.go();
  await next.said(atGate(cut));
  const events = await eventsOf(cut);
  // The turn that was in flight is asked again, as after any runner that died; the rest ran once.
  expect(count(events, "turn.started")).toBe(2);
  expect(count(events, "turn.completed")).toBe(1);
  expect(count(events, "check.ran")).toBe(1);
  expect(
    events.flatMap((e) =>
      e.type === "runner.started" ? [e.payload.takeover !== undefined] : [],
    ),
  ).toEqual([false, true]);
  ranOnce(await eventsOf(short));
});

it("when the new runner is killed right after it took over, the old one ends its step and the next runner goes on", async () => {
  const task = await queue("task");
  const old = runner(oldBuild);
  await task.asked;
  const next = runner(newBuild, "--take-over");
  await old.said(/takes over/);
  process.kill(next.pid, "SIGKILL");
  await next.exited;
  expect(old.running).toBe(true);

  // The old runner still ends its step: a start needs no word for it.
  const third = runner(newBuild, "--drain");
  await third.said(/runner started/);
  expect(status().handingOver).toMatchObject([{ pid: old.pid, steps: 1 }]);
  task.go();
  expect(await old.exited, old.out).toBe(0);
  // It drained only once the old runner had ended, and took the task on.
  expect(await third.exited, third.out).toBe(0);
  expect(third.out).toMatch(atGate(task));
  const events = await eventsOf(task);
  ranOnce(events);
  expect(count(events, "runner.handover")).toBe(1);
});

it("a build with another format of the store is refused, and the old runner goes on as before", async () => {
  const task = await queue("task");
  const old = runner(oldBuild);
  await task.asked;
  const before = await eventsOf(task);

  const newer = runner(entryOf("3.0.0", SCHEMA_VERSION + 1), "--take-over");
  expect(await newer.exited).toBe(2);
  expect(newer.out).toBe(
    `error: this build (version 3.0.0) cannot run beside the runner (pid ${old.pid}, version 1.0.0): it has format ${SCHEMA_VERSION + 1} of the state store, and that runner reads and writes format ${SCHEMA_VERSION}. Nothing was changed. Use ofs stop, then ofs start\n`,
  );
  expect(status()).toMatchObject({
    runtimeProcess: { pid: old.pid, version: "1.0.0", alive: true },
    handingOver: [],
  });
  expect(await eventsOf(task)).toEqual(before);
  // It was asked nothing: it runs the next step too.
  task.go();
  await old.said(atGate(task));
  ranOnce(await eventsOf(task));
});

it("ofs stop --now during a handover ends both runners", async () => {
  const task = await queue("task");
  const old = runner(oldBuild);
  await task.asked;
  const next = runner(newBuild, "--take-over");
  await old.said(/takes over/);
  const stop = await cli(["stop", "--now"], { home });
  expect(stop.code, stop.err).toBe(0);
  expect(await old.exited).toBe(130);
  expect(await next.exited).toBe(130);
  expect(stop.out).toContain("without waiting for 1 running step");
  expect(count(await eventsOf(task), "turn.completed")).toBe(0);
});

it("goes without --serve, and an agent of a running task is refused it", async () => {
  const serve = await cli(["start", "--take-over", "--serve"], { home });
  expect(serve.code).toBe(2);
  expect(serve.err).toContain("--take-over goes without --serve");
  const agent = await cli(["start", "--take-over"], {
    home,
    env: { OFS_AGENT_SESSION: "1" },
  });
  expect(agent.code).toBe(2);
  expect(agent.err).toContain("cannot take over from the runner that runs it");
});

it("a runner that wrote down no build cannot be taken over from, and without a runner it starts one", async () => {
  const db = new DatabaseSync(join(home, "runtime.db"));
  const run = () => cli(["start", "--take-over", "--drain"], { home });
  const first = await run();
  expect(first.code, first.err).toBe(0);
  db.prepare(
    "INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', 'other', ?, ?, ?)",
  ).run(process.pid, Date.now(), Date.now());
  db.close();
  const refused = await run();
  expect(refused.code).toBe(2);
  expect(refused.err).toContain(
    `the runner (pid ${process.pid}) is of a build that cannot hand over to another. Nothing was changed`,
  );
  expect(refused.out).toBe("");
});
