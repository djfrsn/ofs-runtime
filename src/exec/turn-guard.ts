/**
 * The guard by result of a turn that may not change files (285, docs/execution.md). An
 * agent can change files without asking the runtime (an adapter that sends no permission request,
 * a command the policy allowed), so the permission rules of the turn's kind are not enough: the
 * runtime also records the task's git worktrees before such a turn and compares them after it. A
 * change is logged with its patch (`turn.changes_undone`) and then undone, so it is never committed
 * as the next stage's work.
 *
 * The state before the turn is carried by `turn.started`, which is written in its own transaction
 * before the turn starts. When the runtime stops after the turn changed a worktree and before it
 * was put back, the next turn of the task finds that `turn.started` without a `turn.completed`
 * after it, and puts the worktrees back first (`interrupted: true`).
 */
import { turnAccess } from "../harness/permissions-turn.js";
import type { TurnKind } from "../model/types.js";
import type { StageSettings } from "./config.js";
import { newEvent, type EventContext } from "./events.js";
import type { Store } from "./store.js";
import { isSmallTurn } from "./title-log.js";
import type {
  TreeChange,
  TreeSnapshot,
  TurnChangesUndonePayload,
} from "./turn-guard-types.js";
import type { WorkspaceProvider, WorkspaceRequest } from "./workspace.js";

/** What the guard needs of the executor for one task. */
export interface TurnGuardContext {
  store: Store;
  provider: WorkspaceProvider;
  /** The task's workspace request, as `commit` gets it. */
  workspace: WorkspaceRequest;
}

/** The turn being guarded, as `turn.started` names it. */
export interface GuardedTurn {
  kind: TurnKind;
  review?: boolean | undefined;
  deliver?: boolean | undefined;
  readOnly?: boolean | undefined;
  sessionKey: string;
  attempt: number;
  visit?: number | undefined;
}

/**
 * Whether a turn may not change the task's worktrees: an edge or gate turn, or the turn of a
 * review stage, of a delivering stage or of a read-only stage (a judge's turn never comes through
 * the executor).
 */
function guardsTurn(
  turn: Pick<GuardedTurn, "kind" | "review" | "deliver" | "readOnly">,
): boolean {
  return turnAccess(turn) !== "full";
}

/**
 * An edge or gate turn's answer: refused when the guard undid the turn's changes, so it is asked
 * again (286); else what `parse` reads.
 */
export function unlessUndone<T>(
  undone: string | undefined,
  parse: () => T,
): T | { ok: false; error: string } {
  return undone !== undefined ? { ok: false, error: undone } : parse();
}

/**
 * Before any turn of the task: puts back what a guarded turn that never completed left. Then, for
 * a guarded turn, the state of the worktrees (undefined when the turn is not guarded or the
 * workspace has no git worktrees).
 */
export async function guardBefore(
  g: TurnGuardContext,
  turn: GuardedTurn,
): Promise<TreeSnapshot[] | undefined> {
  await recoverInterrupted(g);
  if (!guardsTurn(turn) || !g.provider.snapshot) return undefined;
  const trees = await g.provider.snapshot(g.workspace);
  return trees.length > 0 ? trees : undefined;
}

/**
 * After a guarded turn (also one that failed): when it changed a worktree, logs the change and
 * puts the worktrees back. Returns what the agent is told, or undefined when nothing changed.
 */
export async function guardAfter(
  g: TurnGuardContext,
  turn: GuardedTurn,
  before: readonly TreeSnapshot[],
  ctx: EventContext,
): Promise<string | undefined> {
  if (!g.provider.changes) return undefined;
  const changes = await g.provider.changes(g.workspace, before);
  if (changes.length === 0) return undefined;
  await undo(g, { turn, before, changes, ctx, interrupted: false });
  return undoneMessage(turn, changes);
}

/** A guarded turn's `turn.started` that no `turn.completed` follows: its worktrees are put back. */
async function recoverInterrupted(g: TurnGuardContext): Promise<void> {
  const { store } = g;
  const taskId = g.workspace.taskId;
  const started = store.lastSeqOf(taskId, "turn.started");
  if (started === 0) return;
  // A small model's turn is none of the task's own, so it says nothing about them.
  const completed = store
    .eventsOf(taskId, ["turn.completed"])
    .findLast(({ payload }) => !isSmallTurn(payload.kind));
  if (completed !== undefined && completed.seq > started) return;
  const event = store.eventsOf(taskId, ["turn.started"]).at(-1);
  const before = event?.payload.trees;
  if (event === undefined || before === undefined || !g.provider.changes)
    return;
  const changes = await g.provider.changes(g.workspace, before);
  if (changes.length === 0) return;
  const ctx: EventContext = { runId: event.runId };
  for (const key of ["stage", "worker", "adapter", "model"] as const) {
    const value = event[key];
    if (value !== undefined) ctx[key] = value;
  }
  await undo(g, {
    // Of the turns of kind `stage`, only a review stage's, a delivering stage's and a read-only
    // stage's are guarded, and `turn.started` says which this was.
    turn: {
      ...event.payload,
      review:
        event.payload.kind === "stage" &&
        event.payload.deliver !== true &&
        event.payload.readOnly !== true,
    },
    before,
    changes,
    ctx,
    interrupted: true,
  });
}

interface Undo {
  turn: GuardedTurn;
  before: readonly TreeSnapshot[];
  changes: TreeChange[];
  ctx: EventContext;
  interrupted: boolean;
}

/** Logs the change with its patches (its own transaction, before anything is undone), then puts the worktrees back. */
async function undo(g: TurnGuardContext, u: Undo): Promise<void> {
  const payload: TurnChangesUndonePayload = {
    kind: u.turn.kind,
    review: u.turn.review === true,
    sessionKey: u.turn.sessionKey,
    attempt: u.turn.attempt,
    interrupted: u.interrupted,
    trees: u.changes.map(({ patch, ...change }) => ({
      ...change,
      patch: g.store.putText(patch, { blob: true }),
    })),
  };
  if (u.turn.visit !== undefined) payload.visit = u.turn.visit;
  if (u.turn.deliver === true) payload.deliver = true;
  if (u.turn.readOnly === true) payload.readOnly = true;
  g.store.append(
    g.workspace.taskId,
    [newEvent("turn.changes_undone", payload)],
    u.ctx,
  );
  await g.provider.restore?.(g.workspace, u.before);
}

const WHY = {
  edge: "a turn that picks the next stage does not change files",
  gate: "a turn that decides a gate does not change files",
  judge: "a judge's turn does not change files",
  title: "a turn that writes a task's title does not change files",
  branch: "a turn that chooses a task's branch does not change files",
  sort: "a turn that sorts complaints does not change files",
  stage: "a review stage's turn does not change files",
} satisfies Record<TurnKind, string>;

/** The same, for the turn of a delivering stage: it writes the description and nothing else. */
const DELIVER_WHY = "a delivering stage's turn does not change files";

/** The same, for a stage its factory declared read-only (`x-ofs.readOnly`). */
const READ_ONLY_WHY = "a read-only stage's turn does not change files";

/** The reason a review stage's result is rejected when its turn's changes were undone. */
function reviewUndoneReason(undone: string): string {
  return `The review was not accepted: ${undone}. Do not change files in a review: report what should change as findings.`;
}

/**
 * The reason a delivering stage's result is rejected when its turn's changes were undone: what is
 * delivered has to be what was reviewed, so the turn only writes the stage's outputs.
 */
function deliverUndoneReason(undone: string): string {
  return `The delivery was not accepted: ${undone}. A delivering stage's turn only writes the outputs of the pull request: the commit that is pushed is the one the review saw, so make no change here. If the change needs more work, say so and let the task go back to the stage that makes it.`;
}

/**
 * The reason a read-only stage's result is rejected when its turn's changes were undone: such a
 * stage writes its outputs — a plan, an answer — and a later stage makes the change.
 */
function readOnlyUndoneReason(undone: string): string {
  return `The result was not accepted: ${undone}. This stage is declared read-only (x-ofs.readOnly): write what should change into your outputs, and the stage that follows makes the change.`;
}

/**
 * The reason a stage's result is rejected when the guard undid what its turn changed: which of the
 * three kinds of stage whose turn may not change files this was.
 */
export function stageUndoneReason(
  stage: Pick<StageSettings, "deliver" | "readOnly">,
  undone: string,
): string {
  if (stage.deliver !== undefined) return deliverUndoneReason(undone);
  return stage.readOnly === true
    ? readOnlyUndoneReason(undone)
    : reviewUndoneReason(undone);
}

/**
 * What the agent is told, as the reason of a rejected answer (no final full stop): what it changed,
 * why it may not, and that it was undone.
 */
function undoneMessage(turn: GuardedTurn, changes: TreeChange[]): string {
  const files = changes.flatMap((c) => c.files);
  const count = changes.reduce((n, c) => n + c.fileCount, 0);
  const moved = changes.some(
    (c) => c.headAfter !== c.headBefore || c.branchAfter !== c.branchBefore,
  );
  const listed = files.slice(0, 10).join(", ");
  const more = count > 10 ? ` and ${count - 10} more` : "";
  const what = [
    count > 0 ? `${count} file(s) (${listed}${more})` : undefined,
    moved ? "the commit or branch of the worktree" : undefined,
  ]
    .filter((s) => s !== undefined)
    .join(" and ");
  return `your turn changed ${what || "the worktree's index"}, but ${undoneWhy(turn)}; the runtime kept the changes in its log and put the worktree back as it was before your turn`;
}

/** Why the turn may not change files, for the sentence above. */
function undoneWhy(turn: GuardedTurn): string {
  if (turn.deliver === true) return DELIVER_WHY;
  return turn.readOnly === true ? READ_ONLY_WHY : WHY[turn.kind];
}
