import { createHash } from "node:crypto";
import { availableParallelism, freemem, loadavg, totalmem } from "node:os";
import type { EffectiveFactory } from "../model/types.js";
import { packageVersion } from "../runtime/version.js";
import type { BenchSuite, BenchTask } from "./suite.js";
import type { ExamFile } from "./trial-exam.js";
import type { TrialSetup } from "./trial-setup.js";

/** What the record of a benchmark trial says about how it was run: it cannot be added later. */

/** What a trial ran: a digest of each file set that decided it, and the runtime's version. */
interface TrialVersions {
  /** sha256 of the suite's manifest. */
  suite: string;
  /** sha256 of the task's file and of its exam files. */
  task: string;
  /** The digest of the factory as declared, before the configuration's overrides (docs/execution.md). */
  factory: string;
  runtime: string;
}

interface TrialLimits {
  /** How long the agent may work. */
  agentSeconds: number;
  /** The time limit of each check, by its name. */
  checkSeconds: Record<string, number>;
}

/** How loaded the machine was at one moment. */
interface MachineLoad {
  at: string;
  /** The load average over 1, 5 and 15 minutes; zeros on Windows, which has none. */
  loadAverage: number[];
  freeMemoryBytes: number;
}

interface TrialMachine {
  platform: string;
  processors: number;
  memoryBytes: number;
  /** When the trial began, and when its agent had ended (absent when none started). */
  before: MachineLoad;
  after?: MachineLoad;
}

/** One model the trial's turns ran on. */
export interface TrialModel {
  worker: string;
  harness: string;
  /** The model the configuration names. */
  asked: string;
  /** The model the adapter says it ran; absent when it does not say. */
  answered?: string;
}

/** How the agent was kept from the exam and the repository's later history on this machine. */
export type TrialIsolation =
  /** Its processes ran where those folders are not there. */
  | { kind: "sandbox" }
  /** Only the permission policy refused them, to an agent that asks. */
  | { kind: "policy"; why: string };

/** How the change was graded. */
interface TrialExam {
  /** The factory's setup in the copy the change was graded in. */
  setup?: TrialSetup;
  /** Files of the exam the change touched: the exam's own version was used. */
  touched?: string[];
  /** Why no check ran. */
  notRun?: string;
}

/** Where the trial's files are, in the folder of the run's report. */
interface TrialFiles {
  folder: string;
  /** The agent's change, a patch for each repository; empty files where it changed nothing. */
  patches: string[];
  conversation: string;
  examOutput: string;
}

/** The part of a trial's record that says how it was run. A trial that was filtered out has none. */
export interface TrialFacts {
  versions?: TrialVersions;
  limits?: TrialLimits;
  machine?: TrialMachine;
  /** What the turns ran on; for a trial without a turn, what it would have asked for. */
  models?: TrialModel[];
  isolation?: TrialIsolation;
  /** The factory's setup in the agent's copy, before the agent started; not in `durationMs`. */
  setup?: TrialSetup;
  exam?: TrialExam;
  /** The agent was stopped at the time limit: the trial is a `fail`. */
  timedOut?: true;
  /** Pages of the task's own repositories the agent opened on the web. It is not failed for it. */
  ownPages?: string[];
  files?: TrialFiles;
}

/** The models a trial asks for: of the worker the suite names, else of every worker. */
export function askedModels(
  factory: Pick<EffectiveFactory, "workers">,
  { target }: Pick<BenchSuite, "target">,
): TrialModel[] {
  return Object.values(factory.workers)
    .filter((w) => target.kind !== "worker" || w.id === target.worker)
    .map(({ id, harness }) => ({
      worker: id,
      harness: harness.type,
      asked: harness.model,
    }));
}

export function machineLoad(): MachineLoad {
  return {
    at: new Date().toISOString(),
    loadAverage: loadavg(),
    freeMemoryBytes: freemem(),
  };
}

/** The version of a task: sha256 of its file and of its exam files. */
export function taskVersion(
  task: Pick<BenchTask, "version">,
  exam: readonly ExamFile[],
): string {
  const hash = createHash("sha256").update(task.version);
  for (const { path, mode, data } of exam)
    hash.update(`\n${path}\n${mode}\n${data.length}\n`).update(data);
  return hash.digest("hex");
}

/** What is known of a trial before anything of it runs. */
export function trialFacts(about: {
  suite: Pick<BenchSuite, "version" | "timeLimitSeconds">;
  task: Pick<BenchTask, "version" | "checks">;
  exam: readonly ExamFile[];
  factoryDigest: string;
}): Required<Pick<TrialFacts, "versions" | "limits" | "machine">> {
  const { suite, task, exam } = about;
  return {
    versions: {
      suite: suite.version,
      task: taskVersion(task, exam),
      factory: about.factoryDigest,
      runtime: packageVersion(),
    },
    limits: {
      agentSeconds: suite.timeLimitSeconds,
      checkSeconds: Object.fromEntries(
        task.checks.map((c) => [c.name, c.timeoutSeconds]),
      ),
    },
    machine: {
      platform: `${process.platform} ${process.arch}`,
      processors: availableParallelism(),
      memoryBytes: totalmem(),
      before: machineLoad(),
    },
  };
}
