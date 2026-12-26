/**
 * The machine's roles for a task nobody attends (docs/execution.md, "An agent for attended work
 * only"): an agent whose sign-in is for attended work is passed over, and the first of the role's
 * `candidates` that may do the work takes its place.
 */
import type { AttendedRule, Passing } from "../exec/attended.js";
import type { AdapterConfig } from "../harness/adapters.js";
import { attendedOnly } from "../harness/attended.js";
import { firesItself, readAutomations } from "../load/poll.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
} from "../model/types.js";
import type { RoleMapping } from "../registry/config.js";
import {
  mappedHarness,
  roleAdapters,
  roleToWrite,
  workerRole,
} from "./roles.js";
type Workers = Pick<EffectiveFactory, "workers">;

/** The factory as its files resolve, before any role, and what this machine makes of it. */
interface AttendedAsk<Factory extends Workers = Workers> {
  validated: Factory;
  roles: Readonly<Record<string, RoleMapping>>;
  adapters: Record<string, AdapterConfig>;
  /** The environment the agents are started from. */
  env: NodeJS.ProcessEnv;
}

/** The workers for a task nobody attends, and what was passed over for them. */
interface UnattendedWorkers extends AttendedRule {
  workers: Record<string, EffectiveWorker>;
  /** By worker id; a worker whose first agent may do the work has no entry. */
  passing: Record<string, Passing>;
}

function adviceFor({
  validated,
  adapters,
}: Pick<AttendedAsk, "validated" | "adapters">): AttendedRule["advice"] {
  return (workerId, { harness, model }) => {
    const worker = validated.workers[workerId];
    const role = worker === undefined ? undefined : workerRole(worker);
    const add =
      role === undefined
        ? `Give worker ${workerId} a role (\`x-role\`) and name another agent for that role`
        : "Name another agent for the role";
    const keys = adapters[harness]?.ways?.attendedUnlessKey ?? [];
    return `${add} under \`candidates\` in the machine config ($OFS_HOME/config.yaml): \`roles.${role === undefined ? "<role>" : roleToWrite(role)}: { adapter: ${harness}, model: ${model || "<model>"}, candidates: [{ adapter: <adapter>, model: <model> }] }\`. Or give ${harness} an API key to work with (${keys.join(" or ")}; docs/harness.md, "Google's terms").`;
  };
}

/** Who is passed over for a worker whose own agent may not do the work, and who takes it. */
function passFor(
  worker: EffectiveWorker,
  roles: AttendedAsk["roles"],
  mayRun: AttendedRule["mayRun"],
) {
  const role = workerRole(worker);
  const mapping = role === undefined ? undefined : roles[role];
  const candidates = mapping?.candidates ?? [];
  const at = candidates.findIndex(({ adapter }) => mayRun(adapter));
  const before = at === -1 ? candidates : candidates.slice(0, at);
  const { type, model } = worker.harness;
  const passing: Passing = {
    passed: [
      { harness: type, model },
      ...before.map((c) => ({ harness: c.adapter, model: c.model })),
    ],
  };
  if (role !== undefined) passing.role = role;
  const taker = candidates[at];
  if (taker !== undefined)
    passing.takes = { harness: taker.adapter, model: taker.model };
  return { passing, taker };
}

/**
 * The workers under the machine's roles for a task nobody attends. A worker for which no other
 * agent is named keeps its own, which the rule then refuses. Undefined where no turn can reach
 * such an agent: nothing is different there. `mapped` is the factory with the roles applied, and
 * `also` one more adapter its turns may run on.
 */
export function unattendedWorkers(
  ask: AttendedAsk,
  mapped: Workers,
  also?: string,
): UnattendedWorkers | undefined {
  const { validated, roles, adapters, env } = ask;
  const reached = new Set([
    ...Object.values(mapped.workers).map(({ harness }) => harness.type),
    ...roleAdapters(roles),
    ...(also === undefined ? [] : [also]),
  ]);
  const limited = new Set(
    [...reached].filter((type) => attendedOnly(adapters[type], env)),
  );
  if (limited.size === 0) return undefined;
  const mayRun = (harness: string) => !limited.has(harness);
  const workers = { ...mapped.workers };
  const passingOf: Record<string, Passing> = {};
  for (const [id, worker] of Object.entries(mapped.workers)) {
    if (mayRun(worker.harness.type)) continue;
    const { passing, taker } = passFor(worker, roles, mayRun);
    passingOf[id] = passing;
    if (taker === undefined) continue;
    // The level comes from the factory's file, never from the agent that was passed over.
    const declared = validated.workers[id] ?? worker;
    workers[id] = {
      ...worker,
      harness: mappedHarness(declared, taker, adapters),
    };
  }
  return { workers, passing: passingOf, mayRun, advice: adviceFor(ask) };
}

/**
 * `harness/attended-only`: a worker with no agent for the tasks that the factory's automations
 * start by themselves. A warning, because the tasks a person starts run.
 */
export function attendedDiagnostics(
  ask: AttendedAsk<EffectiveFactory>,
  mapped: Workers,
): Diagnostic[] {
  const { polls, tasks } = readAutomations(ask.validated.loaded.automations);
  const on = [...polls, ...tasks]
    .filter(firesItself)
    .map(({ automation }) => automation)
    .toSorted((a, b) => a.localeCompare(b));
  if (on.length === 0) return [];
  const unattended = unattendedWorkers(ask, mapped);
  if (unattended === undefined) return [];
  return Object.entries(unattended.passing).flatMap(([id, passing]) => {
    const [first] = passing.passed;
    if (first === undefined || passing.takes !== undefined) return [];
    const found: Diagnostic = {
      code: "harness/attended-only",
      severity: "warning",
      message: `Worker \`${id}\` runs on \`${first.harness}\`, which may only work where a person asked for the work, and no other agent is named for it: a task that an automation starts by itself (${on.join(", ")}) waits before this worker's first turn. ${unattended.advice(id, first)}`,
    };
    if (mapped.workers[id]?.local === true)
      found.file = `workers/${id}/worker.md`;
    return [found];
  });
}
