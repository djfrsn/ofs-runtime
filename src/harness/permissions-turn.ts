/**
 * What a turn may do, by the kind of the turn in flight (283). One agent session can
 * serve several kinds of turn (the scope worker's session lasts the whole task and also staffs
 * stages), so this is decided for each permission request by the request's own turn, never per
 * session or per worker.
 *
 * These rules sit in front of the permission policy and only ever deny: a request they let through
 * is then decided by the policy as before. They are not rules of the policy, so no override
 * (`x-ofs.permissions` or the machine config, `mode: replace` and `default: allow` included) can
 * remove or loosen them.
 */
import type { TurnKind } from "../model/types.js";
import {
  type PermissionDecision,
  type PermissionPolicy,
  type PermissionQuery,
  type PermissionRule,
} from "./permissions.js";
import { evaluatePermission } from "./permissions-decide.js";
import { readsSavedOutput } from "./permissions-saved.js";
import {
  namingScratch,
  onlyBeside,
  withScratch,
} from "./permissions-scratch.js";

/**
 * `full`: the policy alone decides (a stage's work). `no-changes`: no edit, delete or move but in
 * the task's scratch folder and the machine's temporary folder (the turn of a review stage, of a
 * delivering stage or of a read-only one). `read-only`: read and search inside the
 * workspace, nothing else (a turn that picks an edge, decides a gate or judges). A turn that
 * writes a task's title, chooses its branch or sorts complaints has everything it needs in its
 * prompt and may not even read.
 */
type TurnAccess = "full" | "no-changes" | "read-only";

/**
 * The turn a permission request belongs to: its kind, and whether it is the turn of a review
 * stage, of a delivering stage or of a read-only stage (each only writes the stage's outputs).
 */
interface TurnOfRequest {
  kind: TurnKind;
  review?: boolean | undefined;
  deliver?: boolean | undefined;
  readOnly?: boolean | undefined;
  /** The task's scratch folder, when the turn has one. */
  scratch?: string | undefined;
  /** The `TMPDIR` the machine's config gives the agent, which wins over the scratch folder. */
  tmpdir?: string | undefined;
}

const READ_ONLY_KINDS: ReadonlySet<TurnKind> = new Set([
  "edge",
  "gate",
  "judge",
  "title",
  "sort",
  "branch",
]);
/** A turn that has all it needs in its prompt and may not even read. */
export const isTextOnly = (
  kind: TurnKind,
): kind is "title" | "sort" | "branch" =>
  kind === "title" || kind === "sort" || kind === "branch";
const CHANGE_KINDS = new Set(["edit", "delete", "move"]);
const READ_KINDS = new Set(["read", "search"]);
/** Matches a request whose every path is inside the workspace (the policy's own `location` test). */
const INSIDE: PermissionRule = { action: "allow", location: "inside" };

/** Why a turn of this kind does not change files, in one sentence the agent is shown. */
const WHY = {
  edge: "a turn that picks the next stage only reads: it does not change files, run commands or use other tools",
  gate: "a turn that decides whether a gate opens only reads: it does not change files, run commands or use other tools",
  judge:
    "a judge's turn only reads: it does not change files, run commands or use other tools",
  title: "a turn that writes a task's title uses no tools",
  sort: "a turn that sorts complaints uses no tools",
  branch: "a turn that chooses a task's branch uses no tools",
} satisfies Record<Exclude<TurnKind, "stage">, string>;
const REVIEW_WHY =
  "a review stage's turn does not change files: it reports findings and the implementer makes the changes";
const DELIVER_WHY =
  "a delivering stage's turn does not change files: it writes the pull request's description, and what is delivered is the commit the review saw";
const READ_ONLY_WHY =
  "this stage is declared read-only (x-ofs.readOnly): its turn writes the stage's outputs, and a later stage makes the change";

/** Why a turn that may not change files may not: the sentence its agent is shown. */
function noChangesWhy(turn: TurnOfRequest): string {
  if (turn.review === true) return REVIEW_WHY;
  return turn.deliver === true ? DELIVER_WHY : READ_ONLY_WHY;
}

/**
 * The access of a turn: read-only for edge, gate and judge turns, no changes for the turn of a
 * review stage, of a delivering stage or of a stage declared `x-ofs.readOnly`.
 */
export function turnAccess(turn: TurnOfRequest): TurnAccess {
  if (READ_ONLY_KINDS.has(turn.kind)) return "read-only";
  const noChanges =
    turn.review === true || turn.deliver === true || turn.readOnly === true;
  return noChanges ? "no-changes" : "full";
}

/** The deny these rules give a request, or undefined when the policy decides it. */
function turnDenial(
  turn: TurnOfRequest,
  query: PermissionQuery,
  inside: () => boolean,
): string | undefined {
  const access = turnAccess(turn);
  if (access === "full") return undefined;
  if (access === "no-changes")
    return CHANGE_KINDS.has(query.kind) && !onlyBeside(query)
      ? noChangesWhy(turn)
      : undefined;
  if (turn.kind === "stage") return undefined;
  if (isTextOnly(turn.kind)) return WHY[turn.kind];
  return READ_KINDS.has(query.kind) && inside() ? undefined : WHY[turn.kind];
}

/**
 * Decides one permission request of a turn: the turn's own rules first (they only deny), then
 * `policy`. A read-only turn's read inside the workspace still goes through the policy, so its
 * deny rules (the runtime's state folder, for one) keep applying.
 *
 * `savedOutput` is the folder the session's own harness saves long output in (`permissions-saved.ts`).
 * A read of a file in it is allowed where the policy would allow the same read inside the
 * workspace, in every kind of turn: the output is what the agent's own tool gave it. A deny rule
 * that matches the read still wins.
 *
 * A stage's turn may also work in the task's scratch folder and the machine's temporary folder
 * (`permissions-scratch.ts`), and a refusal for where a request reaches names the first. It may read
 * the files of the factory's other tasks (`permissions-tasks.ts`).
 */
export function decideTurnPermission(
  policy: PermissionPolicy,
  asked: PermissionQuery,
  turn: TurnOfRequest,
  savedOutput?: string,
): PermissionDecision {
  const query = withScratch(
    asked,
    turnAccess(turn) === "read-only" ? undefined : turn.scratch,
    turn.tmpdir,
  );
  return namingScratch(decide(policy, query, turn, savedOutput), policy, query);
}

function decide(
  policy: PermissionPolicy,
  query: PermissionQuery,
  turn: TurnOfRequest,
  savedOutput: string | undefined,
): PermissionDecision {
  const saved = readsSavedOutput(query, savedOutput);
  const denied = turnDenial(
    turn,
    query,
    () =>
      saved ||
      evaluatePermission({ default: "deny", rules: [INSIDE] }, query).action ===
        "allow",
  );
  if (denied !== undefined)
    return { action: "deny", reason: denied, by: "turn" };
  const decision = evaluatePermission(policy, query);
  const byDefault = decision.action === "deny" && decision.rule === undefined;
  if (
    saved &&
    byDefault &&
    evaluatePermission(policy, { ...query, paths: [] }).action === "allow"
  )
    return {
      action: "allow",
      reason: "read what the session’s own harness saved for it",
      by: "saved-output",
    };
  return decision;
}
