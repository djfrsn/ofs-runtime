/**
 * Everything a recorded operation may be called and may say (docs/telemetry.md). A name, a feature
 * or a fact that is not in this file is not recorded, so no prompt, path, command or secret gets
 * into the store: a fact is a number, a yes or no, or one of the words listed here.
 */

/** The processes of the runtime whose memory is recorded: `ofs start`, and the control room's server. */
export const PROCESS_KINDS = ["runner", "control-room"] as const;
export type ProcessKind = (typeof PROCESS_KINDS)[number];

/** What an operation was done for. */
const FEATURES = [
  "workspace",
  "session",
  "task",
  "scheduling",
  "landing",
] as const;
export type Feature = (typeof FEATURES)[number];

/** What an operation can wait for. */
export const WAIT_CAUSES = ["lock", "slot", "retry"] as const;
export type WaitCause = (typeof WAIT_CAUSES)[number];

/** What a fact may be: a number, a yes or no, or one of these words. */
type FactRule = "number" | "boolean" | readonly string[];

interface OperationRule {
  /** What it is done for, unless the caller names another feature. */
  feature: Feature;
  /** All of its time is a wait for this. */
  waitsFor?: WaitCause;
  /** Its time is the factory's and not the runtime's: it runs what the factory asks for. */
  ofFactory?: true;
  facts?: Readonly<Record<string, FactRule>>;
}

/** The operations of the runtime that are recorded. */
const OPERATIONS = {
  /** The task's worktrees and its scratch folder are made, or found as they were. */
  "workspace.prepare": { feature: "workspace" },
  "git.fetch": { feature: "workspace" },
  /** One worktree of a task is added, or put right. */
  "git.worktree": { feature: "workspace" },
  /** The work of a stage is committed. */
  "git.commit": { feature: "workspace" },
  /** A git command waits for a lock file. */
  "lock.wait": { feature: "workspace", waitsFor: "lock" },
  /** The agent's process is started and its session opened, loaded or found open. */
  "session.start": { feature: "session" },
  /** The agent processes of a run are stopped. */
  "session.stop": { feature: "session" },
  /** What a turn is asked is put together. */
  "prompt.build": { feature: "session" },
  /** What came back in a turn is kept. */
  "turn.save": { feature: "session" },
  "stage.enter": { feature: "task" },
  /** What follows an accepted result: the commit, the evidence, the documents, the delivery. */
  "stage.leave": { feature: "task" },
  "edge.choose": { feature: "task" },
  /** The factory's command that says whether a gate opens (`openIf`). The log has no time of it. */
  "gate.command": { feature: "task", ofFactory: true },
  /** Any other step of a task, around the turn, the command or the check it runs. */
  "step.run": {
    feature: "task",
    facts: { phase: ["turn", "command", "checks", "gates", "wait", "done"] },
  },
  /** A step is written to the event log, and who follows the task is told. */
  "state.save": { feature: "task" },
  /** The factory a task runs under is read and put together. */
  "factory.load": { feature: "task" },
  /** One look of the runner at every factory. Only its totals are kept. */
  "scheduler.round": { feature: "scheduling" },
  "slot.wait": { feature: "scheduling", waitsFor: "slot" },
  /** From when a command stage was due to run again until it was run. */
  "command.retry": { feature: "scheduling", waitsFor: "retry" },
} as const satisfies Record<string, OperationRule>;

export type Operation = keyof typeof OPERATIONS;

export const ruleOf = (name: Operation): OperationRule => OPERATIONS[name];

/** Whether `name` is on the list. The types say so already, but not to a caller without them. */
export const isOperation = (name: string): name is Operation =>
  Object.hasOwn(OPERATIONS, name);

export const isFeature = (name: string): name is Feature =>
  FEATURES.some((one) => one === name);

type FactValue = string | number | boolean;
export type Facts = Record<string, FactValue>;

function fits(rule: FactRule, value: FactValue): boolean {
  if (rule === "number") return Number.isFinite(value);
  if (rule === "boolean") return value === true || value === false;
  return rule.some((word) => word === value);
}

/** The facts of `given` that the operation may say; undefined when none is left. */
export function allowedFacts(
  name: Operation,
  given: Readonly<Facts> = {},
): Facts | undefined {
  const rules = ruleOf(name).facts ?? {};
  const kept = Object.entries(given).filter(([fact, value]) => {
    const rule = Object.hasOwn(rules, fact) ? rules[fact] : undefined;
    return rule !== undefined && fits(rule, value);
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

/** How much an operation read or walked. */
export interface Size {
  rows?: number | undefined;
  bytes?: number | undefined;
  files?: number | undefined;
}

/** How an operation ended; `interrupted`: its process was gone before it did. */
export const SPAN_ENDS = ["ok", "failed", "cancelled", "interrupted"] as const;
export type SpanEnd = (typeof SPAN_ENDS)[number];

/** One recorded operation. */
export interface RecordedSpan {
  id: string;
  /** The operation this one ran inside. */
  parent?: string | undefined;
  /** Absent for work that is for no single task. */
  task?: string | undefined;
  factory?: string | undefined;
  /** Which process recorded it. */
  process: string;
  name: Operation;
  feature: Feature;
  /** Milliseconds since the epoch. */
  startedAt: number;
  /** Absent while it runs. */
  durationMs?: number | undefined;
  end?: SpanEnd | undefined;
  /** The part of `durationMs` that was a wait, and for what. */
  waitedMs?: number | undefined;
  waitedFor?: WaitCause | undefined;
  size?: Size | undefined;
  facts?: Facts | undefined;
}

/** The upper ends of the time buckets of an operation of which only totals are kept, in ms. */
const BUCKETS = [1, 5, 10, 50, 100, 500, 1000, 5000];

/** The bucket a time falls in, by its upper end; 0 for a time above them all. */
export const bucketOf = (ms: number): number =>
  BUCKETS.find((top) => ms <= top) ?? 0;
