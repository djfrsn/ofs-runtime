// @module-tag protection
/**
 * A start beside a runner that hangs in the middle of a write to `runtime.db`, so that it keeps the
 * write lock (docs/cli.md, "Moving to a new build"). The runner is a real process that begins a write
 * when the test asks it to, and then does nothing at all until the test lets it go on: no signal, so
 * it hangs the same way on Windows.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, onTestFinished, vi } from "vitest";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { cli, closeBeforeRemoval } from "./helpers.js";
import {
  atGate,
  entryOf,
  eventsOf,
  home,
  queue,
  ranOnce,
  runner,
  temp,
  useHome,
} from "./take-over-kit.js";

useHome({ parallelRuns: 4 });

/** What the runner does once the file `hang` is there; `hang.held` says that it has the lock. */
const hangs = (hang: string) => `
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
const hang = ${JSON.stringify(hang)};
const look = setInterval(() => {
  if (!existsSync(hang)) return;
  clearInterval(look);
  const db = new DatabaseSync(join(process.env.OFS_HOME, "runtime.db"), { timeout: 5000 });
  db.exec("BEGIN IMMEDIATE");
  writeFileSync(hang + ".held", "");
  const still = new Int32Array(new SharedArrayBuffer(4));
  while (!existsSync(hang + ".over")) Atomics.wait(still, 0, 0, 10);
  db.exec("ROLLBACK");
  db.close();
}, 5);
look.unref();
`;

/** A runner in the middle of a task's turn that hangs with the write lock until `goOn`. */
async function hungRunner() {
  const task = await queue("task");
  const entry = entryOf("1.0.0", { timing: { heartbeatMs: 100 } });
  const hang = join(temp("hang"), "now");
  writeFileSync(entry, hangs(hang) + readFileSync(entry, "utf8"));
  const old = runner(entry);
  await task.asked;
  writeFileSync(hang, "");
  await fileWritten(`${hang}.held`);
  return { task, old, goOn: () => writeFileSync(`${hang}.over`, "") };
}

function processes(): unknown[] {
  const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
  try {
    return db.prepare("SELECT * FROM processes").all();
  } finally {
    db.close();
  }
}

const refusalOf = (pid: number) =>
  new RegExp(
    `^error: the runner \\(pid ${pid}\\) has not reported since \\S+, but its process is there and does not answer\\. \\$OFS_HOME/runtime\\.db is locked, by it or by another ofs process that hangs\\. Nothing was changed\\. If it hangs, end that process by hand, then run ofs start\\n$`,
  );

it("a start and a takeover are refused while the runner hangs with the lock, and it goes on after", async () => {
  const { task, old, goOn } = await hungRunner();
  const before = processes();
  // To the first the runner is silent, and to the second its heartbeat is not old yet.
  const starts = [1, 3_600_000].flatMap((staleMs) =>
    [[], ["--take-over"]].map((args) =>
      runner(
        entryOf("2.0.0", { timing: { staleMs, heartbeatMs: 100 } }),
        ...args,
      ),
    ),
  );
  for (const next of starts) {
    expect(await next.exited, next.out).toBe(2);
    expect(next.out).toMatch(refusalOf(old.pid));
  }
  expect(processes()).toEqual(before);
  goOn();
  task.go();
  await old.said(atGate(task));
  ranOnce(await eventsOf(task));
});

it("a takeover waits for the lock, and takes over once the runner goes on", async () => {
  const { task, old, goOn } = await hungRunner();
  // It waits long: the test lets the old runner go on while it does.
  const next = runner(
    entryOf("2.0.0", { timing: { heartbeatMs: 30_000 } }),
    "--take-over",
  );
  await next.said(
    /the runner \(pid \d+\) has not reported since \S+, but its process is there: waiting up to 60s for it to report/,
  );
  goOn();
  await next.said(/took over from the runner \(pid \d+, version 1\.0\.0\)/);
  await old.said(/takes over: no new step starts here/);
  task.go();
  expect(await old.exited, old.out).toBe(0);
  await next.said(atGate(task));
  ranOnce(await eventsOf(task));
});

/** A home whose lock this test has, and whose runner is recorded with this process's id. */
function lockedHome(heartbeatAt: number, change = ""): void {
  const db = new DatabaseSync(join(home, "runtime.db"));
  closeBeforeRemoval(() => db.close());
  db.prepare(
    "INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', 'one', ?, 0, ?)",
  ).run(process.pid, heartbeatAt);
  db.exec(`${change}; BEGIN IMMEDIATE`);
}
const options = () => ({ home, runtime: { timing: { heartbeatMs: 100 } } });

it("a new build that has to add a table is refused by the same words", async () => {
  // Makes the tables.
  await cli(["start", "--drain"], { home });
  lockedHome(Date.now(), "DROP TABLE stop_actors");
  // It also keeps each connection from the garbage collector, which would close a forgotten one.
  const exec = vi.spyOn(DatabaseSync.prototype, "exec");
  onTestFinished(() => exec.mockRestore());
  const refused = await cli(["start", "--take-over"], options());
  expect(refused.code).toBe(2);
  expect(refused.err).toMatch(refusalOf(process.pid));
  // Windows cannot remove the home while the refused start has the file open.
  const used = exec.mock.contexts.filter((db) => db instanceof DatabaseSync);
  expect(used).not.toEqual([]);
  expect(used.filter((db) => db.isOpen)).toEqual([]);
});

/** A person must not be told to end that program. */
it("a program that got a dead runner's id is not named as the one that has the lock", async () => {
  await cli(["start", "--drain"], { home });
  // Long before this process began.
  lockedHome(0);
  const refused = await cli(["start"], options());
  expect(refused.code).toBe(2);
  expect(refused.err).toBe(
    "error: $OFS_HOME/runtime.db is locked by another ofs process, and no runner is there. Nothing was changed. If a process of ofs hangs, end it by hand, then run ofs start\n",
  );
});
