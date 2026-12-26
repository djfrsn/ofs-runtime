// @module-tag ordinary
/**
 * A command an agent runs with `ofs exec` waits in the machine's work pool: the wait is kept with
 * the task, so the report of its times still tells it from the command when the pool has forgotten.
 */
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import type { AgentDriver, ToolCallRecord } from "../../src/model/types.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import {
  cli,
  fakeDrivers,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const Events = z.array(
  z.object({
    type: z.string(),
    stage: z.string().optional(),
    payload: z.record(z.string(), z.unknown()),
  }),
);
const Wait = z.object({ startedAt: z.string(), waitedMs: z.number() });
const Times = z.object({
  task: z.object({ kinds: z.record(z.string(), z.number()) }),
  visits: z.array(
    z.object({
      attempts: z.array(
        z.object({
          stretches: z.array(
            z.object({
              kind: z.string(),
              start: z.string(),
              ms: z.number().optional(),
            }),
          ),
        }),
      ),
    }),
  ),
  commands: z.array(z.object({ command: z.string(), ms: z.number() })),
});

const COMMAND = "ofs exec -- npm test";

/** Runs a command under a pool that is full when it asks, as `ofs exec` does in a turn. */
async function waitsForPlace(
  home: string,
  taskId: string,
): Promise<ToolCallRecord> {
  const startedAt = new Date().toISOString();
  const pool = WorkPool.open({ OFS_HOME: home }, { timing: { pollMs: 5 } });
  const all = { kind: "exec", key: "suite", weight: "all" } as const;
  const other = await pool.enter({ ...all, label: "the suite" });
  const held = await pool.enter(
    { ...all, label: "npm test", taskId },
    { onWait: () => void setTimeout(() => other.done(), 20) },
  );
  held.done();
  pool.close();
  return {
    kind: "execute",
    title: "npm test",
    command: COMMAND,
    status: "completed",
    startedAt,
    endedAt: new Date().toISOString(),
  };
}

/** The first turn waits for its command and leaves the check's file out; the second writes it. */
function drivers(home: string, made: ToolCallRecord[]): DriverFactory {
  const fake = fakeDrivers([
    { kind: "stage", attempt: 1, reply: reply.done({ summary: "tried" }) },
    {
      kind: "stage",
      reply: reply.done(
        { summary: "made" },
        { files: { "change.txt": "ready\n" } },
      ),
    },
  ]).factory;
  return (ctx) => {
    const agent: AgentDriver = fake(ctx);
    return {
      runTurn: async (request) => {
        const calls =
          request.meta.attempt === 1
            ? [await waitsForPlace(home, request.taskId)]
            : [];
        made.push(...calls);
        const result = await agent.runTurn(request);
        return { ...result, toolCalls: calls };
      },
      close: () => agent.close(),
    };
  };
}

describe("the wait of a command inside an agent's turn", () => {
  it("is written once with the task, and is no time of the command when the pool has forgotten it", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "pooled",
      repositories: [],
    });
    expect((await cli(["register", factory], { home })).code).toBe(0);
    const calls: ToolCallRecord[] = [];
    const run = await cli(["run", "Make the change."], {
      home,
      cwd: factory,
      driverFactory: drivers(home, calls),
    });
    expect(run.code, run.out + run.err).toBe(0);
    const id = taskIdFrom(run.out);

    // As a month later: nothing of the task is left in the machine's working data.
    const db = new DatabaseSync(join(home, "runtime.db"));
    db.exec("DELETE FROM work_waits; DELETE FROM work_runs;");
    db.close();

    const log = await cli(["log", id, "--json"], { home });
    const events = Events.parse(
      log.out
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    );
    expect(events.filter(({ type }) => type === "check.ran")).toHaveLength(2);
    // Each of the steps after the wait found it in the pool again, and only the first wrote it.
    const waits = events.filter(({ type }) => type === "work.waited");
    expect(waits).toHaveLength(1);
    expect(waits[0]).toMatchObject({
      stage: "implement",
      payload: {
        visit: 1,
        kind: "exec",
        name: "npm test",
        behind: [{ label: "the suite" }],
      },
    });
    const { startedAt, waitedMs } = Wait.parse(waits[0]?.payload);
    expect(waitedMs).toBeGreaterThan(0);

    const shown = await cli(["show", id, "--times", "--json"], { home });
    const times = parseJson(Times, shown.out);
    const first = present(times.visits[0]?.attempts[0], "the first attempt");
    expect(first.stretches).toContainEqual({
      kind: "machine-wait",
      start: startedAt,
      ms: waitedMs,
    });
    // The command is the rest: what it took from its start to its end without that wait.
    const [call] = calls;
    const took =
      Date.parse(call?.endedAt ?? "") - Date.parse(call?.startedAt ?? "");
    expect(times.commands).toEqual([{ command: COMMAND, ms: took - waitedMs }]);
    expect(times.task.kinds["commands"]).toBeLessThanOrEqual(took - waitedMs);
  });
});
