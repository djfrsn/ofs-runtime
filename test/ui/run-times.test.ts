// @module-tag ordinary
/**
 * Since when a retried task runs (`run-times.ts`), over the log as the executor writes it: while its
 * first step goes on, which is a turn or a check, nothing of that step is committed yet.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { cancelTask, retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { asItRuns, runSinceOf } from "../../src/ui/server/api/run-times.js";
import { makeFactory, useTempHome } from "../exec/helpers.js";

const ctx = useTempHome();
const OWNER = { by: "owner", channel: "cli" };

/** The check says it runs by writing `started`, and passes once `go` is there. */
const WAIT = [
  'import { existsSync, writeFileSync } from "node:fs";',
  'writeFileSync("started", "");',
  "const end = Date.now() + 20000;",
  'while (!existsSync("go") && Date.now() < end)',
  "  await new Promise((r) => setTimeout(r, 10));",
  'process.exitCode = existsSync("go") ? 0 : 1;',
].join("\n");

/** A task of one stage, whose turns call `turn` with their number while they run. */
function taskOf(
  checks: { name: string; run: string }[],
  turn: (n: number) => void,
) {
  const factory = makeFactory({
    name: "run-times",
    root: `${ctx.home}/checkouts/run-times`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "build",
      stages: {
        build: {
          worker: "foreman",
          prompt: "Build it.",
          x: { checks },
          to: "end",
        },
      },
    },
  });
  const store = Store.open(factory);
  let turns = 0;
  const driver = new FakeAgent(
    scriptTable([
      {
        kind: "stage",
        stage: "build",
        reply: () => {
          turns += 1;
          turn(turns);
          return reply.done({ built: true }, { files: { "wait.mjs": WAIT } });
        },
      },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver, cancelPollMs: 10 });
  const { id } = executor.createTask("Build it.");
  return {
    run: () => executor.run(id),
    folder: () => driver.calls[0]?.cwd ?? "",
    cancel: () => cancelTask(store, id, { ...OWNER, reason: "Not now." }),
    retry: () => retryTask(store, id, OWNER),
    /** The status the store has, the one a person sees, and whether the run has a start. */
    seen: () => {
      const task = store.getTask(id);
      if (task === undefined) throw new Error(`no task ${id}`);
      const { runSince } = runSinceOf(store, id);
      return [
        task.status,
        asItRuns(store, task).status,
        runSince !== undefined,
      ];
    },
  };
}

it("a retried task runs while its first turn goes on", async () => {
  const during: unknown[] = [];
  const task = taskOf([], (n) => {
    if (n === 1) task.cancel();
    else during.push(task.seen());
  });
  expect((await task.run()).status).toBe("cancelled");
  task.retry();
  expect(task.seen()).toEqual(["queued", "queued", false]);
  expect((await task.run()).status).toBe("completed");
  expect(during).toEqual([["queued", "running", true]]);
});

it("a task retried at a check runs while that check goes on", async () => {
  const task = taskOf([{ name: "wait", run: "node wait.mjs" }], () => {});
  const first = task.run();
  await expect
    .poll(() => existsSync(join(task.folder(), "started")), { timeout: 20_000 })
    .toBe(true);
  task.cancel();
  expect((await first).status).toBe("cancelled");
  task.retry();
  expect(task.seen()).toEqual(["queued", "queued", false]);
  const second = task.run();
  await expect
    .poll(() => task.seen(), { timeout: 20_000 })
    .toEqual(["queued", "running", true]);
  writeFileSync(join(task.folder(), "go"), "");
  expect((await second).status).toBe("completed");
});
