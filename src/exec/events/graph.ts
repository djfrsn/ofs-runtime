/**
 * Payloads of the events of a task's way through the blueprint: scopes, visits, stages, the
 * workspace they work in, and edges (`docs/events.md`).
 */
import type { Json } from "../../model/types.js";
import type { LockRemovedPayload } from "../../registry/git-lock-types.js";
import type {
  EdgeChoice,
  EdgeOption,
  WorkspacePreparedPayload,
} from "../event-payloads.js";
import type { VisitLimitEdgePayload } from "../visit-limit-types.js";

export interface GraphPayloadMap {
  // --- graph -----------------------------------------------------------------
  "scope.entered": { scope: string };
  "scope.left": { scope: string; endedAt: string; result: Json };
  "visit.counted": {
    /** The number of this entry, over every entry of the stage. */
    visit: number;
    maxVisits: number;
    /** How many entries the limit counts so far, when that is fewer than `visit`. */
    towardLimit?: number;
    /** An entry past `maxVisits` that `again` at the `visit-limit` gate allowed. */
    atLimitGate?: boolean;
    /** An entry past `maxVisits` in the round that `ofs retry` allowed. */
    afterRetry?: true;
    /** An entry in a round the target caused: the limit does not count it (`target-round.ts`). */
    targetMoved?: true;
  };
  /** `towardLimit`: how many entries the limit would count, when that is fewer than `visit`. */
  "visit.limit": { visit: number; maxVisits: number; towardLimit?: number };
  "stage.started": {
    visit: number;
    kind: "leaf" | "scope";
    mode: "inline" | "child";
    session?: "worker" | "fresh";
    headCommit: string | null;
    baseCommit: string | null;
  };
  "stage.ended": { visit: number; headCommit: string | null };
  /**
   * The task's workspace and the commit each repository started from, logged once by the
   * runtime before the agent's first turn (decision 235). Every reader of "the change"
   * (proofs, the review diff, the risk tier, `stage.started`) takes the base from here.
   */
  "workspace.prepared": WorkspacePreparedPayload;
  /** The runtime committed the stage's uncommitted changes in one git worktree of the task. */
  "workspace.committed": {
    visit: number;
    /** `owner/name` (with the forge when declared) of the repository. */
    repository: string;
    /** Folder of the worktree, relative to the task's workspace. */
    dir: string;
    commit: string;
    /** Changed paths, at most 50; `pathCount` is the full number. */
    paths: string[];
    pathCount: number;
    /**
     * Lines added and removed against the commit before it, a binary file counting none. Absent
     * in the log of a version that did not record them, as `subject` is.
     */
    added?: number;
    removed?: number;
    /** The first line of the commit's message. */
    subject?: string;
  };
  /**
   * The runtime removes a lock file a killed git left. Appended by itself, right before the file
   * is removed (docs/execution.md, "Git locks").
   */
  "workspace.lock_removed": LockRemovedPayload;
  "edge.chosen": EdgeChoice & {
    scope: string;
    from: string;
    to: string;
    options: EdgeOption[];
    /**
     * The edge follows a human gate answer of `from` and sends the work back to be done again:
     * to a stage the task entered no later than `from`, or after an answer its gate declares as
     * a rework (`isBehind` in `src/exec/edge-gate.ts`).
     */
    kickback: boolean;
    /** Gates of `from` answered by a human in this visit, as `<stage>/<gate>`. */
    afterGates?: string[];
    /** The edge was taken after the runtime's `visit-limit` gate, and the answer it was given. */
    atVisitLimit?: VisitLimitEdgePayload;
    /** The edge starts a round the target caused (`x-ofs.targetMoved`, `target-round.ts`). */
    targetMoved?: true;
  };
  "edge.rejected": {
    scope: string;
    from: string;
    attempt: number;
    reason: string;
    options: EdgeOption[];
  };
}
