/**
 * Signals: facts in a factory's event log that say something went wrong and a person or a check
 * had to act. Pure functions over events (no store, no file system, no clock), read loosely by
 * type string and payload field, so a log with event types this module does not know is read,
 * not rejected. Definitions: docs/improve.md, "Signals".
 *
 * How a refused request is grouped — the command class, the tool name, inside or outside the
 * workspace — lives in `model/commands.ts`, so the Numbers view of the control room groups them
 * by the same rule from the same code (decision 190). They are re-exported here because
 * `src/improve` is where the report reads them.
 */
import {
  commandClass,
  deniedRequestClass,
  firstCommandWords,
  scrubPaths,
  toolLocation,
  toolName,
} from "../model/commands.js";
import { fieldsOf, numberOf, textOf } from "../numbers/payload.js";

export { commandClass, firstCommandWords, scrubPaths, toolLocation, toolName };

/** The fields of an event the signals read. `OfsEvent` fits it. */
export interface SignalEvent {
  id: string;
  seq: number;
  time: string;
  taskId: string;
  type: string;
  stage?: string;
  worker?: string;
  payload?: unknown;
}

export type SignalKind =
  /** `edge.chosen` with `kickback: true`: a person sent the work back. */
  | "kickback"
  /** `task.retried`: a person retried a failed task. */
  | "retried"
  /** `task.cancelled`: a person cancelled a task. */
  | "cancelled"
  /** `check.ran` with `passed: false`. */
  | "check-failed"
  /** `output.rejected` (not the one that follows a failed check in the same attempt). */
  | "output-rejected"
  /** `edge.rejected`: the scope worker's edge answer was refused. */
  | "edge-rejected"
  /** `gate.rejected`: the scope worker's gate decision was refused. */
  | "gate-rejected"
  /**
   * A stage entered again. Keyed by the transition that sent the work back (an `edge.chosen` to a
   * stage first visited no later than the stage it leaves); the forward re-entries that follow
   * are the same loop and no signal. A `visit.counted` above 1 with no edge before it (a retry
   * resumed there, say) is a signal of its own, keyed by the stage.
   */
  | "rework"
  /** `visit.limit`: entering again would exceed `maxVisits`. */
  | "visit-limit"
  /** `permission.decided` with `decision: denied`. */
  | "permission-denied"
  /** `task.failed`. */
  | "task-failed"
  /** `error`: the driver or workspace provider threw. */
  | "error"
  /** `score.recorded` with `passed: false` from a scorer with `x-improve: true`. */
  | "judge-failed";

/** Event types the signals read (a reader may fetch only these). */
export const SIGNAL_EVENT_TYPES: readonly string[] = [
  "stage.started",
  "gate.answered",
  "output.accepted",
  "edge.chosen",
  "task.retried",
  "task.cancelled",
  "check.ran",
  "output.rejected",
  "edge.rejected",
  "gate.rejected",
  "visit.counted",
  "visit.limit",
  "permission.decided",
  "task.failed",
  "error",
  "score.recorded",
];

export interface Signal {
  kind: SignalKind;
  taskId: string;
  /** The event the signal is. */
  eventId: string;
  seq: number;
  time: string;
  stage?: string;
  worker?: string;
  /**
   * What the signal is about, normalised for grouping: a check name, a command class, a reason
   * class, a failed step, a scorer slug, the stage a kickback went back to.
   */
  detail?: string;
  /**
   * Text from the log (a gate answer, a note, a reason, a check's output tail), for the person's
   * report and the proposal session's prompt only. It is never written to the repository.
   */
  excerpt?: string;
  /**
   * What a denied tool call or command was aimed at, as the log has it (the tool call's title, or
   * the command line). May hold paths of this machine: it is never part of a pattern's key, id or
   * label; the proposal session sees it.
   */
  target?: string;
  /**
   * Other events behind the signal: the `gate.answered` before a kickback; for a kickback or a
   * loop, the `edge.chosen` and the sending stage's `output.accepted`.
   */
  related?: string[];
  /** A judge's failing score whose scorer is not validated (only with `includeUnvalidated`). */
  unvalidated?: boolean;
}

export interface SignalOptions {
  /** Slugs of the scorers that declare `x-improve: true`. Scores of other scorers are ignored. */
  improveScorers: ReadonlySet<string>;
  /** Count failing scores of scorers that are not validated, labelled `unvalidated`. Default false. */
  includeUnvalidated?: boolean;
  /**
   * The workspace folder of a task (`$OFS_HOME/factories/<id>/workspaces/<task>`), each spelling
   * of it (as written and with symlinks resolved), to say whether a denied tool call was aimed
   * inside it. Without it, a path is inside when it has the segment `/workspaces/<task>/`.
   */
  workspaceOf?: (taskId: string) => readonly string[];
}

/** Fields of a signal given to `base`; an `undefined` value is left out of the signal. */
type SignalFields = { [K in keyof Signal]?: Signal[K] | undefined };

/** A stage's last accepted output, given with a loop or a kickback that leaves the stage. */
interface AcceptedOutput {
  id: string;
  visit?: number;
  text?: string;
}

/** What `deniedRequestClass` reads of a refused request. */
type DeniedRequest = Parameters<typeof deniedRequestClass>[0];

/** The edge a task last took, until the visit it leads to is counted. */
interface ChosenEdge {
  id: string;
  from: string;
  to: string;
  kickback: boolean;
  when?: string;
  reason?: string;
}

/** What a signal that leaves a stage gives of the stage's last accepted output. */
interface SentOutput {
  related: string[];
  text?: string;
}

const EXCERPT_LIMIT = 500;
/** Characters of the sending stage's accepted output given with a loop or a kickback. */
const OUTPUT_LIMIT = 1500;

function clip(
  text: string | undefined,
  limit = EXCERPT_LIMIT,
): string | undefined {
  if (text === undefined) return undefined;
  const t = text.trim();
  if (t === "") return undefined;
  return t.length > limit ? `${t.slice(0, limit - 1)}…` : t;
}

/** Cuts `text` at `limit` characters with a marker that says how much was left out. */
export function cut(text: string, limit: number): string {
  return text.length > limit
    ? `${text.slice(0, limit)}… [cut: ${text.length - limit} more characters]`
    : text;
}

/**
 * A reason in a form that groups: lower case, the first line only, quoted parts and numbers
 * replaced, at most 80 characters. "check tests failed: `npm test` exited with 1" and the same
 * with exit 2 fall in one group.
 */
export function reasonClass(text: string): string {
  let t = (text.split("\n")[0] ?? "").toLowerCase();
  t = t.replace(/`[^`]*`|"[^"]*"|'[^']*'/g, "…");
  t = scrubPaths(t);
  t = t.replace(/\b[0-9a-f]{7,64}\b/g, "#").replace(/\d+(\.\d+)?/g, "#");
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > 80) {
    const first80 = t.slice(0, 80);
    const space = first80.lastIndexOf(" ");
    t = `${space > 40 ? first80.slice(0, space) : first80}…`;
  }
  return t === "" ? "(no reason)" : t;
}

/** Accepted outputs as text for the session, cut at `OUTPUT_LIMIT`. */
function outputsText(outputs: unknown): string | undefined {
  if (outputs === undefined) return undefined;
  const text =
    textOf(outputs) ?? JSON.stringify(outputs, null, 1).replace(/\n\s*/g, " ");
  return cut(text.trim(), OUTPUT_LIMIT);
}

function refText(ref: unknown): string | undefined {
  const text = textOf(fieldsOf(ref)["text"]);
  if (text !== undefined) return text;
  const excerpt = fieldsOf(ref)["excerpt"];
  const head = textOf(fieldsOf(excerpt)["head"]) ?? "";
  const tail = textOf(fieldsOf(excerpt)["tail"]) ?? "";
  const joined = tail === "" ? head : `${head}\n…\n${tail}`;
  return joined === "" ? undefined : joined;
}

/** The last part of a check's output (where the failure usually is). */
function outputTail(ref: unknown): string | undefined {
  const text = refText(ref);
  if (text === undefined) return undefined;
  const t = text.trim();
  return t.length > 400 ? `…${t.slice(-399)}` : t;
}

/**
 * Every signal in `events` (one factory's log, any order of tasks; each task's events in log
 * order), in log order.
 */
export function extractSignals(
  events: readonly SignalEvent[],
  options: SignalOptions,
): Signal[] {
  const out: Signal[] = [];
  const stageOf = new Map<string, string>();
  const lastAnswer = new Map<string, { id: string; text: string }>();
  // Per task: when each stage was first entered (graph order), the last edge chosen, and each
  // stage's last accepted output.
  const firstEntered = new Map<string, number>();
  const lastEdge = new Map<string, ChosenEdge>();
  const lastOutput = new Map<string, AcceptedOutput>();
  const sender = (taskId: string, stageName: string): SentOutput => {
    const o = lastOutput.get(`${taskId}|${stageName}`);
    if (!o) return { related: [] };
    const sent: SentOutput = { related: [o.id] };
    if (o.text !== undefined)
      sent.text = `${stageName}'s accepted output${o.visit !== undefined ? ` (visit ${o.visit})` : ""}: ${o.text}`;
    return sent;
  };
  // The output.rejected that follows a failed check in the same attempt is the same problem.
  const failedCheck = new Set<string>();
  const sorted = [...events].toSorted((a, b) => a.seq - b.seq);
  for (const e of sorted) {
    const p = fieldsOf(e.payload);
    const stage = e.stage ?? stageOf.get(e.taskId);
    const base = (kind: SignalKind, extra: SignalFields = {}): Signal => {
      const s: Signal = {
        kind,
        taskId: e.taskId,
        eventId: e.id,
        seq: e.seq,
        time: e.time,
      };
      if (stage !== undefined) s.stage = stage;
      if (e.worker !== undefined) s.worker = e.worker;
      // In the order `extra` gives them; a field `s` has already keeps its place.
      return Object.assign(
        s,
        Object.fromEntries(
          Object.entries(extra).filter(([, v]) => v !== undefined),
        ),
      );
    };
    switch (e.type) {
      case "stage.started":
        if (e.stage !== undefined) stageOf.set(e.taskId, e.stage);
        break;
      case "output.accepted":
        if (stage !== undefined) {
          const accepted: AcceptedOutput = { id: e.id };
          const visit = numberOf(p["visit"]);
          if (visit !== undefined) accepted.visit = visit;
          const text = outputsText(p["outputs"]);
          if (text !== undefined) accepted.text = text;
          lastOutput.set(`${e.taskId}|${stage}`, accepted);
        }
        break;
      case "gate.answered": {
        const choice = textOf(p["choice"]);
        const text = textOf(p["text"]);
        const words = [
          choice !== undefined ? `answer ${JSON.stringify(choice)}` : undefined,
          text,
        ].filter((w): w is string => w !== undefined && w !== "");
        lastAnswer.set(e.taskId, { id: e.id, text: words.join(": ") });
        break;
      }
      case "edge.chosen": {
        const from = textOf(p["from"]);
        const to = textOf(p["to"]);
        const kickback = p["kickback"] === true;
        if (from !== undefined && to !== undefined) {
          const edgeOptions = p["options"];
          const chosen = Array.isArray(edgeOptions)
            ? edgeOptions.find((o) => textOf(fieldsOf(o)["to"]) === to)
            : undefined;
          const when = textOf(fieldsOf(chosen)["when"]);
          const reason = textOf(p["reason"]);
          const edge: ChosenEdge = { id: e.id, from, to, kickback };
          if (when !== undefined) edge.when = when;
          if (reason !== undefined) edge.reason = reason;
          lastEdge.set(e.taskId, edge);
        }
        if (!kickback) break;
        const answer = lastAnswer.get(e.taskId);
        const sent: SentOutput =
          from !== undefined ? sender(e.taskId, from) : { related: [] };
        out.push(
          base("kickback", {
            stage: from,
            detail: `back to ${to ?? "?"}`,
            excerpt:
              [clip(answer?.text), sent.text].filter(Boolean).join("\n") ||
              undefined,
            related:
              answer || sent.related.length > 0
                ? [...(answer ? [answer.id] : []), ...sent.related]
                : undefined,
          }),
        );
        break;
      }
      case "task.retried":
        out.push(
          base("retried", {
            excerpt: clip(
              [
                textOf(p["note"]),
                textOf(p["previousFailure"]) &&
                  `previous failure: ${textOf(p["previousFailure"])}`,
              ]
                .filter(Boolean)
                .join("\n"),
            ),
          }),
        );
        break;
      case "task.cancelled":
        out.push(base("cancelled", { excerpt: clip(textOf(p["reason"])) }));
        break;
      case "check.ran": {
        if (p["passed"] !== false) break;
        failedCheck.add(
          `${e.taskId}|${stage ?? ""}|${numberOf(p["visit"]) ?? ""}|${numberOf(p["attempt"]) ?? ""}`,
        );
        const command = textOf(p["command"]);
        const exit =
          p["timedOut"] === true
            ? "timed out"
            : `exit ${String(p["exitCode"])}`;
        out.push(
          base("check-failed", {
            detail: textOf(p["name"]) ?? "(unnamed check)",
            excerpt: clip(
              [
                command !== undefined ? `\`${command}\` ${exit}` : exit,
                outputTail(p["output"]),
              ]
                .filter(Boolean)
                .join("\n"),
            ),
          }),
        );
        break;
      }
      case "output.rejected": {
        const key = `${e.taskId}|${stage ?? ""}|${numberOf(p["visit"]) ?? ""}|${numberOf(p["attempt"]) ?? ""}`;
        if (failedCheck.has(key)) break;
        const reason = textOf(p["reason"]) ?? "";
        out.push(
          base("output-rejected", {
            detail: reasonClass(reason),
            excerpt: clip(reason),
          }),
        );
        break;
      }
      case "edge.rejected":
      case "gate.rejected": {
        const reason = textOf(p["reason"]) ?? "";
        out.push(
          base(e.type === "edge.rejected" ? "edge-rejected" : "gate-rejected", {
            detail: reasonClass(reason),
            excerpt: clip(reason),
          }),
        );
        break;
      }
      case "visit.counted": {
        const visit = numberOf(p["visit"]);
        if (stage !== undefined && !firstEntered.has(`${e.taskId}|${stage}`))
          firstEntered.set(`${e.taskId}|${stage}`, e.seq);
        if (visit === undefined || visit <= 1) break;
        const counts = `visit ${visit} of ${stage ?? "the stage"}, at most ${String(p["maxVisits"])}`;
        const edge = lastEdge.get(e.taskId);
        if (edge === undefined || edge.to !== stage) {
          out.push(base("rework", { excerpt: counts }));
          break;
        }
        // The edge led to this visit; a later re-entry (a retry) is not its doing.
        lastEdge.delete(e.taskId);
        // A kickback is a signal of its own (the person's answer); its re-entry is not counted twice.
        if (edge.kickback) break;
        const fromFirst = firstEntered.get(`${e.taskId}|${edge.from}`);
        const toFirst = firstEntered.get(`${e.taskId}|${edge.to}`);
        const backward =
          edge.from === edge.to ||
          (fromFirst !== undefined &&
            toFirst !== undefined &&
            toFirst <= fromFirst);
        // A forward re-entry (implement -> review after review sent the work back) is the same loop.
        if (!backward) break;
        const sent = sender(e.taskId, edge.from);
        const s = base("rework", {
          stage: edge.from,
          detail: `${edge.from} -> ${edge.to}`,
          excerpt: [
            counts,
            edge.when !== undefined ? `edge taken: ${edge.when}` : undefined,
            edge.reason !== undefined && edge.reason !== ""
              ? `why: ${clip(edge.reason, 300)}`
              : undefined,
            sent.text,
          ]
            .filter(Boolean)
            .join("\n"),
          related: [edge.id, ...sent.related],
        });
        delete s.worker;
        out.push(s);
        break;
      }
      case "visit.limit":
        out.push(
          base("visit-limit", {
            excerpt: `visit ${String(p["visit"])} would exceed maxVisits ${String(p["maxVisits"])}`,
          }),
        );
        break;
      case "permission.decided": {
        if (p["decision"] !== "denied") break;
        const command = textOf(p["command"]);
        const title = textOf(p["tool"]);
        const toolKind = textOf(p["toolKind"]);
        const request: DeniedRequest = { taskId: e.taskId };
        if (command !== undefined) request.command = command;
        if (title !== undefined) request.tool = title;
        if (toolKind !== undefined) request.toolKind = toolKind;
        if (options.workspaceOf !== undefined)
          request.workspaceRoots = options.workspaceOf(e.taskId);
        const detail = deniedRequestClass(request);
        out.push(
          base("permission-denied", { detail, target: command ?? title }),
        );
        break;
      }
      case "task.failed": {
        const reason = textOf(p["reason"]);
        out.push(
          base("task-failed", {
            detail: textOf(p["step"]) ?? "(unknown step)",
            excerpt: clip(reason),
          }),
        );
        break;
      }
      case "error":
        out.push(
          base("error", {
            detail: textOf(p["during"]) ?? "(unknown phase)",
            excerpt: clip(textOf(p["message"])),
          }),
        );
        break;
      case "score.recorded": {
        if (p["passed"] !== false) break;
        const slug = textOf(p["slug"]);
        if (slug === undefined || !options.improveScorers.has(slug)) break;
        const validated = p["validated"] === true;
        if (!validated && options.includeUnvalidated !== true) break;
        const target = p["target"];
        const kind = textOf(fieldsOf(target)["kind"]);
        const name = textOf(fieldsOf(target)["name"]);
        const label = textOf(p["label"]);
        const reason = textOf(p["reason"]);
        out.push(
          base("judge-failed", {
            stage: kind === "stage" ? name : undefined,
            worker: kind === "worker" ? name : undefined,
            detail: slug,
            excerpt: clip(
              [
                label !== undefined
                  ? `label ${JSON.stringify(label)}`
                  : undefined,
                reason,
              ]
                .filter(Boolean)
                .join(": "),
            ),
            unvalidated: validated ? undefined : true,
          }),
        );
        break;
      }
      default:
        break;
    }
  }
  return out;
}
