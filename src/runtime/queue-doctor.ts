/**
 * What `ofs doctor` says about the queues of heavy commands: the limit of each queue this machine
 * declares, every queue a registered factory names and this machine does not (which gets the
 * documented default), and a slot held past the generous limit — reported, never taken away
 * (docs/execution.md, docs/config.md).
 */
import {
  factoryDefaults,
  gateSettings,
  runSettings,
  stageSettings,
  type Defaults,
} from "../exec/config.js";
import {
  DEFAULT_QUEUE,
  LONG_HOLD_MS,
  queueLimit,
  UNDECLARED_QUEUE_LIMIT,
  type QueueLimits,
} from "../exec/queue-types.js";
import { heavyCommandRules } from "../harness/queue-rules.js";
import type { EffectiveFactory, Scope, Stage } from "../model/types.js";
import type { MachineConfig } from "../registry/config.js";
import type { Runtime } from "./runtime.js";

/** One line of `ofs doctor`, as the command records it. */
export interface QueueCheck {
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

/** Every queue a factory names: on a check, on a command stage, on an `openIf`, on its agents. */
function factoryQueues(factory: EffectiveFactory): string[] {
  const found = new Set<string>(heavyCommandRules(factory).queues);
  const defaults = factoryDefaults(factory);
  const walk = (scope: Scope): void => {
    for (const stage of Object.values(scope.stages)) {
      for (const queue of stageQueues(stage, defaults)) found.add(queue);
      if (stage.kind === "scope") walk(stage.scope);
    }
  };
  if (factory.blueprint !== undefined) walk(factory.blueprint.root);
  return [...found];
}

/** The queues one stage names. A stage whose `x-ofs` cannot be read names none. */
function stageQueues(stage: Stage, defaults: Defaults): string[] {
  const found: string[] = [];
  try {
    for (const check of stageSettings(stage, defaults).checks) {
      if (check.queue !== undefined) found.push(check.queue);
    }
    const run = runSettings(stage);
    if (run?.queue !== undefined) found.push(run.queue);
    for (const gate of stage.gates) {
      const openIf = gateSettings(stage, gate).openIf;
      if (openIf?.queue !== undefined) found.push(openIf.queue);
    }
  } catch {
    // Unreadable `x-ofs` is reported by the factory's own check, with its message.
  }
  return found;
}

/** The queue lines of `ofs doctor`: the limits, the queues with no limit of their own, long holds. */
export async function queueChecks(
  runtime: Runtime,
  config: MachineConfig,
): Promise<QueueCheck[]> {
  const limits: QueueLimits = config.limits.queues;
  const declared = Object.entries(limits)
    .map(([name, limit]) => `${name}: ${limit}`)
    .join(", ");
  const out: QueueCheck[] = [
    {
      status: "ok",
      check: "queues",
      detail: `heavy commands at a time — ${declared === "" ? `none declared, so ${DEFAULT_QUEUE}: ${queueLimit(limits, DEFAULT_QUEUE)}` : declared}`,
    },
  ];
  const named = new Set<string>();
  for (const entry of config.factories) {
    const build = await runtime.prepare(entry).catch(() => undefined);
    if (build === undefined) continue;
    for (const queue of factoryQueues(build.effective)) {
      if (limits[queue] === undefined) named.add(queue);
    }
  }
  if (named.size > 0) {
    out.push({
      status: "warn",
      check: "queues",
      detail: `named by a factory and not declared here, so ${UNDECLARED_QUEUE_LIMIT} at a time: ${[...named].toSorted().join(", ")} (set limits.queues in config.yaml)`,
    });
  }
  const long = runtime.queue
    .rows()
    .filter(
      (row) =>
        row.state === "running" &&
        row.startedAt !== null &&
        Date.now() - row.startedAt >= LONG_HOLD_MS,
    );
  for (const row of long) {
    out.push({
      status: "warn",
      check: "queues",
      detail: `a slot of the ${row.queue} queue has been held for ${Math.round((Date.now() - (row.startedAt ?? 0)) / 3_600_000)} h by ${row.label} (process ${row.pid}); the runtime never takes a slot away`,
    });
  }
  return out;
}
