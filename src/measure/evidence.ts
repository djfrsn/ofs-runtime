import type { EffectiveFactory, Stage } from "../model/types.js";
import type {
  EventOf,
  OfsEvent,
  ScoreTarget,
  TextRef,
} from "../exec/events.js";
import { BlueprintIndex } from "../exec/graph.js";
import { answerSource } from "../exec/run-to.js";
import type { Store, TaskRecord } from "../exec/store.js";

/**
 * The evidence a scorer's judge reads, built from the task's event log and transcript: the turns,
 * outputs, check results and gate answers of one worker, one stage, or the whole task. Never
 * environment values (the runtime does not log them), and never earlier scores or judge turns.
 */

/** Per text: keep the head and tail of anything longer. */
const EVIDENCE_TEXT_LIMIT = 6000;
/** The whole evidence is cut at this many characters. */
const EVIDENCE_TOTAL_LIMIT = 80_000;

export function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const half = Math.floor((limit - 40) / 2);
  return `${text.slice(0, half)}\n[... ${text.length - 2 * half} characters left out ...]\n${text.slice(-half)}`;
}

function read(store: Store, ref: TextRef): string {
  try {
    return store.readText(ref);
  } catch {
    return (
      ref.text ??
      `${ref.excerpt?.head ?? ""}\n[...]\n${ref.excerpt?.tail ?? ""}`
    );
  }
}

function fence(text: string, lang = "text"): string[] {
  const body = text.trimEnd();
  const ticks = body.includes("```") ? "````" : "```";
  return [`${ticks}${lang}`, body, ticks];
}

/** Stage names a stage target covers: the stage itself and, for a nested scope, every stage inside it. */
function stagesUnder(factory: EffectiveFactory, name: string): Set<string> {
  const out = new Set<string>([name]);
  if (!factory.blueprint) return out;
  let stage: Stage;
  try {
    stage = BlueprintIndex.of(factory).stage(name);
  } catch {
    return out;
  }
  const walk = (s: Stage): void => {
    out.add(s.name);
    if (s.kind === "scope")
      for (const inner of Object.values(s.scope.stages)) walk(inner);
  };
  walk(stage);
  return out;
}

/** Does this event belong to the target? */
function matcher(
  factory: EffectiveFactory,
  target: ScoreTarget,
): (e: OfsEvent) => boolean {
  if (target.kind === "worker") return (e) => e.worker === target.name;
  if (target.kind === "stage") {
    const stages = stagesUnder(factory, target.name ?? "");
    return (e) =>
      e.stage !== undefined &&
      stages.has(e.stage) &&
      !(e.type === "turn.completed" && e.payload.kind !== "stage");
  }
  return () => true;
}

/** True when the task did work that the target covers (a turn of the worker, or a visit of the stage). */
export function targetApplies(
  factory: EffectiveFactory,
  events: readonly OfsEvent[],
  target: ScoreTarget,
): boolean {
  if (target.kind === "task") return true;
  if (target.kind === "worker")
    return events.some(
      (e) =>
        e.type === "turn.completed" &&
        e.payload.kind !== "judge" &&
        e.worker === target.name,
    );
  const stages = stagesUnder(factory, target.name ?? "");
  return events.some(
    (e) =>
      e.type === "stage.started" &&
      e.stage !== undefined &&
      stages.has(e.stage),
  );
}

/** The lines of one agent turn of the target: what the runtime asked and what the agent replied. */
function turnLines(
  store: Store,
  e: EventOf<"turn.completed">,
  turn: number,
): string[] {
  const about = [
    e.payload.kind,
    e.stage && `stage \`${e.stage}\``,
    e.payload.gate && `gate \`${e.payload.gate}\``,
  ]
    .filter(Boolean)
    .join(", ");
  return [
    `### Turn ${turn}: ${about} by worker \`${e.worker ?? "?"}\` (attempt ${e.payload.attempt})`,
    "Runtime to agent:",
    ...fence(clip(read(store, e.payload.prompt), EVIDENCE_TEXT_LIMIT / 2)),
    "Agent reply:",
    ...fence(clip(read(store, e.payload.reply), EVIDENCE_TEXT_LIMIT)),
    "",
  ];
}

function checkLines(store: Store, e: EventOf<"check.ran">): string[] {
  const p = e.payload;
  return [
    `### Check \`${p.name}\` of stage \`${e.stage ?? "?"}\`: ${p.passed ? "passed" : `failed (exit ${p.exitCode ?? "none"}${p.timedOut ? ", timed out" : ""})`}`,
    `Command: \`${p.command}\``,
    ...fence(clip(read(store, p.output), EVIDENCE_TEXT_LIMIT / 2)),
    "",
  ];
}

function benchCheckLines(
  store: Store,
  e: EventOf<"bench.check.ran">,
): string[] {
  const p = e.payload;
  return [
    `### Benchmark check \`${p.name}\`: ${p.passed ? "passed" : `failed (exit ${p.exitCode ?? "none"})`}`,
    ...fence(clip(read(store, p.output), EVIDENCE_TEXT_LIMIT / 2)),
    "",
  ];
}

function gateAnsweredLine(e: EventOf<"gate.answered">): string {
  const answer = [
    e.payload.choice && `choice "${e.payload.choice}"`,
    e.payload.text !== undefined && `text ${JSON.stringify(e.payload.text)}`,
  ]
    .filter(Boolean)
    .join(", ");
  return `- Gate \`${e.payload.gate}\` answered by ${answerSource(e.payload)} (${e.payload.channel}): ${answer}`;
}

/** The lines of an event of the target other than an agent turn; none for the events judges do not read. */
function eventLines(store: Store, e: OfsEvent): string[] {
  switch (e.type) {
    case "output.rejected":
      return [
        `- Result of stage \`${e.stage ?? "?"}\` rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`,
      ];
    case "output.accepted":
      return [
        `### Outputs accepted for stage \`${e.stage ?? "?"}\` (visit ${e.payload.visit})`,
        ...fence(JSON.stringify(e.payload.outputs, null, 2), "json"),
        "",
      ];
    case "check.ran":
      return checkLines(store, e);
    case "bench.check.ran":
      return benchCheckLines(store, e);
    case "gate.opened":
      return [
        `- Gate \`${e.payload.gate}\` of stage \`${e.stage ?? "?"}\` opened: ${e.payload.question ?? e.payload.prompt}`,
      ];
    case "gate.answered":
      return [gateAnsweredLine(e)];
    default:
      return [];
  }
}

export function buildEvidence(input: {
  factory: EffectiveFactory;
  store: Store;
  task: TaskRecord;
  target: ScoreTarget;
}): string {
  const { store, task, target } = input;
  const events = store.events(task.id);
  const belongs = matcher(input.factory, target);
  const what =
    target.kind === "task"
      ? "the whole task"
      : `${target.kind} \`${target.name ?? ""}\``;
  const lines: string[] = [
    `You are judging ${what} of task ${task.id}.`,
    "",
    "### Task request",
    ...fence(clip(task.request, EVIDENCE_TEXT_LIMIT)),
    "",
  ];
  let turn = 0;
  for (const e of events) {
    if (!belongs(e)) continue;
    if (e.type === "turn.completed") {
      // Judge turns are never evidence, nor is the one that wrote the task's title.
      if (e.payload.kind === "judge" || e.payload.kind === "title") continue;
      turn += 1;
      lines.push(...turnLines(store, e, turn));
    } else {
      lines.push(...eventLines(store, e));
    }
  }
  if (turn === 0)
    lines.push("(No agent turns of this target were recorded.)", "");
  lines.push(
    `### Task status: ${task.status}${task.failureReason ? ` (${task.failureReason})` : ""}`,
  );
  return clip(lines.join("\n"), EVIDENCE_TOTAL_LIMIT);
}
