/**
 * Connects the improve loop (`src/improve`) to the runtime assembly: the factory is chosen as
 * every other command chooses it, the session runs on the factory's adapters and permission
 * policy with its own in-memory session table. Not guarded here: `human.ts` wraps `runImprove`
 * and `dismissImprovement` with the human-only guard, and only the CLI imports that module.
 */
import { MemorySessionTable } from "../harness/session-table.js";
import {
  improveReport,
  type FactoryImproveReport,
  type ReportRequest,
} from "../improve/read.js";
import { propose, type ProposeInput } from "../improve/propose.js";
import { ImproveError, dismissProposal } from "../improve/record-write.js";
import type { ProposalRecord } from "../improve/records.js";
import { IMPROVE_SYSTEM_PROMPT } from "../improve/prompt.js";
import type { Pattern } from "../improve/patterns.js";
import { improveSettings } from "../improve/settings.js";
import { TASK_ID_PATTERN } from "../exec/ids.js";
import { validateFactory } from "../load/index.js";
import type { EffectiveWorker } from "../model/types.js";
import { componentSourceOptions } from "../registry/config.js";
import { chooseFactory } from "./api.js";
import { taskNamed } from "./records.js";
import type { Runtime } from "./runtime.js";

export { ImproveError } from "../improve/record-write.js";

export interface ImproveOptions extends ReportRequest {
  /** Factory name, id or path. Default: chosen from the runtime's current directory. */
  factory?: string;
  /** The pattern to propose for (a candidate's id). Default: the first candidate without an open proposal. */
  pattern?: string;
  who: { by: string; channel: string; interactive: boolean };
  onProgress?: (line: string) => void;
}

export type ImproveOutcome =
  | { kind: "none"; report: FactoryImproveReport; reason: string }
  | {
      kind: "proposal";
      report: FactoryImproveReport;
      pattern: Pattern;
      record: ProposalRecord;
    };

function pick(
  report: FactoryImproveReport,
  wanted: string | undefined,
): Pattern | string {
  const candidates = report.patterns.filter((p) => p.candidate);
  if (wanted !== undefined) {
    const found = report.patterns.find((p) => p.id === wanted);
    if (!found)
      throw new ImproveError(
        `no pattern ${wanted} in the report of ${report.factory.name} (see: ofs improve --report)`,
      );
    if (!found.candidate) {
      throw new ImproveError(
        `pattern ${wanted} is not a candidate: ${found.count} signals from ${found.taskCount} tasks, needs ${report.settings.minSignals} from ${report.settings.minTasks}; for a problem you saw in one task, use --task <id>`,
      );
    }
    return found;
  }
  const free = candidates.find((p) => !(p.id in report.openProposals));
  if (free) return free;
  if (candidates.length === 0)
    return `no candidate: no pattern has ${report.settings.minSignals} signals from ${report.settings.minTasks} tasks`;
  return `every candidate already has an open proposal (see: ofs improve list); name one with --pattern to propose again`;
}

/** Says what there is to choose from, and what was left out of it. */
function sayCandidates(
  report: FactoryImproveReport,
  say: (line: string) => void,
): void {
  if (report.pluginProblem !== undefined) say(`note: ${report.pluginProblem}`);
  const candidates = report.patterns.filter((p) => p.candidate);
  if (candidates.length > 0) say(`candidates of ${report.factory.name}:`);
  for (const c of candidates) {
    const open = report.openProposals[c.id];
    say(
      `  ${c.id}  ${c.count} signals, ${c.taskCount} tasks  ${c.label}${open ? `  (open proposal ${open.join(", ")})` : ""}`,
    );
  }
}

/** Chooses a candidate and runs one proposal session. Spends the allowance: call it for a person only. */
export async function runImprove(
  runtime: Runtime,
  options: ImproveOptions,
): Promise<ImproveOutcome> {
  const entry = await chooseFactory(runtime, options.factory);
  const request: ReportRequest = {};
  if (options.since !== undefined) request.since = options.since;
  // `task` is a task id or a ticket key only one task of this factory carries (403); the
  // factory is known only here, so a key is resolved in its store. A task id needs no lookup.
  if (options.task !== undefined) {
    request.task = TASK_ID_PATTERN.test(options.task)
      ? options.task
      : taskNamed(
          runtime.store(entry),
          options.task,
          `${entry.name} (${entry.id})`,
        ).id;
  }
  if (options.includeUnvalidated) request.includeUnvalidated = true;
  // The report and the worker read the same files: the source a new task would read (414).
  const read = await runtime.source(entry, undefined, { withState: false });
  request.root = read.root;
  const report = await improveReport(runtime, entry, runtime.env, request);
  // Before the choice, which may refuse a pattern that is missing because signals were left out.
  if (options.onProgress) sayCandidates(report, options.onProgress);
  const chosen = pick(report, options.pattern);
  if (typeof chosen === "string")
    return { kind: "none", report, reason: chosen };

  const prepared = await runtime.prepare(entry, read);
  const createDriver = prepared.createDriver;
  if (!createDriver)
    throw new Error(`factory ${entry.name} has no driver factory`);
  const settings = improveSettings(prepared.effective.ext);
  const workerId = settings.worker ?? prepared.effective.foreman;
  const base = prepared.effective.workers[workerId];
  if (!base)
    throw new ImproveError(
      `x-ofs.improve.worker names ${workerId}, which is not a worker of ${entry.name}`,
    );
  // The worker's harness (after the machine's role mapping), nothing else: no tools of its own,
  // no secrets, no hooks, the improve prompt.
  const worker: EffectiveWorker = {
    id: "improve",
    local: false,
    role: "custom",
    prompt: IMPROVE_SYSTEM_PROMPT,
    harness: base.harness,
    secrets: [],
    mcpServers: {},
    requiredRepos: [],
    hooks: [],
    ext: {},
  };
  const config = runtime.config();
  const driver = createDriver(new MemorySessionTable());
  try {
    const input: ProposeInput = {
      entry,
      stateDir: runtime.store(entry).paths.dir,
      pattern: chosen,
      driver,
      worker,
      workerId,
      maxTurns: settings.maxTurns,
      validate: (root) =>
        validateFactory(root, {
          defaultHarnessType: config.defaultHarness,
          ...componentSourceOptions(config, runtime.env),
        }),
      who: options.who,
      now: () => new Date(runtime.store(entry).now()),
    };
    if (options.onProgress) input.onProgress = options.onProgress;
    const record = await propose(input);
    return { kind: "proposal", report, pattern: chosen, record };
  } finally {
    await driver.close();
  }
}

/** Marks an open proposal of the chosen factory dismissed. */
export async function dismissImprovement(
  runtime: Runtime,
  id: string,
  options: { factory?: string; by: string; reason?: string },
): Promise<ProposalRecord> {
  const entry = await chooseFactory(runtime, options.factory);
  const who: Parameters<typeof dismissProposal>[2] = {
    by: options.by,
    at: new Date(runtime.store(entry).now()).toISOString(),
  };
  if (options.reason !== undefined) who.reason = options.reason;
  return dismissProposal(runtime.store(entry).paths.dir, id, who);
}
