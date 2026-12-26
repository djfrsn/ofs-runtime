/** Payloads of the events of a task's lifecycle: created, ended, retried,
 * reopened, resolved (`docs/events.md`). */
import type { TaskOnto } from "../../deliver/stack-types.js";
import type { Json } from "../../model/types.js";
import type { Actor } from "../actor.js";
import type {
  DelegatedFields,
  RiskTier,
  TaskCriteriaPayload,
  TaskIntervenedPayload,
  TaskResolvedPayload,
} from "../event-payloads.js";
import type {
  BranchChoice,
  NewBranch,
  StartAt,
} from "../branch-choice-types.js";
import type { FactorySourceRecord } from "../factory-source-types.js";
import type { Position } from "../position.js";
import type { StateDefinition } from "../task-states.js";

/** Who gave a command for a task, how, and the note left with it. */
interface GivenBy extends DelegatedFields {
  by: string;
  channel: string;
  interactive?: boolean;
  note?: string;
  actor?: Actor;
}

export interface TaskPayloadMap {
  // --- task lifecycle ------------------------------------------------------
  /** `risk`: docs/review.md. `factoryDigest`: decision 256, absent before 0.2.3. */
  "task.created": TaskCriteriaPayload & {
    request: string;
    entryStage?: string;
    risk?: RiskTier;
    /** The ticket key of the task (`ofs run --ticket`, `start_task`): docs/delivery.md. */
    ticket?: string;
    /** The task's friendly name (`ofs run --name`, `start_task`): a label (`task-name.ts`). */
    name?: string;
    /**
     * Where `name` came from: `given` by whoever started the task or by the item's title in its
     * work source, or `derived` from the request by the runtime (`derived-name.ts`). Absent
     * without a name, and in a log from before names were derived, where every name was given.
     */
    nameFrom?: "given" | "derived";
    /**
     * The name of the task's branch, decided when it is created (`src/exec/task-branch.ts`):
     * `ofs/<key>-<task id>` with a ticket key, `ofs/<task id>` without. Absent in a log written
     * by a version before the one that records it (the published 0.2.5 included), and such a
     * task is on `ofs/<task id>` whenever its workspace is first prepared, key or no key (404).
     */
    branch?: string;
    /**
     * The branch the task starts from and lands on (`ofs run --branch`, `start_task`'s `branch`),
     * else the one its factory declared when it was created; for a task on top of another, the
     * parent's. Absent: the default branch, or a log from before it was recorded.
     */
    targetBranch?: string;
    /**
     * The branch the task starts from, when it lands on another one (`ofs run --lands-in`), which
     * `targetBranch` then is. Absent: it starts from the branch it lands on.
     */
    startBranch?: string;
    /**
     * Set when a model is to choose the branch before the work begins (`ofs run --branch auto`):
     * `branch.chosen` says what came of it. Absent: nobody asks a model.
     */
    chooseBranch?: true;
    /**
     * The reasoning level this task asked for, per role (`ofs run --effort`, `start_task`'s
     * `effort`): it replaces the role's configured `reasoningLevel` for this task only
     * (docs/cli.md, `src/exec/effort.ts`).
     */
    effort?: Record<string, string>;
    /**
     * The task this one was started on top of (`ofs run --onto`, `start_task`'s `onto`), with
     * that task's branch as its own log records it: docs/delivery.md.
     */
    onto?: TaskOnto;
    /**
     * The task whose landed change caused what this one is to mend (`ofs run --caused-by`,
     * `ofs qa --fix`), and its landed commit when its log names one. That task's log has a
     * `qa.recorded` that names this one, written in the same transaction.
     */
    causedBy?: TaskCause;
    /** Where the task's branch starts, in place of its target's tip: a QA task's landed commit. */
    startAt?: StartAt;
    position: Position;
    factoryDigest?: string;
    /** The states the factory named then (`task-states.ts`); absent when it named none. */
    states?: StateDefinition[];
    /** Where the factory was read from (docs/execution.md, 414); absent before it was recorded. */
    factorySource?: FactorySourceRecord;
    harness?: { type: string; source: string; by?: string }; // the machine's choice, 772
    /** Who started the task; `actor` on any event: who caused it (`actor.ts`), absent in old logs. */
    actor?: Actor;
  };
  "task.completed": { result: Json };
  "task.failed": { reason: string; step: string };
  /** `interactive`: whether the command ran in an interactive terminal (absent when not known). */
  "task.cancelled": DelegatedFields & {
    reason: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  "task.retried": DelegatedFields & {
    by: string;
    channel: string;
    interactive?: boolean;
    previousFailure: string;
    note?: string;
    position: Position;
    actor?: Actor;
  };
  /**
   * `ofs pause` and `ofs stop <task>`: no step of the task starts until a `task.resumed`. The status
   * stays, and an end of the task ends the pause too.
   */
  "task.paused": GivenBy & {
    /** `pause`: the step that runs ends and is committed; `stop`: it was cut and is not. */
    how: "pause" | "stop";
    /** The step a runner had in hand, by its phase, and its stage; absent when none ran. */
    running?: { step: string; stage?: string };
  };
  /** `ofs resume` of a paused or stopped task: it goes on from where it is. */
  "task.resumed": GivenBy;
  /** `ofs reopen`: a new round of an ended task (`rounds.ts`); everything from `from` on runs again. */
  "task.reopened": DelegatedFields & {
    /** 2 for the first time a task is opened again. */
    round: number;
    from: string;
    reason: string;
    /** The check that failed and is the reason, by its name, with where to read of it. */
    check?: { name: string; url?: string };
    /** How the round before ended; its reason too when it failed. */
    ended: "completed" | "failed";
    previousFailure?: string;
    /** The stages that run again, `from` among them: what they gave before no longer stands. */
    again: string[];
    /**
     * Those of `again` that lead to `from`, which only a way back comes to: what they gave stands
     * until they run again, and their gates ask again. Absent when there are none.
     */
    stands?: string[];
    /**
     * The change had landed, so its branch is spent: the round works on this new one, from the
     * newest commit of the branch the task lands on. Absent: it goes on with the branch it has.
     */
    branch?: string;
    /** With `branch`: the branch the change landed on, when the log names it; else the default one. */
    target?: string;
    by: string;
    channel: string;
    interactive?: boolean;
    position: Position;
    actor?: Actor;
  };
  "task.resolved": TaskResolvedPayload;
  /**
   * `ofs rename`, or the title a model wrote for a task nobody named (`src/runtime/title.ts`): the
   * newest one says the name; without `name` it was taken away.
   */
  "task.renamed": {
    name?: string;
    /** Set when a model wrote the name: the adapter and the model it ran on. */
    writtenBy?: { adapter: string; model: string };
    /** `human` for a person, `runtime` for a title a model wrote, else `agent`. */
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  "task.intervened": TaskIntervenedPayload;
  /** Reserved: a human changing the position or outputs by hand. Not written by this version. */
  "task.override": {
    by: string;
    channel: string;
    text: string;
    change: Json;
    actor?: Actor;
  };
  "task.near_match": NearMatchFound | NearMatchRefused;
}

/** The events of a task started with `--branch auto` (`src/runtime/branch-choice.ts`). */
export interface BranchPayloadMap {
  /** Written before the runtime pushes a new branch, so that a run that is cut off finishes it. */
  "branch.making": NewBranch;
  /** Written once, before the workspace is prepared. */
  "branch.chosen": BranchChoice;
}

type Created = TaskPayloadMap["task.created"];

/** What `task.created` records of a task but what the executor alone knows: where it stands. */
export type TaskDescription = Pick<Created, "request"> & {
  [K in Exclude<
    keyof Created,
    "request" | "position" | "factoryDigest" | "states"
  >]?: Created[K] | undefined;
};

/** A finished task whose landed change caused a problem. */
export interface TaskCause {
  task: string;
  commit?: string;
}

/** One file in which a task's change and a commit's differ. A line starts with its `+` or `-`. */
export interface NearMatchFile {
  path: string;
  /** The task's repository the file is in, when it is not the commit's. */
  repo?: string;
  /** Set for a file only one of the two changes has: a binary one is then listed without lines. */
  only?: "task" | "target";
  /** How many lines only the task's change has, and the first of them. */
  taskLines: number;
  onlyTask: string[];
  /** How many lines only the commit's change has, and the first of them. */
  targetLines: number;
  onlyTarget: string[];
}

/**
 * The runner found a commit of the target that holds most of a failed or cancelled task's change
 * (`src/runtime/near-match.ts`, docs/cli.md "A near match"). It resolves nothing: a person answers.
 */
export interface NearMatchFound {
  kind: "found";
  /** The repository of the commit, as `workspace.prepared` names it. */
  repo: string;
  /** The target branch the commit is on; absent in a log from before it was recorded. */
  branch?: string;
  /** Full commit id. */
  commit: string;
  title: string;
  /** Its committer date, ISO 8601. */
  committedAt: string;
  /** Of the `total` lines the task added or removed, how many the commit adds or removes too. */
  matching: number;
  total: number;
  /** The files that differ: the first of `filesTotal`. */
  files: NearMatchFile[];
  filesTotal: number;
}

/** A person or a delegate said that a commit is not the task's work (`ofs resolve --refuse`). */
export interface NearMatchRefused extends DelegatedFields {
  kind: "refused";
  repo: string;
  commit: string;
  note?: string;
  by: string;
  channel: string;
  interactive?: boolean;
  actor?: Actor;
}
