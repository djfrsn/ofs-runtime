/**
 * A home with real-shaped records for `spend.test.ts`: a factory of its own beside the fixture's,
 * whose tasks are written through the runtime's own executor and store. Beside each task is what
 * its turns reported, so the sums of the test can be read off this file.
 */
import { join } from "node:path";
import type { NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { bulkFactory } from "../../src/ui/fixture/files.js";
import type { Fixture } from "./helpers.js";

export const OPUS = "claude-opus-5-5";
export const SONNET = "claude-sonnet-5-5";
export const HAIKU = "claude-haiku-5-5";
export const LUNA = "gpt-5.6-luna";

/** The fixture's clock is Sunday 2026-03-08 15:00 UTC: the week began on Monday the 2nd. */
const day = (date: string, hour = 10) =>
  Date.parse(`2026-${date}T${String(hour).padStart(2, "0")}:00:00.000Z`);

interface Turn {
  at: number;
  worker: string;
  model: string;
  adapter?: string;
  kind?: "stage" | "judge";
  visit?: number;
  usage: Record<string, number>;
  durationMs?: number;
}

const turn = (one: Turn) => one;

/** What a task of this home is made of. */
interface Made {
  request: string;
  ticket?: string;
  automation?: string;
  turns: Turn[];
  pullRequest?: number;
  merged?: number;
  /** The stage was entered a second time: the task was sent back once. */
  again?: number;
  ended?: { status: "completed" | "failed"; at: number };
}

const TASKS = {
  // Merged this week. Reported: 1.25 + 0.40 + 0.75 + 0.05 = 2.45. Turn time: 600 + 300 + 120 s.
  a: {
    request: "Add a gift message field to checkout",
    ticket: "X-gift",
    turns: [
      turn({
        at: day("03-03", 9),
        worker: "implementer",
        model: OPUS,
        usage: { costUsd: 1.25, inputTokens: 1000, outputTokens: 100 },
        durationMs: 600_000,
      }),
      turn({
        at: day("03-03", 10),
        worker: "reviewer",
        model: SONNET,
        usage: { costUsd: 0.4, inputTokens: 400, outputTokens: 40 },
        durationMs: 300_000,
      }),
      turn({
        at: day("03-03", 11),
        worker: "implementer",
        model: OPUS,
        visit: 2,
        usage: { costUsd: 0.75, inputTokens: 600, outputTokens: 60 },
        durationMs: 120_000,
      }),
      turn({
        at: day("03-03", 13),
        worker: "scorer",
        model: HAIKU,
        kind: "judge",
        usage: { costUsd: 0.05, inputTokens: 50, outputTokens: 5 },
      }),
    ],
    again: day("03-03", 11),
    pullRequest: 7,
    merged: day("03-03", 12),
    ended: { status: "completed", at: day("03-03", 12) },
  },
  // Merged the week before, started by an automation. Reported 3.00; one turn reported nothing.
  b: {
    request: "Bump the tax tables",
    automation: "nightly",
    turns: [
      turn({
        at: day("02-25", 9),
        worker: "implementer",
        model: OPUS,
        usage: { costUsd: 3, inputTokens: 2000, outputTokens: 200 },
        durationMs: 900_000,
      }),
      turn({
        at: day("02-25", 10),
        worker: "reviewer",
        model: LUNA,
        adapter: "codex",
        usage: { inputTokens: 500, outputTokens: 50 },
      }),
    ],
    pullRequest: 8,
    merged: day("02-25", 11),
    ended: { status: "completed", at: day("02-25", 11) },
  },
  // Completed this week with a pull request nobody merged. Reported 0.10, estimated 0.20.
  c: {
    request: "Round totals to the cent",
    turns: [
      turn({
        at: day("03-04", 9),
        worker: "implementer",
        model: SONNET,
        usage: { estimatedCostUsd: 0.2, inputTokens: 300, outputTokens: 30 },
      }),
      turn({
        at: day("03-04", 10),
        worker: "reporter",
        model: HAIKU,
        usage: { costUsd: 0.1, inputTokens: 100, outputTokens: 10 },
      }),
    ],
    pullRequest: 9,
    ended: { status: "completed", at: day("03-04", 11) },
  },
  // Failed this week. Reported 2.00.
  d: {
    request: "Migrate the order table",
    turns: [
      turn({
        at: day("03-05", 9),
        worker: "implementer",
        model: OPUS,
        usage: { costUsd: 2, inputTokens: 1500, outputTokens: 150 },
      }),
    ],
    ended: { status: "failed", at: day("03-05", 10) },
  },
  // Still running. Reported 0.50.
  e: {
    request: "Index the search page",
    turns: [
      turn({
        at: day("03-06", 9),
        worker: "implementer",
        model: OPUS,
        usage: { costUsd: 0.5, inputTokens: 500, outputTokens: 50 },
      }),
    ],
  },
} satisfies Record<string, Made>;

type Letter = keyof typeof TASKS;
const LETTERS: readonly Letter[] = ["a", "b", "c", "d", "e"];

/** Writes the tasks into a new factory of the fixture's home; answers its id and each task's. */
export async function writeSpendHome(
  fixture: Pick<Fixture, "dir" | "env">,
): Promise<{ factory: string; ids: Record<Letter, string> }> {
  const ids: Partial<Record<Letter, string>> = {};
  let factory = "";
  let at = day("02-25", 8);
  const runtime = openRuntime({ env: fixture.env, now: () => at });
  try {
    const dir = bulkFactory(join(fixture.dir, "factories", "spend-shaped"));
    const entry = (await registerFactory(dir, { env: fixture.env })).factory;
    factory = entry.id;
    const { executor, store } = await runtime.prepare(entry);
    for (const letter of LETTERS) {
      const made: Made = TASKS[letter];
      at = (made.turns[0]?.at ?? at) - 60_000;
      const task = executor.createTask(made.request, {
        ...(made.ticket !== undefined && { ticket: made.ticket }),
        ...(made.automation !== undefined && {
          trigger: { automation: made.automation, key: `item-${letter}` },
        }),
      });
      ids[letter] = task.id;
      const write = (time: number, event: NewEvent, worker = "foreman") => {
        at = time;
        store.append(task.id, [event], {
          runId: rootRunId(task.id),
          stage: "import",
          worker,
        });
      };
      const entered = (time: number, visit: number) =>
        write(time, {
          type: "visit.counted",
          payload: { visit, maxVisits: 3 },
        });
      entered(at, 1);
      for (const one of made.turns) {
        at = one.at;
        store.append(
          task.id,
          [
            {
              type: "turn.completed",
              payload: {
                kind: one.kind ?? "stage",
                sessionKey: `${task.id}/${one.worker}`,
                attempt: 1,
                visit: one.visit ?? 1,
                prompt: store.putText("Do the work."),
                reply: store.putText("Done."),
                toolCalls: 1,
                usage: one.usage,
                ...(one.durationMs !== undefined && {
                  durationMs: one.durationMs,
                }),
              },
            },
          ],
          {
            runId: rootRunId(task.id),
            stage: "import",
            worker: one.worker,
            adapter: one.adapter ?? "claude-code",
            model: one.model,
          },
        );
      }
      if (made.again !== undefined) entered(made.again, 2);
      if (made.pullRequest !== undefined)
        write((made.ended?.at ?? at) - 1000, {
          type: "deliver.pull_request",
          payload: {
            visit: 1,
            attempt: 1,
            action: "opened",
            draft: false,
            base: "main",
            head: `ofs/task-${letter}`,
            commit: "0a1b2c3",
            number: made.pullRequest,
            url: `https://github.com/example-org/storefront/pull/${made.pullRequest}`,
          },
        });
      if (made.merged !== undefined)
        write(made.merged - 500, {
          type: "output.accepted",
          payload: {
            visit: 1,
            attempt: 1,
            outputs: { result: "merged", commit: "0a1b2c3" },
          },
        });
      if (made.ended !== undefined)
        write(made.ended.at, {
          type: "step.committed",
          payload: {
            step: `task.${made.ended.status}`,
            status: made.ended.status,
            position: { stack: [], phase: { kind: "done" } },
          },
        });
    }
  } finally {
    await runtime.close();
  }
  const { a, b, c, d, e } = ids;
  if (!a || !b || !c || !d || !e) throw new Error("a task was not written");
  return { factory, ids: { a, b, c, d, e } };
}
