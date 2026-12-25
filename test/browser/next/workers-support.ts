/**
 * A factory of its own beside the fixture's, for the Workers page: three workers that took turns in
 * three tasks, written through the runtime's own store. What each turn cost stands beside it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rootRunId } from "../../../src/exec/ids.js";
import { registerFactory } from "../../../src/registry/registry.js";
import { openRuntime } from "../../../src/runtime/runtime.js";
import { bulkFactory } from "../../../src/ui/fixture/files.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/manifest.js";
import type { Setup } from "../helpers.js";

const WORKERS = ["implementer", "reviewer", "reporter"];

/** The turns of each task, the reporter's last: the first task cost $10 altogether. */
const TASKS: readonly (readonly [worker: string, costUsd: number])[][] = [
  [
    ["implementer", 7],
    ["reviewer", 1.8],
    ["implementer", 1],
    ["reporter", 0.2],
  ],
  [
    ["implementer", 1],
    ["reviewer", 0.2],
    ["reporter", 0.2],
  ],
  [
    ["implementer", 3],
    ["reporter", 0.2],
  ],
];

/** Writes the factory and its tasks into the home that is served; answers the factory's id. */
export async function writeWorkersHome(
  served: Pick<Setup, "dir" | "env">,
): Promise<string> {
  const dir = bulkFactory(join(served.dir, "factories", "worker-turns"));
  for (const worker of WORKERS) {
    mkdirSync(join(dir, "workers", worker), { recursive: true });
    writeFileSync(
      join(dir, "workers", worker, "worker.md"),
      `---\ndescription: The ${worker}\n---\nYou do your part.\n`,
    );
  }
  let at = FIXTURE_NOW - 86_400_000;
  const runtime = openRuntime({ env: served.env, now: () => at });
  try {
    const entry = (await registerFactory(dir, { env: served.env })).factory;
    const { executor, store } = await runtime.prepare(entry);
    for (const [n, turns] of TASKS.entries()) {
      const task = executor.createTask(`Import batch ${n + 1}`);
      const from = { runId: rootRunId(task.id), stage: "import" };
      for (const [worker, costUsd] of turns) {
        at += 1000;
        store.append(
          task.id,
          [
            {
              type: "turn.completed",
              payload: {
                kind: "stage",
                sessionKey: `${task.id}/${worker}`,
                attempt: 1,
                visit: 1,
                prompt: store.putText("Do the work."),
                reply: store.putText("Done."),
                toolCalls: 1,
                usage: { costUsd },
              },
            },
          ],
          { ...from, worker, adapter: "claude-code", model: "made-up-large" },
        );
      }
      store.append(
        task.id,
        [
          {
            type: "step.committed",
            payload: {
              step: "task.completed",
              status: "completed",
              position: { stack: [], phase: { kind: "done" } },
            },
          },
        ],
        { ...from, worker: "foreman" },
      );
    }
    return entry.id;
  } finally {
    await runtime.close();
  }
}
