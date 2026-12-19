/**
 * What a waiting command stage (`x-ofs.run.retry`) means for the machine: the task holds no run
 * slot while it waits, so another task runs with `parallelRuns: 1`; `ofs start` runs its command
 * when the time has come; `ofs cancel` takes effect at once, runs the factory's `x-ofs.finally`
 * steps in its own process, and no later run happens.
 *
 * Deterministic: a fake clock the test moves by hand, and `ofs start --drain`, which exits when
 * nothing is runnable — a task waiting for a time that has not come is not.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { updateConfig } from "../../src/registry/config.js";
import { MachineState } from "../../src/runtime/machine.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { tamper } from "./verify-helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/wait-factory", import.meta.url),
);

/**
 * Both factories have an `implement` and a `report` stage, and the fake agent picks a rule by
 * stage name, so one reply serves both: the greeting of the wait factory and the `change.txt`
 * the other factory's check looks for.
 */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "added a greeting" },
      {
        files: {
          "greet.js": "function greet() {\n  return 'hi';\n}\n",
          "change.txt": "ready\n",
        },
      },
    ),
  },
  { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
];

/** The wait factory, a second plain factory, a checkout, and a clock the test moves. */
async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "wait-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const other = writeFactory(temp("other"), {
    name: "other-factory",
    repositories: [],
  });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  writeFileSync(join(repo, "greet.js"), "function greet() {}\n");
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "greet");
  const drivers = fakeDrivers(RULES);
  for (const [dir, checkout] of [
    [factory, `example/demo-app=${repo}`],
    [other, undefined],
  ] as const) {
    const args = ["register", dir];
    if (checkout !== undefined) args.push("--checkout", checkout);
    const r = await cli(args, { home });
    expect(r.code, r.out + r.err).toBe(0);
  }
  const clock = { now: 1_700_000_000_000 };
  return {
    home,
    factory,
    repo,
    opts: {
      home,
      driverFactory: drivers.factory,
      runtime: { now: () => clock.now, pollMs: 2 },
    },
    clock,
  };
}

function taskStatus(home: string, factory: string, taskId: string): string {
  const store = Store.open(
    { name: "wait-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return store.getTask(taskId)?.status ?? "none";
  } finally {
    store.close();
  }
}

function commandRuns(home: string, factory: string, taskId: string): number {
  const store = Store.open(
    { name: "wait-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return store.events(taskId).filter((e) => e.type === "command.started")
      .length;
  } finally {
    store.close();
  }
}

/** The factory's state store, for a test that writes into it as a tamperer would. */
function stateDb(home: string, factory: string): string {
  const store = Store.open(
    { name: "wait-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return store.paths.stateDb;
  } finally {
    store.close();
  }
}

/** The task's workspace folder, where the wait's counter and the finally step's log live. */
function workspace(home: string, factory: string, taskId: string): string {
  const store = Store.open(
    { name: "wait-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return join(store.paths.workspaces, taskId);
  } finally {
    store.close();
  }
}

/** Queues a task of the wait factory and lets `ofs start --drain` take it to its first wait. */
async function queueAndWait(set: Awaited<ReturnType<typeof setup>>) {
  const queued = await cli(["run", "Add a greeting.", "--detach"], {
    ...set.opts,
    cwd: set.repo,
  });
  expect(queued.code, queued.out + queued.err).toBe(0);
  const taskId = taskIdFrom(queued.out);
  const start = await cli(["start", "--drain"], set.opts);
  expect(start.code, start.out + start.err).toBe(0);
  expect(taskStatus(set.home, set.factory, taskId)).toBe("waiting_retry");
  return taskId;
}

describe("a task waiting to run its command again", () => {
  it("holds no run slot, so another task runs with parallelRuns 1", async () => {
    const set = await setup();
    updateConfig({ ...process.env, OFS_HOME: set.home }, (c) => {
      c.limits.parallelRuns = 1;
    });
    const taskId = await queueAndWait(set);

    // No slot is held by anything: the waiting task gave its one slot back.
    const machine = MachineState.open({ OFS_HOME: set.home });
    try {
      expect(machine.slots()).toEqual([]);
    } finally {
      machine.close();
    }
    // A second task of another factory runs to its gate while the first still waits, with the
    // clock standing still: it could not have got the only slot otherwise.
    const second = await cli(
      ["run", "Do other work.", "--factory", "other-factory"],
      set.opts,
    );
    expect(second.code, second.out + second.err).toBe(0);
    expect(second.out).toContain("waits at a gate");
    expect(taskStatus(set.home, set.factory, taskId)).toBe("waiting_retry");
    expect(commandRuns(set.home, set.factory, taskId)).toBe(1);

    // `ofs list` names the waiting task.
    const list = await cli(["list"], set.opts);
    expect(list.out).toContain("1 waiting to run a command again");

    // `ofs show` says the status and when the next run of the command is due.
    const shown = await cli(["show", taskId], { ...set.opts, cwd: set.repo });
    expect(shown.out).toContain("status: waiting_retry");
    expect(shown.out).toMatch(
      /next run of its command stage: \d{4}-\d{2}-\d{2}T/,
    );
    const asJson = await cli(["show", taskId, "--json"], {
      ...set.opts,
      cwd: set.repo,
    });
    expect(asJson.out).toContain('"status": "waiting_retry"');
    expect(asJson.out).toContain('"retryDueAt"');
  });

  it("is run again by `ofs start` once the time has come, and not before", async () => {
    const set = await setup();
    const taskId = await queueAndWait(set);

    // Half an interval on: nothing runs.
    set.clock.now += 15_000;
    await cli(["start", "--drain"], set.opts);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(1);
    expect(taskStatus(set.home, set.factory, taskId)).toBe("waiting_retry");

    // At the due time the command runs once, and the wait goes on.
    set.clock.now += 15_000;
    await cli(["start", "--drain"], set.opts);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(2);
    expect(taskStatus(set.home, set.factory, taskId)).toBe("waiting_retry");

    // The third run succeeds and the task finishes, with its finally step run.
    set.clock.now += 30_000;
    const last = await cli(["start", "--drain"], set.opts);
    expect(last.code, last.out + last.err).toBe(0);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(3);
    expect(taskStatus(set.home, set.factory, taskId)).toBe("completed");
    const dir = workspace(set.home, set.factory, taskId);
    expect(readFileSync(join(dir, "ended.log"), "utf8")).toContain("completed");
  });

  it("is held at its due time when the factory's files changed, until a person accepts", async () => {
    const set = await setup();
    const taskId = await queueAndWait(set);

    // A wait can last days: the factory is edited while the task waits.
    const file = join(set.factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "Shows the two things",
        "Edited. Shows the two things",
      ),
    );
    expect(readFileSync(file, "utf8")).toContain("Edited.");

    // The due time comes: the command is not run under files nobody accepted.
    set.clock.now += 30_000;
    await cli(["start", "--drain"], set.opts);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(1);
    expect(taskStatus(set.home, set.factory, taskId)).toBe("waiting_retry");
    const shown = await cli(["show", taskId], set.opts);
    expect(shown.out).toContain("held: ");
    expect(shown.out).toContain(`ofs accept ${taskId}`);

    // A person accepts the files as they are; the wait goes on from there.
    const accepted = await cli(["accept", taskId, "--no-run"], {
      ...set.opts,
      interactive: true,
    });
    expect(accepted.code, accepted.out + accepted.err).toBe(0);
    await cli(["start", "--drain"], set.opts);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(2);
  });

  it("verifies clean, and reports a due time the row and the log disagree about", async () => {
    const set = await setup();
    const taskId = await queueAndWait(set);
    const clean = await cli(["verify", taskId], set.opts);
    expect(clean.code, clean.out).toBe(0);

    // Anything with write access to the store can move the time the next run is due.
    tamper(stateDb(set.home, set.factory), [
      `UPDATE tasks SET retry_due_at = retry_due_at + 600000 WHERE id = '${taskId}'`,
    ]);
    const out = await cli(["verify", taskId], set.opts);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[task-retry-due]");
    expect(out.out).toContain(
      "the time the next run of a waiting command stage is due",
    );
    expect(out.out).toMatch(/the event that matters: seq \d+ command\./);
  });
});

describe("cancelling a task that waits, and the steps that follow", () => {
  it("reports a finally step that failed where the task is read, and keeps the task's result", async () => {
    const set = await setup();
    // The one step of the example factory, made to fail: the task's end must not change.
    const file = join(set.factory, "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        /command: >-\n\s+printf '%s %s %s\\n'[^\n]*\n/,
        "command: exit 3\n",
      ),
    );
    const taskId = await queueAndWait(set);
    const cancelled = await cli(["cancel", taskId], {
      ...set.opts,
      cwd: set.repo,
    });
    expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
    expect(taskStatus(set.home, set.factory, taskId)).toBe("cancelled");

    const shown = await cli(["show", taskId], { ...set.opts, cwd: set.repo });
    expect(shown.out).toContain("finally note-the-end (after cancelled): fail");
    expect(shown.out).toContain("exit code 3");
    // The same list the control room's API carries (`finallyProblems`).
    const asJson = await cli(["show", taskId, "--json"], {
      ...set.opts,
      cwd: set.repo,
    });
    expect(asJson.out).toContain('"name": "note-the-end"');
    expect(asJson.out).toContain('"result": "fail"');
  });

  it("is cancelled at once, runs the finally steps in that process, and runs no command again", async () => {
    const set = await setup();
    const taskId = await queueAndWait(set);

    const cancelled = await cli(["cancel", taskId, "--reason", "not needed"], {
      ...set.opts,
      cwd: set.repo,
    });
    expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
    expect(cancelled.out).toContain(
      `task ${taskId} in wait-factory is cancelled`,
    );
    // Each step is printed as it runs, because the command waits for them.
    expect(cancelled.out).toContain("finally note-the-end:");
    expect(taskStatus(set.home, set.factory, taskId)).toBe("cancelled");
    const dir = workspace(set.home, set.factory, taskId);
    expect(readFileSync(join(dir, "ended.log"), "utf8")).toBe(
      `${taskId} cancelled not needed\n`,
    );

    // The due time is gone and no later run happens, however far the clock moves.
    set.clock.now += 300_000;
    const start = await cli(["start", "--drain"], set.opts);
    expect(start.code, start.out + start.err).toBe(0);
    expect(commandRuns(set.home, set.factory, taskId)).toBe(1);
    // And the steps are not run a second time.
    expect(
      readFileSync(join(dir, "ended.log"), "utf8").trim().split("\n"),
    ).toHaveLength(1);
    expect(existsSync(join(dir, "build.runs"))).toBe(true);
  });
});
