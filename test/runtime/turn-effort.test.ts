/**
 * The reasoning effort a turn ran at, as its agent reported it: on the events the turn writes,
 * on its line in `ofs log`, in `ofs show` and its JSON, and kept apart from the level a task
 * asked for. A level the runtime selected, the agent's default, an agent that reports none, a
 * session the runtime resumed with a level that changed, and a log written before the runtime
 * recorded any of it — all verify clean. The fake agent plays the agent; no model.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { agentTaskDetail } from "../../src/mcp/records.js";
import { getTask } from "../../src/runtime/api.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime, type DriverFactory } from "../../src/runtime/runtime.js";
import type { EventsPageResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import {
  cli,
  gateIdFrom,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";
import { tamper } from "./verify-helpers.js";
import { factoryPaths } from "../../src/exec/home.js";
import { registerFactory } from "../../src/registry/registry.js";

const temp = useTemp();

/**
 * Fake agents that report each session they open, as the real driver does, at their own level
 * `reasoningDefault` (none: an agent without the option).
 */
function drivers(
  rules: FakeRule[],
  reasoningDefault?: string,
  reportSessions = true,
): DriverFactory {
  return (ctx) =>
    new FakeAgent(
      scriptTable(rules),
      reasoningDefault === undefined
        ? { sessions: ctx.sessions, reportSessions }
        : { sessions: ctx.sessions, reportSessions, reasoningDefault },
    );
}

/**
 * Runs one task of the sample factory to its end: `implement` (whose worker selects `high`),
 * the `ship` gate answered by a person, then `report` (whose worker selects none).
 */
async function finishedTask(
  factory: DriverFactory,
): Promise<{ home: string; taskId: string; dir: string; name: string }> {
  const home = temp("home");
  const name = "effort-factory";
  const dir = writeFactory(temp("factory"), {
    name,
    repositories: [],
    implementerExtra: "harness:\n  reasoningLevel: high\n",
  });
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const opts = { home, cwd: home, driverFactory: factory };
  const run = await cli(["run", "Write change.txt.", "--factory", name], opts);
  expect(run.code, run.err).toBe(0);
  const taskId = taskIdFrom(run.out);
  const answer = await cli(["answer", gateIdFrom(run.out), "approve"], opts);
  expect(answer.code, answer.err).toBe(0);
  return { home, taskId, dir, name };
}

const Reasoning = z.object({ level: z.string(), source: z.string() });

/** The `reasoning` of each event of `type` in the task's log, in order (null: none). */
async function reasoningOf(
  home: string,
  taskId: string,
  type: string,
): Promise<unknown[]> {
  return (await logOf(home, taskId))
    .filter((e) => e.type === type)
    .map((e) => ("reasoning" in e ? e.reasoning : null));
}

const ShowJson = z.looseObject({
  reportedEffort: z.array(
    z.looseObject({
      kind: z.string(),
      stage: z.string().optional(),
      attempt: z.number(),
      effort: z.string(),
      reasoning: Reasoning.optional(),
    }),
  ),
});

async function verifyClean(home: string, taskId: string): Promise<void> {
  const verified = await cli(["verify", taskId], { home });
  expect(verified.code, verified.out + verified.err).toBe(0);
}

describe("the effort a turn reports", () => {
  it("names a selected level and the agent's default, in the log and in `ofs show`", async () => {
    const { home, taskId } = await finishedTask(
      drivers(sampleRules(), "medium"),
    );

    expect(await reasoningOf(home, taskId, "turn.completed")).toEqual([
      { level: "high", source: "selected" },
      { level: "medium", source: "default" },
    ]);
    // The session a turn opened is recorded with the level it reported.
    expect(await reasoningOf(home, taskId, "session.started")).toEqual([
      { level: "high", source: "selected" },
      { level: "medium", source: "default" },
    ]);
    // And as it opened, before the turn's prompt, in an event of its own.
    expect(await reasoningOf(home, taskId, "session.configured")).toEqual([
      { level: "high", source: "selected" },
      { level: "medium", source: "default" },
    ]);
    // `turn.started` is written before the session answers: it carries no level.
    expect(await reasoningOf(home, taskId, "turn.started")).toEqual([
      null,
      null,
    ]);

    const log = await cli(["log", taskId], { home });
    expect(log.out).toMatch(
      /session implementer opened and configured · [\w-]+\/test-model, effort high \(selected\)\n/,
    );
    expect(log.out).toMatch(
      /turn stage implement by implementer, attempt 1: .* · [\w-]+\/test-model, effort high \(selected\) · cost not reported\n/,
    );
    expect(log.out).toMatch(
      /turn stage report by foreman, attempt 1: .* · [\w-]+\/test-model, effort medium \(default\) · cost not reported\n/,
    );

    // Counted, then each turn in log order.
    const text = await cli(["show", taskId], { home });
    expect(text.out).toMatch(
      /^ {2}reported effort: high \(selected\) on 1 turn, medium \(default\) on 1 turn\n {4}#\d+ stage implement, visit 1, attempt 1: [\w-]+\/test-model, effort high \(selected\)\n {4}#\d+ stage report, visit 1, attempt 1: [\w-]+\/test-model, effort medium \(default\)\n/m,
    );
    // What the task asked for is another line, and this task asked for nothing.
    expect(text.out).not.toMatch(/^ {2}effort:/m);
    const shown = parseJson(
      ShowJson,
      (await cli(["show", taskId, "--json"], { home })).out,
    );
    expect(shown.reportedEffort).toEqual([
      expect.objectContaining({
        kind: "stage",
        stage: "implement",
        attempt: 1,
        effort: "high (selected)",
        reasoning: { level: "high", source: "selected" },
      }),
      expect.objectContaining({
        kind: "stage",
        stage: "report",
        effort: "medium (default)",
        reasoning: { level: "medium", source: "default" },
      }),
    ]);
    await verifyClean(home, taskId);
  });

  it("says not reported for an agent that offers no level, and guesses nothing", async () => {
    const { home, taskId } = await finishedTask(drivers(sampleRules()));
    expect(await reasoningOf(home, taskId, "turn.completed")).toEqual([
      null,
      null,
    ]);
    const log = await cli(["log", taskId], { home });
    expect(log.out.match(/effort not reported · /g)).toHaveLength(2);
    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain("  reported effort: not reported on 2 turns\n");
    await verifyClean(home, taskId);
  });

  // The implementer's first answer fails its check, so its second turn runs in the session the
  // first opened. The agent reports its level again for it, and here it reports another.
  it("is reported again on a resumed session, and a level that changed shows", async () => {
    const rules: FakeRule[] = [
      {
        kind: "stage",
        stage: "implement",
        attempt: 1,
        reply: reply.done({ summary: "forgot the file" }),
      },
      {
        kind: "stage",
        stage: "implement",
        attempt: 2,
        reply: {
          ...reply.done(
            { summary: "wrote change.txt" },
            { files: { "change.txt": "ready\n" } },
          ),
          reasoning: { level: "low", source: "default" },
        },
      },
      ...sampleRules(),
    ];
    const { home, taskId } = await finishedTask(drivers(rules, "medium"));
    const events = await logOf(home, taskId);
    const implement = events.filter(
      (e) => e.type === "turn.completed" && e.stage === "implement",
    );
    expect(
      implement.map((e) => ("reasoning" in e ? e.reasoning : null)),
    ).toEqual([
      { level: "high", source: "selected" },
      { level: "low", source: "default" },
    ]);
    // One session: the second turn resumed it.
    expect(
      events.filter(
        (e) => e.type === "session.started" && e.stage === "implement",
      ),
    ).toHaveLength(1);
    const log = await cli(["log", taskId], { home });
    expect(log.out).toMatch(
      /implement by implementer, attempt 1: .*effort high \(selected\)[^\n]*\n(?:.*\n)*?.*implement by implementer, attempt 2: .*effort low \(default\)/,
    );
    await verifyClean(home, taskId);
  });
});

describe("the effort of a session whose turn failed", () => {
  // The session opened and its agent reported its level; then the turn failed. No turn returned,
  // and the level is in the log all the same, on the session's own event.
  it("is recorded as the session opened", async () => {
    const rules: FakeRule[] = [
      {
        kind: "stage",
        stage: "implement",
        reply: () => {
          throw new Error("the agent went away");
        },
      },
    ];
    const home = temp("home");
    const dir = writeFactory(temp("factory"), {
      name: "failing-factory",
      repositories: [],
    });
    await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
    const run = await cli(
      ["run", "Write change.txt.", "--factory", "failing-factory"],
      { home, cwd: home, driverFactory: drivers(rules, "medium") },
    );
    expect(run.code).not.toBe(0);
    const taskId = taskIdFrom(run.out + run.err);
    expect(await reasoningOf(home, taskId, "turn.completed")).toEqual([]);
    expect(await reasoningOf(home, taskId, "session.configured")).toEqual([
      { level: "medium", source: "default" },
    ]);
    const log = await cli(["log", taskId], { home });
    expect(log.out).toMatch(
      /session implementer opened and configured · [\w-]+\/test-model, effort medium \(default\)\n/,
    );
    await verifyClean(home, taskId);
  });
});

describe("where else the effort a turn reports is read", () => {
  it("is on the MCP task record and on each turn the control room's API returns", async () => {
    const { home, taskId } = await finishedTask(
      drivers(sampleRules(), "medium"),
    );
    const rt = openRuntime({ env: personEnv({ OFS_HOME: home }) });
    try {
      const record = agentTaskDetail(getTask(rt, taskId));
      expect(record.reportedEffort).toBe(
        "high (selected) on 1 turn, medium (default) on 1 turn",
      );
      // Each turn, in log order, however long the log.
      expect(record.turnEffort).toEqual([
        expect.stringMatching(
          /^#\d+ stage implement, visit 1, attempt 1: [\w-]+\/test-model, effort high \(selected\)$/,
        ),
        expect.stringMatching(
          /^#\d+ stage report, visit 1, attempt 1: [\w-]+\/test-model, effort medium \(default\)$/,
        ),
      ]);
    } finally {
      await rt.close();
    }
    const reader = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
    try {
      const server = await startAppServer({
        home: reader,
        port: 0,
        webRoot: PAGE_ROOT,
      });
      try {
        const page = await json<EventsPageResponse>(
          server.port,
          `/api/task/${taskId}/events`,
        );
        expect(
          page.events
            .filter((e) => e.type === "turn.completed")
            .map((e) => e.reasoning),
        ).toEqual([
          { level: "high", source: "selected" },
          { level: "medium", source: "default" },
        ]);
      } finally {
        await server.close();
      }
    } finally {
      reader.close();
    }
  });

  // `ofs run --effort` is what the task asked for, on `task.created`; what the agent reported
  // for each turn is beside it, never in its place.
  it("is kept apart from the level the task asked for", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const run = await cli(
      ["run", "Add a greet function.", "--effort", "high"],
      {
        home,
        cwd: repo,
        driverFactory: drivers(reviewRules(), "medium"),
      },
    );
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    const implement = (await logOf(home, taskId)).find(
      (e) => e.type === "turn.completed" && e.stage === "implement",
    );
    expect(
      implement && "reasoning" in implement ? implement.reasoning : null,
    ).toEqual({
      level: "high",
      source: "selected",
    });
    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain("  effort: implementer=high\n");
    expect(text.out).toMatch(
      /^ {2}reported effort: .*high \(selected\) on 1 turn/m,
    );
    await verifyClean(home, taskId);
  });

  it("reads a log written before the runtime recorded it as not reported, and verifies clean", async () => {
    // No `session.configured`: the runtime before the change wrote none.
    const task = await finishedTask(drivers(sampleRules(), "medium", false));
    const { home, taskId } = task;
    expect(await reasoningOf(home, taskId, "session.configured")).toEqual([]);
    // Every event as this runtime wrote it before the change: without `reasoning`. The log is
    // append-only, so the fixture drops the trigger that says so and puts it back after.
    const db = factoryPaths(
      { name: task.name, root: task.dir },
      { OFS_HOME: home },
    ).stateDb;
    tamper(db, [
      "DROP TRIGGER events_no_update",
      "UPDATE events SET body = json_remove(body, '$.reasoning')",
      `CREATE TRIGGER events_no_update BEFORE UPDATE ON events
         BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END`,
    ]);
    expect(await reasoningOf(home, taskId, "turn.completed")).toEqual([
      null,
      null,
    ]);
    const log = await cli(["log", taskId], { home });
    expect(log.out.match(/effort not reported · /g)).toHaveLength(2);
    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain("  reported effort: not reported on 2 turns\n");
    await verifyClean(home, taskId);
  });
});
