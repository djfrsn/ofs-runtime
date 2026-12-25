/**
 * Connects the improve loop (`src/improve`) to the runtime: the factory and the group of problems
 * are chosen, and one task is started at the stage that proposes (docs/improve.md). Not guarded
 * here: `human.ts` wraps `runImprove` and `dismissImprovement` with the human-only guard, and only
 * the CLI imports that module.
 */
import { TASK_ID_PATTERN } from "../exec/ids.js";
import type { Who } from "../exec/interventions.js";
import type { Store } from "../exec/store.js";
import { changeProposal } from "../improve/change-proposals.js";
import type { Pattern } from "../improve/patterns.js";
import {
  improveReport,
  type FactoryImproveReport,
  type ReportRequest,
} from "../improve/read.js";
import { ImproveError, dismissProposal } from "../improve/record-write.js";
import type { ProposalRecord } from "../improve/records.js";
import { changeStage } from "../load/xofs-read-only.js";
import type { RegisteredFactory } from "../registry/config.js";
import { chooseFactory, runtimeProcessAlive } from "./api.js";
import { startProposal } from "./propose.js";
import { taskNamed, type TaskSummary } from "./records.js";
import type { Runtime } from "./runtime.js";

export { ImproveError } from "../improve/record-write.js";

export interface ImproveOptions extends ReportRequest {
  /** Factory name, id or path. Default: chosen from the runtime's current directory. */
  factory?: string;
  /** The pattern to propose for (a candidate's id). Default: the first candidate without an open proposal. */
  pattern?: string;
  who: Who;
  onProgress?: (line: string) => void;
}

export type ImproveOutcome =
  | { kind: "none"; report: FactoryImproveReport; reason: string }
  | {
      kind: "task";
      report: FactoryImproveReport;
      pattern: Pattern;
      task: TaskSummary;
      /** Whether a runner is on to take the task; without one it waits. */
      runnerAlive: boolean;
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
    const [open] = report.openProposals[wanted] ?? [];
    if (open !== undefined)
      throw new ImproveError(
        `pattern ${wanted} has an open proposal already: ${open} (ofs improve show ${open} says where it stands)`,
      );
    return found;
  }
  const free = candidates.find((p) => !(p.id in report.openProposals));
  if (free) return free;
  if (candidates.length === 0)
    return `no candidate: no pattern has ${report.settings.minSignals} signals from ${report.settings.minTasks} tasks`;
  return `every candidate already has an open proposal (see: ofs improve list)`;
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

/** The request of the report, with a task named by its ticket key resolved in the factory's store. */
function requestOf(
  runtime: Runtime,
  entry: RegisteredFactory,
  options: ImproveOptions,
): ReportRequest {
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
  return request;
}

/**
 * Chooses a candidate and starts the task that proposes for it (`startProposal`). The task spends
 * the allowance: call it for a person only.
 */
export async function runImprove(
  runtime: Runtime,
  options: ImproveOptions,
): Promise<ImproveOutcome> {
  const entry = await chooseFactory(runtime, options.factory);
  const request = requestOf(runtime, entry, options);
  // The report reads the files a new task would read (414).
  const read = await runtime.source(entry, undefined, { withState: false });
  request.root = read.root;
  const report = await improveReport(runtime, entry, runtime.env, request);
  // Before the choice, which may refuse a pattern that is missing because signals were left out.
  if (options.onProgress) sayCandidates(report, options.onProgress);
  const chosen = pick(report, options.pattern);
  if (typeof chosen === "string")
    return { kind: "none", report, reason: chosen };

  const prepared = await runtime.prepare(entry, read);
  if (changeStage(prepared.effective) === undefined)
    throw new ImproveError(
      `${entry.name} has no stage that proposes a change (x-ofs.proposeChange): docs/improve.md, "The stage that proposes", has one to copy into factory.yaml`,
    );
  const { who } = options;
  const task = await startProposal(runtime, { entry, group: chosen, who });
  const runnerAlive = runtimeProcessAlive(runtime);
  return { kind: "task", report, pattern: chosen, task, runnerAlive };
}

/** The open gate of a proposal that is a task; throws when it waits for no answer. */
export function waitingGate(store: Store, id: string): string {
  const proposal = changeProposal(store, id);
  if (proposal === undefined)
    throw new ImproveError(`task ${id} is no proposal (see: ofs improve list)`);
  if (proposal.gateId === undefined)
    throw new ImproveError(
      proposal.state === "waiting"
        ? `the task of proposal ${id} waits at another gate: answer that first (ofs show ${id})`
        : `proposal ${id} is ${proposal.state}, not waiting; only a proposal that waits for an answer can be dismissed`,
    );
  return proposal.gateId;
}

/** Marks an open proposal of an older kind dismissed in its record. */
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
