/**
 * The task timeline: events grouped by stage visit, each rendered by its type. Every text from
 * the log is set as text. Events of a type this page does not know, or of a newer
 * `schemaVersion`, are shown as a generic row with their raw JSON, never dropped.
 */
import { enc, getJson, getText } from "./api.js";
import type {
  EventView,
  TextRefView,
  TurnInProgressView,
} from "../server/api-types.js";
import { h, type Child } from "./dom.js";
import {
  actor,
  age,
  clock,
  duration,
  money,
  plural,
  shortSha,
  stamp,
  tokens,
} from "./format.js";
import { icon, type IconName } from "./icons.js";
import { command, whoBadge } from "./widgets.js";

/** The event schema version this page reads. */
export const KNOWN_SCHEMA = 1;

export type Kind =
  | "turn"
  | "check"
  | "permission"
  | "edge"
  | "gate"
  | "person"
  | "output"
  | "commit"
  | "session"
  | "error"
  | "score"
  | "proof"
  | "lifecycle"
  | "runtime"
  | "other";

export const KINDS: Array<{
  kind: Kind;
  label: string;
  icon: IconName;
  hidden?: boolean;
}> = [
  { kind: "person", label: "People", icon: "person" },
  { kind: "turn", label: "Agent turns", icon: "turn" },
  { kind: "check", label: "Checks", icon: "check-ran" },
  { kind: "permission", label: "Permissions", icon: "shield" },
  { kind: "edge", label: "Edges", icon: "edge" },
  { kind: "gate", label: "Gates", icon: "gate" },
  { kind: "output", label: "Outputs", icon: "output" },
  { kind: "commit", label: "Commits", icon: "commit" },
  { kind: "session", label: "Sessions", icon: "session" },
  { kind: "error", label: "Errors", icon: "error" },
  { kind: "score", label: "Scores", icon: "score" },
  { kind: "proof", label: "Proof & review", icon: "proof" },
  { kind: "lifecycle", label: "Stages", icon: "chevron" },
  { kind: "other", label: "Other", icon: "unknown" },
  { kind: "runtime", label: "Runtime steps", icon: "runtime", hidden: true },
];

const KIND_OF: Record<string, Kind> = {
  "turn.started": "turn",
  "turn.completed": "turn",
  "check.ran": "check",
  "bench.check.ran": "check",
  "permission.decided": "permission",
  "edge.chosen": "edge",
  "edge.rejected": "edge",
  "gate.evaluated": "gate",
  "gate.rejected": "gate",
  "gate.opened": "gate",
  "gate.resumed": "gate",
  "gate.answered": "person",
  "gate.answer_rejected": "person",
  "task.cancelled": "person",
  "task.retried": "person",
  "task.override": "person",
  "output.accepted": "output",
  "output.rejected": "output",
  "workspace.committed": "commit",
  "session.started": "session",
  "session.resumed": "session",
  error: "error",
  "task.failed": "error",
  "visit.limit": "error",
  "score.recorded": "score",
  "score.rejected": "score",
  "score.failed": "score",
  "bench.trial.ended": "score",
  "proof.plan.recorded": "proof",
  "proof.plan.approved": "proof",
  "proof.agent_evidence.ignored": "proof",
  "proof.evidence.collected": "proof",
  "proof.tamper.flagged": "proof",
  "risk.computed": "proof",
  "review.assigned": "proof",
  "review.skipped": "proof",
  "task.created": "lifecycle",
  "task.completed": "lifecycle",
  "stage.started": "lifecycle",
  "stage.ended": "lifecycle",
  "scope.entered": "lifecycle",
  "scope.left": "lifecycle",
  "step.committed": "runtime",
  "runner.started": "runtime",
  "runner.stopped": "runtime",
  "visit.counted": "runtime",
};

/** True when this page cannot read the event as its type: unknown type or newer schema. */
export function isUnknown(e: EventView): boolean {
  const v = e.schemaVersion;
  return (
    !(e.type in KIND_OF) ||
    (typeof v === "number" && v > KNOWN_SCHEMA) ||
    (v !== undefined && typeof v !== "number")
  );
}

export function kindOf(e: EventView): Kind {
  if (isUnknown(e)) return "other";
  return KIND_OF[e.type] ?? "other";
}

// ---------------------------------------------------------------------------
// Reading payloads loosely (a field may be missing or of another type)
// ---------------------------------------------------------------------------

type P = Record<string, unknown>;
const obj = (v: unknown): P =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as P) : {};
const str = (v: unknown): string | undefined =>
  typeof v === "string" ? v : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isRef = (v: unknown): v is TextRefView => obj(v).$text === true;

// ---------------------------------------------------------------------------
// Groups: one per stage visit
// ---------------------------------------------------------------------------

export interface Group {
  key: string;
  kind: "task" | "stage" | "scoring";
  stage?: string;
  visit?: number;
  worker?: string;
  mode?: string;
  events: EventView[];
}

/** Splits the events into groups: the task's start, then one per `stage.started`, and scoring after the run. */
export class Grouper {
  readonly groups: Group[] = [];

  current(): Group | undefined {
    return this.groups[this.groups.length - 1];
  }

  /** Adds an event; returns the group it went to and whether that group is new. */
  add(e: EventView): { group: Group; created: boolean } {
    let created = false;
    let group = this.current();
    const scoring =
      e.type.startsWith("score.") ||
      ((e.type === "turn.started" || e.type === "turn.completed") &&
        obj(e.payload).kind === "judge");
    if (e.type === "stage.started") {
      const p = obj(e.payload);
      group = { key: `g${this.groups.length}`, kind: "stage", events: [] };
      if (e.stage !== undefined) group.stage = e.stage;
      const visit = num(p.visit);
      if (visit !== undefined) group.visit = visit;
      if (e.worker !== undefined) group.worker = e.worker;
      const mode = str(p.mode);
      if (mode !== undefined) group.mode = mode;
      this.groups.push(group);
      created = true;
    } else if (scoring && group?.kind !== "scoring") {
      group = { key: `g${this.groups.length}`, kind: "scoring", events: [] };
      this.groups.push(group);
      created = true;
    } else if (!group) {
      group = { key: "g0", kind: "task", events: [] };
      this.groups.push(group);
      created = true;
    }
    group.events.push(e);
    return { group, created };
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export interface TimelineContext {
  taskId: string;
  /** Gate ids still open (their answer commands are shown). */
  openGates: Map<string, string[]>;
}

function code(text: string): HTMLElement {
  return h("code", { class: "mono" }, text);
}

function quote(text: string): HTMLElement {
  return h("blockquote", { class: "words" }, text);
}

function pre(text: string, cls = "text-block"): HTMLElement {
  return h("pre", { class: cls }, text);
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** A button that loads a text of the event on demand (paged), then shows it in place. */
export function lazyText(
  ctx: TimelineContext,
  e: EventView,
  path: string,
  label: string,
  ref: TextRefView | undefined,
): HTMLElement {
  const box = h("div", { class: "lazy" });
  // Nothing to show is said in words: a button offering 0 B of output is a button that does nothing.
  if (ref !== undefined && ref.size === 0)
    return h(
      "div",
      { class: "lazy" },
      h("span", { class: "muted small" }, `no ${label}`),
    );
  const sizeNote = ref
    ? ` (${ref.size < 1024 ? `${ref.size} B` : `${(ref.size / 1024).toFixed(1)} KB`})`
    : "";
  const button = h(
    "button",
    { type: "button", class: "btn-quiet", "aria-expanded": "false" },
    icon("chevron", 12),
    `Show ${label}${sizeNote}`,
  );
  const out = h("div", { class: "lazy-out", hidden: true });
  let loaded = false;
  const url = `/api/task/${enc(ctx.taskId)}/text/${enc(e.id)}?path=${enc(path)}`;
  const loadFrom = async (offset: number, block: HTMLElement) => {
    const page = await getText(url, offset);
    block.textContent = (block.textContent ?? "") + page.text;
    const existing = out.querySelector(".load-more");
    existing?.remove();
    if (page.next !== undefined) {
      const next = page.next;
      const more = h(
        "button",
        { type: "button", class: "btn-quiet load-more" },
        `Load more (${Math.round(next / 1024)} of ${Math.round(page.total / 1024)} KB shown)`,
      );
      more.addEventListener("click", () => void loadFrom(next, block));
      out.appendChild(more);
    }
  };
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", open ? "false" : "true");
    button.classList.toggle("open", !open);
    out.hidden = open;
    if (!open && !loaded) {
      loaded = true;
      const block = pre("", "text-block tall");
      out.appendChild(block);
      void loadFrom(0, block).catch((error: unknown) => {
        block.textContent = `Could not load: ${error instanceof Error ? error.message : String(error)}`;
      });
    }
  });
  box.append(button, out);
  return box;
}

/** A gate's question: the first line as the question, any further lines (a proof plan, say) quieter below. */
function gateQuestion(text: string): HTMLElement[] {
  const trimmed = text.trim();
  const cut = trimmed.indexOf("\n");
  if (cut < 0) return [h("p", { class: "gate-question" }, trimmed)];
  return [
    h("p", { class: "gate-question" }, trimmed.slice(0, cut).trim()),
    h(
      "pre",
      { class: "text-block gate-detail" },
      trimmed.slice(cut + 1).trim(),
    ),
  ];
}

function personCard(title: string, p: P, words: Child): Child[] {
  const who = actor(p);
  return [
    h("div", { class: "ev-title" }, title, whoBadge(who.person)),
    words,
    h("p", { class: "who small" }, who.text),
  ];
}

function usageText(p: P): Child {
  const u = obj(p.usage);
  const cost = num(u.costUsd);
  const parts: Child[] = [];
  if (num(u.inputTokens) !== undefined || num(u.outputTokens) !== undefined)
    parts.push(
      `${tokens(num(u.inputTokens) ?? null)} in / ${tokens(num(u.outputTokens) ?? null)} out`,
    );
  parts.push(
    cost !== undefined
      ? h("span", { class: "cost" }, money(cost))
      : h("span", { class: "cost-missing" }, "cost not reported"),
  );
  return parts.flatMap((x, i) => (i === 0 ? [x] : [" · ", x]));
}

/** What a turn is about: the gate it decides, the edge it picks, the judgement, or its stage. */
function turnAbout(kind: string, p: P, stage: string | undefined): string {
  if (kind === "gate") return `decides gate ${str(p.gate) ?? "?"}`;
  if (kind === "edge") return "picks an edge";
  if (kind === "judge") return "judges";
  return `stage ${stage ?? "?"}`;
}

/** The worker, adapter and model of a turn, as the envelope records them. */
function turnWho(e: EventView): string {
  return [
    e.worker ?? "?",
    e.adapter && e.model
      ? `${e.adapter} / ${e.model}`
      : (e.model ?? e.adapter ?? null),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The turn in flight, at the foot of the timeline: "Turn running since <time>" with the worker,
 * adapter and model. When no runtime process is alive it says the turn was started and nothing
 * runs it now, never that it is running (docs/ui.md).
 */
export function runningTurnNote(
  turn: TurnInProgressView,
  now: string,
): HTMLElement {
  const what =
    turn.kind === "gate"
      ? "a gate decision"
      : turn.kind === "edge"
        ? "an edge choice"
        : turn.kind === "judge"
          ? "a judgement"
          : `stage ${turn.stage ?? "?"}`;
  const who = [
    turn.worker,
    turn.adapter && turn.model
      ? `${turn.adapter} / ${turn.model}`
      : (turn.model ?? turn.adapter),
  ]
    .filter(Boolean)
    .join(" · ");
  const when = `${stamp(turn.startedAt)} (${age(turn.startedAt, now)} ago)`;
  return h(
    "p",
    {
      class: `turn-live-row${turn.runtimeAlive ? "" : " is-stale"}`,
      role: "status",
    },
    icon("turn", 13),
    turn.runtimeAlive
      ? h("span", {}, h("strong", {}, "Turn running"), ` since ${when}`)
      : h(
          "span",
          {},
          h("strong", {}, "Turn started"),
          ` ${when}; no runtime process is running it now`,
        ),
    h(
      "span",
      { class: "muted small" },
      ` · ${what} · attempt ${turn.attempt} · ${who}`,
    ),
  );
}

function edgeOptions(p: P): HTMLElement {
  const choice = num(p.choice);
  const to = str(p.to);
  const options = arr(p.options);
  return h(
    "ol",
    { class: "options" },
    options.map((o, i) => {
      const opt = obj(o);
      const chosen =
        choice !== undefined ? choice === i + 1 : str(opt.to) === to;
      return h(
        "li",
        { class: chosen ? "chosen" : "" },
        h("span", { class: "mono" }, `→ ${str(opt.to) ?? "?"}`),
        str(opt.when)
          ? h("span", { class: "when" }, ` when: ${str(opt.when)}`)
          : null,
        chosen ? h("span", { class: "chosen-tag" }, "chosen") : null,
      );
    }),
  );
}

function evidenceRuns(ctx: TimelineContext, e: EventView, p: P): Child {
  const runs = arr(p.runs);
  if (runs.length === 0) return null;
  return h(
    "ul",
    { class: "runs" },
    runs.map((r, i) => {
      const run = obj(r);
      const exit =
        run.exitCode === null ? "no exit code" : `exit ${String(run.exitCode)}`;
      return h(
        "li",
        {},
        h("span", { class: "mono small" }, str(run.label) ?? "run"),
        " ",
        code(str(run.command) ?? ""),
        h(
          "span",
          { class: "muted small" },
          ` ${exit}${run.timedOut === true ? ", timed out" : ""} · ${duration(num(run.durationMs) ?? 0)}`,
        ),
        isRef(run.output)
          ? lazyText(ctx, e, `payload.runs.${i}.output`, "output", run.output)
          : null,
      );
    }),
  );
}

/** The body of one event: title line and details. */
function body(ctx: TimelineContext, e: EventView): Child[] {
  const p = obj(e.payload);
  const t = (text: Child, ...rest: Child[]) =>
    h("div", { class: "ev-title" }, text, ...rest);
  switch (isUnknown(e) ? "" : e.type) {
    case "task.created":
      return [
        t(
          "Task created",
          str(p.entryStage)
            ? h("span", { class: "muted" }, ` at stage ${str(p.entryStage)}`)
            : null,
          str(p.risk)
            ? h("span", { class: "muted" }, ` · declared risk ${str(p.risk)}`)
            : null,
        ),
        h("p", { class: "clamp" }, str(p.request) ?? ""),
      ];
    case "task.completed":
      return [t("Task completed")];
    case "task.failed":
      return [
        t(
          "Task failed",
          h("span", { class: "muted" }, ` in ${str(p.step) ?? "?"}`),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "visit.limit":
      return [
        t(
          `Visit limit: ${e.stage ?? "?"} would be visit ${num(p.visit) ?? "?"} of ${num(p.maxVisits) ?? "?"}`,
        ),
      ];
    case "error":
      return [
        t(`Error during ${str(p.during) ?? "?"}`),
        h("p", { class: "reason" }, str(p.message) ?? ""),
      ];
    case "task.cancelled":
      return personCard("Task cancelled", p, quote(str(p.reason) ?? ""));
    case "task.retried":
      return personCard("Task retried", p, [
        h(
          "p",
          { class: "small muted" },
          `It had failed: ${str(p.previousFailure) ?? "?"}`,
        ),
        str(p.note) !== undefined ? quote(str(p.note) ?? "") : null,
      ]);
    case "task.override":
      return personCard("Task overridden by hand", p, [
        quote(str(p.text) ?? ""),
        h("pre", { class: "text-block" }, json(p.change)),
      ]);
    case "gate.answered":
    case "gate.answer_rejected": {
      const words: Child[] = [];
      if (str(p.choice) !== undefined)
        words.push(
          h(
            "p",
            {},
            "Answer ",
            h("span", { class: "chip mono strong" }, str(p.choice) ?? ""),
          ),
        );
      if (str(p.text) !== undefined) words.push(quote(str(p.text) ?? ""));
      if (words.length === 0)
        words.push(h("p", { class: "muted" }, "(no words)"));
      const title =
        e.type === "gate.answered"
          ? `Gate ${str(p.gate) ?? "?"} answered`
          : `Answer to gate ${str(p.gate) ?? "?"} refused (${str(p.reason) ?? "?"})`;
      return personCard(title, p, words);
    }
    case "turn.started":
      return [
        t(
          `Agent turn asked · ${turnAbout(str(p.kind) ?? "stage", p, e.stage)}`,
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
        ),
        h(
          "p",
          { class: "meta small" },
          turnWho(e),
          h(
            "span",
            { class: "muted" },
            " · the reply is logged when the turn returns",
          ),
        ),
      ];
    case "turn.completed": {
      const kind = str(p.kind) ?? "stage";
      const about = turnAbout(kind, p, e.stage);
      const reply = isRef(p.reply) ? p.reply : undefined;
      const promptRef = isRef(p.prompt) ? p.prompt : undefined;
      return [
        t(
          `Agent turn · ${about}`,
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
          str(p.afterGate)
            ? h("span", { class: "muted" }, ` · after gate ${str(p.afterGate)}`)
            : null,
        ),
        h(
          "p",
          { class: "meta small" },
          [turnWho(e), plural(num(p.toolCalls) ?? 0, "tool call")].join(" · "),
          " · ",
          usageText(p),
        ),
        reply && reply.preview
          ? h("p", { class: "preview" }, reply.preview)
          : null,
        h(
          "div",
          { class: "lazy-row" },
          lazyText(ctx, e, "payload.prompt", "prompt", promptRef),
          lazyText(ctx, e, "payload.reply", "reply", reply),
        ),
      ];
    }
    case "permission.decided": {
      const denied = str(p.decision) === "denied";
      return [
        t(
          denied ? "Permission denied" : "Permission allowed",
          h("span", { class: "muted" }, ` · ${str(p.toolKind) ?? "?"}`),
        ),
        code(str(p.command) ?? str(p.tool) ?? ""),
      ];
    }
    case "check.ran":
    case "bench.check.ran": {
      const passed = p.passed === true;
      const exit =
        p.exitCode === null
          ? "no exit code"
          : `exit code ${String(p.exitCode)}`;
      return [
        t(
          `${e.type === "bench.check.ran" ? "Benchmark check" : "Check"} ${str(p.name) ?? "?"} ${passed ? "passed" : p.timedOut === true ? "timed out" : "failed"}`,
          h(
            "span",
            { class: "muted" },
            ` · ${exit} · ${duration(num(p.durationMs) ?? 0)}${num(p.attempt) !== undefined ? ` · attempt ${num(p.attempt)}` : ""}`,
          ),
        ),
        code(str(p.command) ?? ""),
        isRef(p.output)
          ? lazyText(ctx, e, "payload.output", "output", p.output)
          : null,
      ];
    }
    case "output.accepted":
      return [
        t(
          `Outputs accepted`,
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
        ),
        h(
          "details",
          { class: "fold" },
          h("summary", {}, "Outputs"),
          pre(json(p.outputs)),
        ),
      ];
    case "output.rejected":
      return [
        t(
          `Output rejected`,
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "edge.chosen": {
      const how =
        str(p.how) === "code"
          ? "by code (the only edge)"
          : `by ${e.worker ?? "the scope worker"}: option ${num(p.choice) ?? "?"} of ${arr(p.options).length}`;
      const kick = p.kickback === true;
      return [
        t(
          `Edge ${str(p.from) ?? "?"} → ${str(p.to) ?? "?"}`,
          h("span", { class: "muted" }, ` · ${how}`),
        ),
        kick
          ? h(
              "p",
              { class: "kickback" },
              icon("kickback"),
              h("strong", {}, "Kickback: "),
              `a person's answer${arr(p.afterGates).length ? ` (${arr(p.afterGates).map(String).join(", ")})` : ""} sent the work back to a stage already visited`,
            )
          : null,
        str(p.reason) ? h("p", { class: "reason" }, str(p.reason) ?? "") : null,
        arr(p.options).length > 1 ? edgeOptions(p) : null,
      ];
    }
    case "edge.rejected":
      return [
        t(
          "Edge answer rejected",
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
        edgeOptions(p),
      ];
    case "gate.evaluated": {
      const how =
        str(p.how) === "openIf"
          ? `openIf ${str(p.command) ?? ""} exited ${p.exitCode === null ? "without a code" : String(p.exitCode)}`
          : str(p.how) === "model"
            ? `decided by ${e.worker ?? "the worker"}`
            : "unconditional";
      return [
        t(
          `Gate ${str(p.gate) ?? "?"} ${p.open === true ? "opens" : "stays closed"}`,
          h("span", { class: "muted" }, ` · ${how}`),
        ),
        str(p.reason) ? h("p", { class: "reason" }, str(p.reason) ?? "") : null,
      ];
    }
    case "gate.rejected":
      return [
        t(
          `Gate decision rejected`,
          h(
            "span",
            { class: "muted" },
            ` · ${str(p.gate) ?? "?"} · attempt ${num(p.attempt) ?? "?"}`,
          ),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "gate.opened": {
      const id = str(p.gateId) ?? "";
      const commands = ctx.openGates.get(id);
      const answers = arr(p.answers).map(String);
      return [
        t(
          `Gate ${str(p.gate) ?? "?"} opened`,
          h(
            "span",
            { class: "muted" },
            ` · ${str(p.mode) === "requested" ? "asked for by the stage" : "at the end of the stage"} · `,
          ),
          h("span", { class: "mono muted" }, id),
        ),
        ...gateQuestion(str(p.prompt) ?? ""),
        str(p.question)
          ? h(
              "p",
              {},
              h("span", { class: "label" }, "The worker asks: "),
              str(p.question) ?? "",
            )
          : null,
        h(
          "p",
          { class: "small" },
          h(
            "span",
            { class: "label" },
            answers.length ? "Permitted answers " : "Free-text answer: ",
          ),
          answers.length
            ? answers.map((a) => h("span", { class: "chip mono" }, a))
            : (str(p.expectedOutputs) ?? ""),
        ),
        str(p.presented)
          ? h(
              "details",
              { class: "fold" },
              h("summary", {}, "What was presented"),
              pre(str(p.presented) ?? ""),
            )
          : null,
        commands
          ? h(
              "div",
              { class: "gate-commands" },
              h(
                "p",
                { class: "small strong" },
                "Open now. Only a person answers, in their own terminal:",
              ),
              commands.map((c) => command(c)),
            )
          : null,
      ];
    }
    case "gate.resumed":
      return [t(`Gate ${str(p.gate) ?? "?"} answered; the task continues`)];
    case "workspace.committed": {
      const paths = arr(p.paths).map(String);
      const count = num(p.pathCount) ?? paths.length;
      return [
        t(
          `Committed ${plural(count, "file")} in ${str(p.repository) ?? "?"}`,
          h("span", { class: "muted" }, " as "),
          h("span", { class: "mono" }, shortSha(str(p.commit))),
        ),
        h(
          "ul",
          { class: "paths mono small" },
          paths.slice(0, 12).map((x) => h("li", {}, x)),
          paths.length > 12
            ? h(
                "li",
                { class: "muted" },
                `… ${paths.length - 12} more listed in the raw event`,
              )
            : null,
          count > paths.length
            ? h(
                "li",
                { class: "muted" },
                `${count - paths.length} more not listed in the log`,
              )
            : null,
        ),
      ];
    }
    case "session.started":
      return [
        t(
          `Session started${p.replayed === true ? " (the conversation was replayed into a new session)" : ""}`,
          h(
            "span",
            { class: "muted mono small" },
            ` ${str(p.sessionKey) ?? ""}`,
          ),
        ),
      ];
    case "session.resumed":
      return [
        t(
          "Session resumed",
          h(
            "span",
            { class: "muted mono small" },
            ` ${str(p.sessionKey) ?? ""}`,
          ),
        ),
      ];
    case "stage.started":
      return [
        t(
          `Stage ${e.stage ?? "?"} entered`,
          h(
            "span",
            { class: "muted" },
            ` · visit ${num(p.visit) ?? "?"} · ${str(p.kind) ?? ""} · ${str(p.mode) === "child" ? "child run" : "inline"}${str(p.session) === "fresh" ? " · fresh session" : ""}${str(p.baseCommit) ? ` · base ${shortSha(str(p.baseCommit))}` : ""}`,
          ),
        ),
      ];
    case "stage.ended":
      return [
        t(
          `Stage ${e.stage ?? "?"} ended`,
          h(
            "span",
            { class: "muted" },
            ` · visit ${num(p.visit) ?? "?"}${str(p.headCommit) ? ` · head ${shortSha(str(p.headCommit))}` : ""}`,
          ),
        ),
      ];
    case "scope.entered":
      return [t(`Scope ${str(p.scope) ?? "?"} entered`)];
    case "scope.left":
      return [t(`Scope ${str(p.scope) ?? "?"} reached its end`)];
    case "score.recorded": {
      const target = obj(p.target);
      const validated = p.validated === true;
      return [
        t(
          `Score ${str(p.scorer) ?? "?"}: ${str(p.label) ?? "?"}`,
          h(
            "span",
            { class: "muted" },
            ` · ${num(p.score) ?? "?"} (passing ≥ ${num(p.passingScore) ?? "?"}) · ${p.passed === true ? "pass" : "fail"} · on ${str(target.kind) ?? "?"}${str(target.name) ? ` ${str(target.name)}` : ""}`,
          ),
          validated
            ? h("span", { class: "tag" }, "validated")
            : h("span", { class: "tag tag-warn" }, "unvalidated"),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    }
    case "score.rejected":
      return [
        t(
          `Judge answer rejected for ${str(p.scorer) ?? "?"}`,
          h("span", { class: "muted" }, ` · attempt ${num(p.attempt) ?? "?"}`),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "score.failed":
      return [
        t(`No score from ${str(p.scorer) ?? "?"}`),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "bench.trial.ended":
      return [
        t(
          `Benchmark trial ${str(p.configuration) ?? "?"} / ${str(p.task) ?? "?"} #${num(p.trial) ?? "?"}: ${str(p.outcome) ?? "?"}`,
        ),
        str(p.reason) ? h("p", { class: "reason" }, str(p.reason) ?? "") : null,
      ];
    case "risk.computed":
      return [
        t(
          `Risk tier ${str(p.tier) ?? "?"}`,
          h(
            "span",
            { class: "muted" },
            ` · mechanical ${str(p.mechanicalTier) ?? "?"} · declared ${str(p.declaredTier) ?? "none"} · from outputs ${str(p.modelTier) ?? "none"}`,
          ),
        ),
        arr(p.reasons).length
          ? h(
              "ul",
              { class: "small" },
              arr(p.reasons).map((r) => h("li", {}, String(r))),
            )
          : null,
      ];
    case "review.assigned":
      return [
        t(
          `Reviewer ${str(p.adapter) ?? "?"} / ${str(p.model) ?? "?"}`,
          h("span", { class: "muted" }, ` · role ${str(p.role) ?? "?"}`),
          h("span", { class: "tag" }, str(p.independence) ?? "?"),
        ),
        h(
          "p",
          { class: "small" },
          `Author ${str(p.author) ?? "?"} on ${str(p.authorAdapter) ?? "?"} / ${str(p.authorModel) ?? "?"}`,
          p.escalated === true ? " · escalated for high risk" : "",
          p.escalationMissing === true
            ? " · no escalation model is set on this machine"
            : "",
        ),
      ];
    case "review.skipped":
      return [
        t(
          `Review skipped`,
          h("span", { class: "muted" }, ` · risk ${str(p.tier) ?? "?"}`),
        ),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
      ];
    case "proof.plan.recorded": {
      const plan = obj(p.plan);
      return [
        t(
          `Proof plan recorded`,
          h(
            "span",
            { class: "muted" },
            ` · ${plural(arr(plan.criteria).length, "criterion", "criteria")} · approved at gate ${str(p.gate) ?? "?"}`,
          ),
        ),
        h(
          "ul",
          { class: "criteria" },
          arr(plan.criteria).map((c) => {
            const cr = obj(c);
            const proof = obj(cr.proof);
            return h(
              "li",
              {},
              h("span", { class: "mono strong" }, str(cr.id) ?? "?"),
              " ",
              str(cr.text) ?? "",
              h(
                "span",
                { class: "muted small" },
                ` · ${str(proof.type) ?? "no proof"}`,
              ),
            );
          }),
        ),
        arr(p.commands).length
          ? h(
              "details",
              { class: "fold" },
              h("summary", {}, "Commands the runtime will run"),
              pre(arr(p.commands).map(String).join("\n")),
            )
          : null,
      ];
    }
    case "proof.plan.approved":
      return [
        t(
          `Proof plan approved`,
          h(
            "span",
            { class: "muted" },
            ` · gate ${str(p.gate) ?? "?"} · ${str(p.choice) ?? "?"} by ${str(p.by) ?? "?"}`,
          ),
        ),
      ];
    case "proof.agent_evidence.ignored":
      return [
        t("Evidence written by the agent was ignored"),
        h("p", { class: "mono small" }, arr(p.keys).map(String).join(", ")),
      ];
    case "proof.evidence.collected":
      return [
        t(
          `Criterion ${str(p.criterion) ?? "?"}: ${(str(p.status) ?? "?").replace("_", " ")}`,
          h("span", { class: "muted" }, ` · ${str(p.type) ?? "no proof"}`),
        ),
        h("p", {}, str(p.text) ?? ""),
        h("p", { class: "reason" }, str(p.reason) ?? ""),
        evidenceRuns(ctx, e, p),
        arr(p.files).length
          ? h(
              "ul",
              { class: "paths mono small" },
              arr(p.files).map((f) =>
                h(
                  "li",
                  {},
                  `${str(obj(f).path) ?? "?"} (${str(obj(f).mediaType) ?? "?"}, ${num(obj(f).size) ?? "?"} bytes)`,
                ),
              ),
            )
          : null,
      ];
    case "proof.tamper.flagged":
      return [
        t(
          `Tamper flag: test file ${str(p.file) ?? "?"} ${str(p.change) ?? "?"}`,
          h(
            "span",
            { class: "muted" },
            ` · criterion ${str(p.criterion) ?? "?"}`,
          ),
        ),
      ];
    case "step.committed":
      return [
        t(
          `Step committed: ${str(p.step) ?? "?"}`,
          h("span", { class: "muted" }, ` → ${str(p.status) ?? "?"}`),
        ),
      ];
    case "runner.started":
      return [
        t(
          `Runner started${obj(p.takeover).previousRunner ? " (took over a stale lease)" : ""}`,
        ),
      ];
    case "runner.stopped":
      return [
        t(
          `Runner stopped`,
          h("span", { class: "muted" }, ` · ${str(p.status) ?? "?"}`),
        ),
      ];
    case "visit.counted":
      return [
        t(
          `Visit ${num(p.visit) ?? "?"} of ${num(p.maxVisits) ?? "?"} to ${e.stage ?? "?"}`,
        ),
      ];
    default: {
      const newer =
        typeof e.schemaVersion === "number" && e.schemaVersion > KNOWN_SCHEMA;
      return [
        t(
          newer
            ? `Event ${e.type} of schema version ${String(e.schemaVersion)}`
            : `Unknown event type ${e.type}`,
          h(
            "span",
            { class: "muted" },
            newer
              ? ` · this page reads version ${KNOWN_SCHEMA}; shown as stored`
              : " · this page does not know it; shown as stored",
          ),
        ),
        pre(json(e), "text-block raw"),
      ];
    }
  }
}

const ICON_OF: Record<Kind, IconName> = {
  turn: "turn",
  check: "check-ran",
  permission: "shield",
  edge: "edge",
  gate: "gate",
  person: "person",
  output: "output",
  commit: "commit",
  session: "session",
  error: "error",
  score: "score",
  proof: "proof",
  lifecycle: "chevron",
  runtime: "runtime",
  other: "unknown",
};

/** Extra classes that make an event stand out (denied, failed, kickback). */
function flags(e: EventView): string {
  const p = obj(e.payload);
  const out: string[] = [];
  if (e.type === "permission.decided" && p.decision === "denied")
    out.push("is-bad");
  if (
    (e.type === "check.ran" || e.type === "bench.check.ran") &&
    p.passed !== true
  )
    out.push("is-bad");
  if (
    e.type === "output.rejected" ||
    e.type === "edge.rejected" ||
    e.type === "gate.rejected"
  )
    out.push("is-bad");
  if (e.type === "proof.evidence.collected" && p.status === "failed")
    out.push("is-bad");
  if (e.type === "edge.chosen" && p.kickback === true) out.push("is-kickback");
  if (e.type === "gate.opened") out.push("is-gate");
  return out.join(" ");
}

export function eventItem(ctx: TimelineContext, e: EventView): HTMLElement {
  const kind = kindOf(e);
  const anchor = `e-${e.id}`;
  const rawButton = h(
    "button",
    {
      type: "button",
      class: "btn-quiet raw-btn",
      "aria-expanded": "false",
      "aria-label": `Raw JSON of event ${e.id}`,
    },
    icon("code", 12),
    "JSON",
  );
  const raw = h("div", { class: "raw-out", hidden: true });
  rawButton.addEventListener("click", () => {
    const open = rawButton.getAttribute("aria-expanded") === "true";
    rawButton.setAttribute("aria-expanded", open ? "false" : "true");
    raw.hidden = open;
    if (!open && raw.childElementCount === 0) {
      const block = pre("Loading…", "text-block raw");
      raw.appendChild(block);
      void getJson<{ event: unknown }>(
        `/api/task/${enc(ctx.taskId)}/event/${enc(e.id)}`,
      )
        .then((r) => {
          block.textContent = json(r.event);
        })
        .catch((error: unknown) => {
          block.textContent = `Could not load: ${error instanceof Error ? error.message : String(error)}`;
        });
    }
  });
  return h(
    "li",
    {
      class: `ev ev-${kind} ${flags(e)}`,
      id: anchor,
      tabindex: -1,
      "data-kind": kind,
      "aria-label": `${e.type} at ${stamp(e.time)}`,
    },
    h(
      "span",
      { class: "ev-rail", "aria-hidden": "true" },
      icon(ICON_OF[kind], 13),
    ),
    h("div", { class: "ev-body" }, body(ctx, e), raw),
    h(
      "div",
      { class: "ev-side" },
      h(
        "time",
        { class: "ev-time mono", title: `${stamp(e.time)} · #${e.seq}` },
        clock(e.time),
      ),
      h(
        "a",
        {
          href: `#/task/${ctx.taskId}/${anchor}`,
          class: "ev-link",
          title: "Link to this event",
          "aria-label": `Link to event ${e.id}`,
        },
        icon("link", 12),
      ),
      rawButton,
    ),
  );
}
