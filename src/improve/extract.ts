/**
 * The walk that finds the signals in a factory's log (see `signals.ts` for what a signal is): one
 * fold per event type, over the events in log order.
 */
import { deniedRequestClass } from "../model/commands.js";
import {
  fieldsOf,
  numberOf,
  textOf,
  type PayloadFields,
} from "../numbers/payload.js";
import { clip, outputsText, outputTail, reasonClass } from "./excerpts.js";
import type {
  Signal,
  SignalEvent,
  SignalKind,
  SignalOptions,
} from "./signals.js";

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

/** What the walk over a factory's log keeps between events, and the signals found so far. */
interface Walk {
  options: SignalOptions;
  out: Signal[];
  stageOf: Map<string, string>;
  lastAnswer: Map<string, { id: string; text: string }>;
  // Per task: when each stage was first entered (graph order), the last edge chosen, and each
  // stage's last accepted output.
  firstEntered: Map<string, number>;
  lastEdge: Map<string, ChosenEdge>;
  lastOutput: Map<string, AcceptedOutput>;
  // The output.rejected that follows a failed check in the same attempt is the same problem.
  failedCheck: Set<string>;
}

/** One event as a fold reads it: its payload, its stage, and how to start a signal from it. */
interface At {
  e: SignalEvent;
  p: PayloadFields;
  stage: string | undefined;
  base: (kind: SignalKind, extra?: SignalFields) => Signal;
}

/** How one type of event changes the walk. */
type SignalFold = (w: Walk, at: At) => void;

function sender(w: Walk, taskId: string, stageName: string): SentOutput {
  const o = w.lastOutput.get(`${taskId}|${stageName}`);
  if (!o) return { related: [] };
  const sent: SentOutput = { related: [o.id] };
  if (o.text !== undefined)
    sent.text = `${stageName}'s accepted output${o.visit !== undefined ? ` (visit ${o.visit})` : ""}: ${o.text}`;
  return sent;
}

/** Starts a signal of `kind` at `e`, in stage `stage`; without its excerpt when `excerpts` is false. */
function baseOf(
  e: SignalEvent,
  stage: string | undefined,
  excerpts: boolean,
): (kind: SignalKind, extra?: SignalFields) => Signal {
  return (kind: SignalKind, extra: SignalFields = {}): Signal => {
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
        Object.entries(extra).filter(
          ([name, v]) => v !== undefined && (excerpts || name !== "excerpt"),
        ),
      ),
    );
  };
}

function foldOutputAccepted(w: Walk, { e, p, stage }: At): void {
  if (stage !== undefined) {
    const accepted: AcceptedOutput = { id: e.id };
    const visit = numberOf(p["visit"]);
    if (visit !== undefined) accepted.visit = visit;
    const text =
      w.options.excerpts === false ? undefined : outputsText(p["outputs"]);
    if (text !== undefined) accepted.text = text;
    w.lastOutput.set(`${e.taskId}|${stage}`, accepted);
  }
}

function foldGateAnswered(w: Walk, { e, p }: At): void {
  const choice = textOf(p["choice"]);
  const text = textOf(p["text"]);
  const words = [
    choice !== undefined ? `answer ${JSON.stringify(choice)}` : undefined,
    text,
  ].filter((word): word is string => word !== undefined && word !== "");
  w.lastAnswer.set(e.taskId, { id: e.id, text: words.join(": ") });
}

/** Keeps the edge a task took, until the visit it leads to is counted. */
function keepEdge(
  w: Walk,
  { e, p }: At,
  from: string,
  to: string,
  kickback: boolean,
): void {
  const edgeOptions = p["options"];
  const chosen = Array.isArray(edgeOptions)
    ? edgeOptions.find((o) => textOf(fieldsOf(o)["to"]) === to)
    : undefined;
  const when = textOf(fieldsOf(chosen)["when"]);
  const reason = textOf(p["reason"]);
  const edge: ChosenEdge = { id: e.id, from, to, kickback };
  if (when !== undefined) edge.when = when;
  if (reason !== undefined) edge.reason = reason;
  w.lastEdge.set(e.taskId, edge);
}

function foldEdgeChosen(w: Walk, at: At): void {
  const { e, p, base } = at;
  const from = textOf(p["from"]);
  const to = textOf(p["to"]);
  const kickback = p["kickback"] === true;
  if (from !== undefined && to !== undefined)
    keepEdge(w, at, from, to, kickback);
  if (!kickback) return;
  const answer = w.lastAnswer.get(e.taskId);
  const sent: SentOutput =
    from !== undefined ? sender(w, e.taskId, from) : { related: [] };
  w.out.push(
    base("kickback", {
      stage: from,
      detail: `back to ${to ?? "?"}`,
      excerpt:
        [clip(answer?.text), sent.text].filter(Boolean).join("\n") || undefined,
      related:
        answer || sent.related.length > 0
          ? [...(answer ? [answer.id] : []), ...sent.related]
          : undefined,
    }),
  );
}

function foldRetried(w: Walk, { p, base }: At): void {
  w.out.push(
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
}

function foldReopened(w: Walk, { p, base }: At): void {
  const check = textOf(fieldsOf(p["check"])["name"]);
  w.out.push(
    base("reopened", {
      detail: check,
      excerpt: clip(textOf(p["reason"])),
    }),
  );
}

function foldCheckRan(w: Walk, { e, p, stage, base }: At): void {
  if (p["passed"] !== false) return;
  w.failedCheck.add(
    `${e.taskId}|${stage ?? ""}|${numberOf(p["visit"]) ?? ""}|${numberOf(p["attempt"]) ?? ""}`,
  );
  const command = textOf(p["command"]);
  const exit =
    p["timedOut"] === true ? "timed out" : `exit ${String(p["exitCode"])}`;
  w.out.push(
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
}

function foldOutputRejected(w: Walk, { e, p, stage, base }: At): void {
  const key = `${e.taskId}|${stage ?? ""}|${numberOf(p["visit"]) ?? ""}|${numberOf(p["attempt"]) ?? ""}`;
  if (w.failedCheck.has(key)) return;
  const reason = textOf(p["reason"]) ?? "";
  w.out.push(
    base("output-rejected", {
      detail: reasonClass(reason),
      excerpt: clip(reason),
    }),
  );
}

function foldRejected(w: Walk, { e, p, base }: At): void {
  const reason = textOf(p["reason"]) ?? "";
  w.out.push(
    base(e.type === "edge.rejected" ? "edge-rejected" : "gate-rejected", {
      detail: reasonClass(reason),
      excerpt: clip(reason),
    }),
  );
}

/** Whether `edge` goes back to a stage the task entered no later than the one it leaves. */
function isBackward(w: Walk, taskId: string, edge: ChosenEdge): boolean {
  const fromFirst = w.firstEntered.get(`${taskId}|${edge.from}`);
  const toFirst = w.firstEntered.get(`${taskId}|${edge.to}`);
  return (
    edge.from === edge.to ||
    (fromFirst !== undefined && toFirst !== undefined && toFirst <= fromFirst)
  );
}

/** The rework signal of a loop: the stage that sent the work back, and why. */
function loopSignal(
  w: Walk,
  { e, base }: At,
  edge: ChosenEdge,
  counts: string,
): Signal {
  const sent = sender(w, e.taskId, edge.from);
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
  return s;
}

function foldVisitCounted(w: Walk, at: At): void {
  const { e, p, stage, base } = at;
  const visit = numberOf(p["visit"]);
  if (stage !== undefined && !w.firstEntered.has(`${e.taskId}|${stage}`))
    w.firstEntered.set(`${e.taskId}|${stage}`, e.seq);
  if (visit === undefined || visit <= 1) return;
  const counts = `visit ${visit} of ${stage ?? "the stage"}, at most ${String(p["maxVisits"])}`;
  const edge = w.lastEdge.get(e.taskId);
  if (edge === undefined || edge.to !== stage) {
    w.out.push(base("rework", { excerpt: counts }));
    return;
  }
  // The edge led to this visit; a later re-entry (a retry) is not its doing.
  w.lastEdge.delete(e.taskId);
  // A kickback is a signal of its own (the person's answer); its re-entry is not counted twice.
  if (edge.kickback) return;
  // A forward re-entry (implement -> review after review sent the work back) is the same loop.
  if (!isBackward(w, e.taskId, edge)) return;
  w.out.push(loopSignal(w, at, edge, counts));
}

function foldPermissionDecided(w: Walk, { e, p, base }: At): void {
  if (p["decision"] !== "denied") return;
  const command = textOf(p["command"]);
  const title = textOf(p["tool"]);
  const toolKind = textOf(p["toolKind"]);
  const request: DeniedRequest = { taskId: e.taskId };
  if (command !== undefined) request.command = command;
  if (title !== undefined) request.tool = title;
  if (toolKind !== undefined) request.toolKind = toolKind;
  if (w.options.workspaceOf !== undefined)
    request.workspaceRoots = w.options.workspaceOf(e.taskId);
  const detail = deniedRequestClass(request);
  w.out.push(base("permission-denied", { detail, target: command ?? title }));
}

function foldScoreRecorded(w: Walk, { e, p, base }: At): void {
  if (p["passed"] !== false) return;
  const slug = textOf(p["slug"]);
  if (slug === undefined || !w.options.improveScorers.has(slug)) return;
  const trusted =
    w.options.trusts?.({
      slug,
      rubricDigest: textOf(p["rubricDigest"]),
      adapter: e.adapter,
      model: e.model,
    }) ?? p["validated"] === true;
  if (!trusted) return;
  const target = p["target"];
  const kind = textOf(fieldsOf(target)["kind"]);
  const name = textOf(fieldsOf(target)["name"]);
  const label = textOf(p["label"]);
  const reason = textOf(p["reason"]);
  w.out.push(
    base("judge-failed", {
      stage: kind === "stage" ? name : undefined,
      worker: kind === "worker" ? name : undefined,
      detail: slug,
      excerpt: clip(
        [
          label !== undefined ? `label ${JSON.stringify(label)}` : undefined,
          reason,
        ]
          .filter(Boolean)
          .join(": "),
      ),
    }),
  );
}

/** The fold of each event type a signal comes from; any other type is skipped. */
const SIGNAL_FOLDS = new Map<string, SignalFold>([
  [
    "stage.started",
    (w, { e }) => {
      if (e.stage !== undefined) w.stageOf.set(e.taskId, e.stage);
    },
  ],
  ["output.accepted", foldOutputAccepted],
  ["gate.answered", foldGateAnswered],
  ["edge.chosen", foldEdgeChosen],
  ["task.retried", foldRetried],
  ["task.reopened", foldReopened],
  [
    "task.cancelled",
    (w, { p, base }) => {
      w.out.push(base("cancelled", { excerpt: clip(textOf(p["reason"])) }));
    },
  ],
  ["check.ran", foldCheckRan],
  ["output.rejected", foldOutputRejected],
  ["edge.rejected", foldRejected],
  ["gate.rejected", foldRejected],
  ["visit.counted", foldVisitCounted],
  [
    "visit.limit",
    (w, { p, base }) => {
      w.out.push(
        base("visit-limit", {
          excerpt: `visit ${String(p["visit"])} would exceed maxVisits ${String(p["maxVisits"])}`,
        }),
      );
    },
  ],
  ["permission.decided", foldPermissionDecided],
  [
    "task.failed",
    (w, { p, base }) => {
      const reason = textOf(p["reason"]);
      w.out.push(
        base("task-failed", {
          detail: textOf(p["step"]) ?? "(unknown step)",
          excerpt: clip(reason),
        }),
      );
    },
  ],
  [
    "error",
    (w, { p, base }) => {
      w.out.push(
        base("error", {
          detail: textOf(p["during"]) ?? "(unknown phase)",
          excerpt: clip(textOf(p["message"])),
        }),
      );
    },
  ],
  ["score.recorded", foldScoreRecorded],
]);

/**
 * Every signal in `events` (one factory's log, in log order), in log order. Each event is looked at
 * once, so a reader can give them one by one and never have them all in memory.
 */
export function extractSignals(
  events: Iterable<SignalEvent>,
  options: SignalOptions,
): Signal[] {
  const excerpts = options.excerpts ?? true;
  const w: Walk = {
    options,
    out: [],
    stageOf: new Map(),
    lastAnswer: new Map(),
    firstEntered: new Map(),
    lastEdge: new Map(),
    lastOutput: new Map(),
    failedCheck: new Set(),
  };
  for (const e of events) {
    const p = fieldsOf(e.payload);
    const stage = e.stage ?? w.stageOf.get(e.taskId);
    SIGNAL_FOLDS.get(e.type)?.(w, {
      e,
      p,
      stage,
      base: baseOf(e, stage, excerpts),
    });
  }
  return w.out;
}
