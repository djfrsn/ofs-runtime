/** The large case of the fixture: a factory with 500 tasks, and one task with 5,000 events. */
import { join } from "node:path";
import type { NewEvent } from "../../exec/events.js";
import { rootRunId } from "../../exec/ids.js";
import { registerFactory } from "../../registry/registry.js";
import { openRuntime } from "../../runtime/runtime.js";
import { bulkFactory } from "./files.js";
import { DAY, type FixtureManifest } from "./manifest.js";
import type { Clock, Script } from "./script.js";

/** 500 tasks in a third factory, and one task with 5,000 events (agent turns and permission decisions). */
export async function makeLarge(
  root: string,
  env: NodeJS.ProcessEnv,
  clock: Clock,
  script: Script,
  manifest: FixtureManifest,
): Promise<NonNullable<FixtureManifest["large"]>> {
  const dir = bulkFactory(join(root, "factories", "bulk-imports"));
  const entry = (await registerFactory(dir, { env })).factory;
  manifest.factories.bulk = { id: entry.id, name: entry.name };
  const runtime = openRuntime({
    env,
    driverFactory: script.driver,
    now: clock.now,
    // A lease that outlives the build: its heartbeat would otherwise read the fixture clock on a
    // wall-clock timer, and the times of the fixture would depend on how loaded the machine is.
    leaseTtlMs: DAY,
  });
  try {
    clock.at(-2, 6);
    const prepared = await runtime.prepare(entry);
    for (let i = 1; i <= 500; i += 1)
      prepared.executor.createTask(
        `Import batch ${String(i).padStart(3, "0")} of the product catalogue`,
      );
    const big = prepared.executor.createTask(
      "Re-import the whole catalogue (a long task)",
    );
    const store = prepared.store;
    const context = {
      runId: rootRunId(big.id),
      stage: "import",
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
    };
    let events = store.events(big.id).length;
    for (let i = 0; events < 5000; i += 1) {
      const batch: NewEvent[] = [];
      for (let j = 0; j < 50 && events + batch.length < 5000; j += 1) {
        const n = i * 50 + j;
        if (n % 2 === 0) {
          batch.push({
            type: "turn.completed",
            payload: {
              kind: "stage",
              sessionKey: `${big.id}/foreman`,
              attempt: 1,
              visit: 1,
              prompt: store.putText(
                `Import rows ${n * 100} to ${n * 100 + 99}.`,
              ),
              reply: store.putText(
                `Imported rows ${n * 100} to ${n * 100 + 99}.`,
              ),
              toolCalls: 1,
              usage: { costUsd: 0.0005, inputTokens: 50, outputTokens: 10 },
            },
          });
        } else {
          batch.push({
            type: "permission.decided",
            payload: {
              tool: "shell",
              toolKind: "execute",
              command: `import --batch ${n}`,
              decision: "allowed",
            },
          });
        }
      }
      store.append(big.id, batch, context);
      events += batch.length;
    }
    return {
      bigTask: big.id,
      bulkTasks: 501,
      bigTaskEvents: store.events(big.id).length,
    };
  } finally {
    await runtime.close();
  }
}
