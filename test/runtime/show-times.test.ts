/**
 * `ofs show <task> --times` through the CLI, on a factory read from its files: a task with two
 * visits of `implement`, a check that fails once and the `ship` gate answered twice. The numbers
 * are the machine's own here, so the test reads the shape of the report and the relations that
 * hold whatever they are; `test/exec/times.test.ts` holds the report to exact numbers.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

const temp = useTemp();

const FACTORY_YAML = `schemaVersion: "0.2.0"
name: timed
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change and write ok.txt.
      outputs: A summary of the change.
      x-ofs:
        checks:
          - name: ok
            run: node -e "require('node:fs').accessSync('ok.txt')"
      gates:
        ship:
          prompt: Ship the change?
          outputs: ship or rework
          x-ofs:
            answers: [ship, rework]
      to:
        - stage: implement
          when: The ship gate was answered 'rework'.
          x-ofs:
            when: { gate: ship, equals: rework }
        - stage: end
          when: The ship gate was answered 'ship'.
`;

/** A time `seconds` after a fixed start. */
const at = (seconds: number) =>
  new Date(
    Date.parse("2026-03-01T10:00:00.000Z") + seconds * 1000,
  ).toISOString();

/** A tool call that ran from `start` to `end` seconds after a fixed time. */
function ran(command: string, start: number, end: number) {
  return {
    kind: "execute",
    title: command,
    command,
    startedAt: at(start),
    endedAt: at(end),
  };
}

/** The first turn leaves the check's file out; every later one writes it. Each runs the suite. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    visit: 1,
    attempt: 1,
    reply: reply.done(
      { summary: "first try" },
      { toolCalls: [ran("npm run check", 0, 40)] },
    ),
  },
  {
    kind: "stage",
    reply: reply.done(
      { summary: "done" },
      { toolCalls: [ran("npm run check", 0, 20)], files: { "ok.txt": "ok\n" } },
    ),
  },
];

const Row = z.object({
  stage: z.string().optional(),
  visit: z.number().optional(),
  wallMs: z.number(),
  turns: z.number(),
  turnsUnfinished: z.number(),
  agentMs: z.number(),
  modelMs: z.number(),
  toolMs: z.number(),
  unsplitMs: z.number(),
  checks: z.number(),
  checksMs: z.number(),
  commandsMs: z.number(),
  gateMs: z.number(),
  noRunnerMs: z.number(),
  runtimeMs: z.number(),
});

const Times = z.object({
  taskId: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
  turnsWithoutTimes: z.number(),
  task: Row,
  beforeFirstStage: Row,
  visits: z.array(Row),
  commands: z.array(
    z.object({
      command: z.string(),
      runs: z.number(),
      timedRuns: z.number(),
      ms: z.number(),
    }),
  ),
});

/** The factory on disk, registered, and a task run to its end through both gates. */
async function finishedTask() {
  const home = temp("times-home");
  const dir = temp("times-factory");
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write("factory.yaml", FACTORY_YAML);
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const drivers = fakeDrivers(RULES);
  const run = (args: string[]) =>
    cli(args, { home, cwd: home, driverFactory: drivers.factory });
  const started = await run(["run", "make a change", "--factory", "timed"]);
  expect(started.code, started.err).toBe(0);
  const taskId = taskIdFrom(started.out);
  const reworked = await run(["answer", gateIdFrom(started.out), "rework"]);
  expect(reworked.code, reworked.err).toBe(0);
  const shipped = await run(["answer", gateIdFrom(reworked.out), "ship"]);
  expect(shipped.out).toContain(`task ${taskId} completed`);
  return { taskId, run };
}

describe("ofs show --times", () => {
  it("prints a row for the task and for each visit, and the commands grouped and counted", async () => {
    const { taskId, run } = await finishedTask();
    const shown = await run(["show", taskId, "--times"]);
    expect(shown.code, shown.err).toBe(0);
    const lines = shown.out.split("\n");
    expect(lines[0]).toMatch(
      new RegExp(
        `^task ${taskId}: .+ from .+ to .+ \\(its first and last event\\)$`,
      ),
    );
    expect(lines[1]?.trim().split(/\s{2,}/)).toEqual([
      "wall",
      "agent",
      "model",
      "tools",
      "checks",
      "gate open",
      "no runner",
      "runtime",
    ]);
    expect(lines.slice(2, 6).map((l) => l.trim().split(/\s{2,}/)[0])).toEqual([
      "task",
      "before the first stage",
      "implement #1",
      "implement #2",
    ]);
    expect(shown.out).toContain("  3 agent turns, 3 check runs\n");
    // Three runs of the same command, 40 s and twice 20 s, on one line.
    expect(shown.out).toContain("    npm run check: 3 runs, 1 min 20 s\n");
    // The task itself is not what `--times` prints.
    expect(shown.out).not.toContain("status:");
  });

  it("prints the same as data with --json", async () => {
    const { taskId, run } = await finishedTask();
    const shown = await run(["show", taskId, "--times", "--json"]);
    expect(shown.code, shown.err).toBe(0);
    const times = parseJson(Times, shown.out);
    expect(times.taskId).toBe(taskId);
    expect(times.turnsWithoutTimes).toBe(0);
    expect(times.visits.map((v) => [v.stage, v.visit])).toEqual([
      ["implement", 1],
      ["implement", 2],
    ]);
    const [first, second] = times.visits;
    // The first visit asked twice (the check failed once), the second once.
    expect([first?.turns, first?.checks]).toEqual([2, 2]);
    expect([second?.turns, second?.checks]).toEqual([1, 1]);
    expect(times.task.turns).toBe(3);
    for (const row of [times.task, times.beforeFirstStage, ...times.visits]) {
      expect(row.toolMs).toBeLessThanOrEqual(row.agentMs);
      expect(row.modelMs + row.toolMs + row.unsplitMs).toBe(row.agentMs);
      expect(row.gateMs + row.noRunnerMs).toBeLessThanOrEqual(row.wallMs);
    }
    expect(Date.parse(times.endedAt)).toBeGreaterThanOrEqual(
      Date.parse(times.startedAt),
    );
    expect(times.commands).toEqual([
      { command: "npm run check", runs: 3, timedRuns: 3, ms: 80_000 },
    ]);
  });

  it("refuses a task it does not know", async () => {
    const { run } = await finishedTask();
    const shown = await run(["show", "t-nosuch", "--times"]);
    expect(shown.code).not.toBe(0);
    expect(shown.out).toBe("");
  });
});
