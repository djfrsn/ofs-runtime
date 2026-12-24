/**
 * How long the agents of one task worked: `ofs show`, its `--json` and the task's read for the page
 * say the same sum over its turns, and the time from its start to its end beside it.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rootRunId } from "../../src/exec/ids.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { json, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import { cli, personEnv, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();
const START = Date.parse("2026-03-02T09:00:00.000Z");
const MINUTE = 60_000;

/** A task whose agent turns took these minutes, one an hour; `undefined` recorded no time. */
async function taskWith(turns: readonly (number | undefined)[]) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const files = writeFactory(join(temp("factory"), "timed"), {
    name: "timed-factory",
    repositories: [],
  });
  const { factory } = await registerFactory(files, { env });
  let at = START;
  const runtime = openRuntime({ env, now: () => at });
  try {
    const { executor, store } = await runtime.prepare(factory);
    const { id } = executor.createTask("Add a gift message");
    for (const minutes of turns) {
      at += 60 * MINUTE;
      store.append(
        id,
        [
          {
            type: "turn.completed",
            payload: {
              kind: "stage",
              sessionKey: `${id}:implementer`,
              attempt: 1,
              prompt: store.putText("Do the work."),
              reply: store.putText("Done."),
              toolCalls: 1,
              ...(minutes !== undefined && {
                durationMs: minutes * MINUTE,
                toolMs: (minutes * MINUTE) / 2,
              }),
            },
          },
        ],
        { runId: rootRunId(id), stage: "implement", worker: "implementer" },
      );
    }
    return { home, env, id };
  } finally {
    await runtime.close();
  }
}

type Made = Awaited<ReturnType<typeof taskWith>>;

/** What each reader says of the task at that time. */
async function readers({ home, env, id }: Made, now: number) {
  const show = async (...flags: string[]) => {
    const run = await cli(["show", id, ...flags], {
      home,
      runtime: { now: () => now },
    });
    expect(run.code, run.err).toBe(0);
    return run.out;
  };
  const read = new ReadHome({ env, now: () => now });
  const server = await startUiServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    now: () => now,
  });
  try {
    const { task } = await json<TaskResponse>(server.port, `/api/task/${id}`);
    const line = (await show())
      .split("\n")
      .find((one) => one.startsWith("  agent time: "));
    const shown: unknown = JSON.parse(await show("--json"));
    return { line, shown, page: task };
  } finally {
    await server.close();
    read.close();
  }
}

describe("the agent time of a task", () => {
  it("is the sum of its three turns, with the time from its start to its end", async () => {
    const made = await taskWith([40, 30, 14]);
    const said = await cli(["cancel", made.id, "--reason", "not needed"], {
      home: made.home,
      runtime: { now: () => START + 240 * MINUTE },
    });
    expect(said.code, said.err).toBe(0);
    // Read a day later: a task that ended goes on getting no older.
    const { line, shown, page } = await readers(made, START + 1440 * MINUTE);
    const want = {
      agentTime: {
        ms: 84 * MINUTE,
        toolMs: 42 * MINUTE,
        turns: 3,
        notRecorded: 0,
      },
      durationMs: 240 * MINUTE,
    };
    expect(line).toBe(
      "  agent time: 1.4h over 3 turns, 42m of it in tool calls; 4.0h from start to end",
    );
    expect(shown).toMatchObject(want);
    expect(page).toMatchObject(want);
  });

  it("of a task that has not ended is said to now, with the turn that recorded no time", async () => {
    const made = await taskWith([40, undefined]);
    const { line, shown, page } = await readers(made, START + 150 * MINUTE);
    const want = {
      agentTime: { ms: 40 * MINUTE, turns: 2, notRecorded: 1 },
      durationMs: 150 * MINUTE,
    };
    expect(line).toBe(
      "  agent time: 40m over 1 turn, 20m of it in tool calls; 1 turn recorded no time; 2.5h from start to now",
    );
    expect(shown).toMatchObject(want);
    expect(page).toMatchObject(want);
  });

  it("of a task without a turn is no line, and no sum", async () => {
    const { line, shown, page } = await readers(await taskWith([]), START);
    expect(line).toBeUndefined();
    const want = { agentTime: { ms: null, turns: 0, notRecorded: 0 } };
    expect(shown).toMatchObject(want);
    expect(page).toMatchObject(want);
  });
});
