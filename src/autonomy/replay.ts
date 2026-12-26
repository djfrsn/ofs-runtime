/**
 * `ofs autonomy replay`: what the policy as it is now would have said at the gates past tasks
 * opened. The facts come from the log as it stood before the gate, the diff from the commits the
 * log names, so the same log gives the same answer. Without a judge nothing is asked or written.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { syncedTarget } from "../deliver/state.js";
import type { EventOf, OfsEvent } from "../exec/events.js";
import { taskWorkspacePath } from "../exec/home.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import { ownChangeBase } from "../exec/task-base.js";
import { workLog } from "../exec/rounds.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { AgentDriver, RepoRef } from "../model/types.js";
import { checkoutFor, parseCheckoutKey } from "../registry/remote.js";
import { gitDiff, type TaskDiff } from "../review/diff.js";
import { judgeVotes } from "./judge.js";
import type { PolicyGate } from "./record.js";
import { stepsBeforeJudge } from "./steps.js";
import type {
  AutonomyDecision,
  AutonomyFact,
  AutonomyResult,
  AutonomyVote,
} from "./types.js";

export interface ReplayRow {
  taskId: string;
  gateId: string;
  stage: string;
  gate: string;
  /** `undecided`: steps 1 and 2 ask for no person, and the judge was not asked. */
  result: AutonomyResult | "undecided";
  /** Absent for `undecided`. */
  decided?: AutonomyDecision;
  facts: AutonomyFact[];
  /** The votes of `--judge`; absent when the judge was not asked. */
  votes?: AutonomyVote[];
}

/** Whom to ask in step 3 (`--judge`): turns on the machine's default adapter. */
interface ReplayJudge {
  driver: AgentDriver;
  harnessType: string | undefined;
}

export interface ReplayInput {
  store: Store;
  gates: readonly PolicyGate[];
  /** The machine's checkouts, for a task whose worktree is gone. */
  checkouts: Readonly<Record<string, string>>;
  judge?: ReplayJudge;
}

type Opened = EventOf<"gate.opened">;

/** One repository of the task: its recorded base, the head at the gate, and where to ask git. */
interface RepoAt {
  repository: string | null;
  base: string;
  head: string | undefined;
  folders: Array<string | undefined>;
}

/** The checkout this machine maps for a repository the log names. */
function mappedCheckout(
  checkouts: Readonly<Record<string, string>>,
  repository: string,
): string | undefined {
  const key = parseCheckoutKey(repository);
  if (key === undefined) return undefined;
  const ref: RepoRef = { owner: key.owner, name: key.name };
  if (key.forge !== undefined) ref.codeForge = key.forge;
  return checkoutFor(checkouts, ref);
}

/**
 * The repositories of the task as they were at the gate. The head is the one an assessment made
 * then recorded, else the one the stage ended at, which the log holds for a single repository.
 */
function reposAt(
  input: ReplayInput,
  task: TaskRecord,
  events: readonly OfsEvent[],
  opened: Opened,
): RepoAt[] {
  const before = workLog(events.slice(0, events.indexOf(opened)));
  const record = workspaceRecord(before);
  const folder = taskWorkspacePath(input.store.paths, task.id);
  const recorded = before
    .filter((e) => e.type === "autonomy.assessed")
    .find((e) => e.payload.gateId === opened.payload.gateId)?.payload.diff;
  const ended = before
    .filter((e) => e.type === "stage.ended")
    .findLast((e) => e.stage === opened.stage)?.payload.headCommit;
  const headOf = (repository: string | null): string | undefined =>
    recorded?.repos.find((r) => r.repository === repository)?.head ??
    ended ??
    undefined;
  if (record === undefined) return [];
  if (record.repos.length === 0)
    return record.baseCommit === null
      ? []
      : [
          {
            repository: null,
            base: record.baseCommit,
            head: headOf(null),
            folders: [folder],
          },
        ];
  return record.repos.map((r) => ({
    repository: r.repository,
    base: r.baseCommit,
    head: headOf(r.repository),
    folders: [
      join(folder, r.dir),
      mappedCheckout(input.checkouts, r.repository),
    ],
  }));
}

/** The task's diff as it was at the gate, computed from commits and never from a worktree's state. */
async function diffAt(
  repos: readonly RepoAt[],
  synced: string | undefined,
): Promise<TaskDiff> {
  if (repos.length === 0)
    return {
      available: false,
      reason: "the log names no git repository for the task",
      repos: [],
    };
  const out: TaskDiff["repos"] = [];
  for (const { repository, base: recorded, head, folders } of repos) {
    const name = repository ?? "the task's workspace";
    if (head === undefined)
      throw new Error(`the log holds no head commit of ${name} at the gate`);
    const dir = folders.find((f) => f !== undefined && existsSync(f));
    if (dir === undefined)
      throw new Error(
        `the worktree of ${name} is gone and no checkout is mapped for it`,
      );
    const base = await ownChangeBase(dir, recorded, synced, head);
    out.push({ repository, base, head, ...(await gitDiff(dir, base, head)) });
  }
  return { available: true, repos: out };
}

/** The log as it stood before the gate was decided. */
function beforeGate(
  events: readonly OfsEvent[],
  opened: Opened,
): readonly OfsEvent[] {
  const before = events.slice(0, events.indexOf(opened));
  const evaluated = before.findLastIndex(
    (e) =>
      e.type === "gate.evaluated" &&
      e.stage === opened.stage &&
      e.payload.gate === opened.payload.gate,
  );
  return evaluated < 0 ? before : before.slice(0, evaluated);
}

async function replayGate(
  input: ReplayInput,
  at: PolicyGate,
  task: TaskRecord,
  events: readonly OfsEvent[],
  opened: Opened,
): Promise<ReplayRow> {
  const { store, judge } = input;
  const before = beforeGate(events, opened);
  const look = await stepsBeforeJudge(at.policy, before, () =>
    diffAt(reposAt(input, task, events, opened), syncedTarget(workLog(before))),
  );
  const row = {
    taskId: task.id,
    gateId: opened.payload.gateId,
    stage: at.stage,
    gate: at.gate.name,
    facts: look.facts,
  };
  if (look.decided !== undefined)
    return { ...row, result: "person", decided: look.decided };
  // A judge turn in the log of a task that runs would read as a turn of the run.
  if (judge === undefined || !TERMINAL_STATUSES.includes(task.status))
    return { ...row, result: "undecided" };
  const { result, decided, votes } = await judgeVotes({
    store,
    driver: judge.driver,
    harnessType: judge.harnessType,
    taskId: task.id,
    request: task.request,
    policy: at.policy,
    look,
  });
  return { ...row, result, decided, votes };
}

/** One row per time a gate with a policy opened because its stage was done, in log order per task. */
export async function replayTasks(
  input: ReplayInput,
  tasks: readonly TaskRecord[],
): Promise<ReplayRow[]> {
  const rows: ReplayRow[] = [];
  for (const task of tasks) {
    const events = input.store.events(task.id);
    for (const opened of events) {
      if (opened.type !== "gate.opened" || opened.payload.mode !== "completion")
        continue;
      const at = input.gates.find(
        (g) => g.stage === opened.stage && g.gate.name === opened.payload.gate,
      );
      if (at !== undefined)
        rows.push(await replayGate(input, at, task, events, opened));
    }
  }
  return rows;
}
