import type { EffectiveFactory, Stage } from "../model/types.js";
import type { OfsEvent, ScoreTarget, TextRef } from "../exec/events.js";
import { BlueprintIndex } from "../exec/graph.js";
import type { Store, TaskRecord } from "../exec/store.js";

/**
 * The evidence a scorer's judge reads, built from the task's event log and transcript: the turns,
 * outputs, check results and gate answers of one worker, one stage, or the whole task. Never
 * environment values (the runtime does not log them), and never earlier scores or judge turns.
 */

/** Per text: keep the head and tail of anything longer. */
export const EVIDENCE_TEXT_LIMIT = 6000;
/** The whole evidence is cut at this many characters. */
export const EVIDENCE_TOTAL_LIMIT = 80_000;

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
    switch (e.type) {
      case "turn.completed": {
        if (e.payload.kind === "judge") break;
        turn += 1;
        const about = [
          e.payload.kind,
          e.stage && `stage \`${e.stage}\``,
          e.payload.gate && `gate \`${e.payload.gate}\``,
        ]
          .filter(Boolean)
          .join(", ");
        lines.push(
          `### Turn ${turn}: ${about} by worker \`${e.worker ?? "?"}\` (attempt ${e.payload.attempt})`,
        );
        lines.push(
          "Runtime to agent:",
          ...fence(
            clip(read(store, e.payload.prompt), EVIDENCE_TEXT_LIMIT / 2),
          ),
        );
        lines.push(
          "Agent reply:",
          ...fence(clip(read(store, e.payload.reply), EVIDENCE_TEXT_LIMIT)),
          "",
        );
        break;
      }
      case "output.rejected":
        lines.push(
          `- Result of stage \`${e.stage ?? "?"}\` rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`,
        );
        break;
      case "output.accepted":
        lines.push(
          `### Outputs accepted for stage \`${e.stage ?? "?"}\` (visit ${e.payload.visit})`,
          ...fence(JSON.stringify(e.payload.outputs, null, 2), "json"),
          "",
        );
        break;
      case "check.ran":
        lines.push(
          `### Check \`${e.payload.name}\` of stage \`${e.stage ?? "?"}\`: ${e.payload.passed ? "passed" : `failed (exit ${e.payload.exitCode ?? "none"}${e.payload.timedOut ? ", timed out" : ""})`}`,
          `Command: \`${e.payload.command}\``,
          ...fence(
            clip(read(store, e.payload.output), EVIDENCE_TEXT_LIMIT / 2),
          ),
          "",
        );
        break;
      case "bench.check.ran":
        lines.push(
          `### Benchmark check \`${e.payload.name}\`: ${e.payload.passed ? "passed" : `failed (exit ${e.payload.exitCode ?? "none"})`}`,
          ...fence(
            clip(read(store, e.payload.output), EVIDENCE_TEXT_LIMIT / 2),
          ),
          "",
        );
        break;
      case "gate.opened":
        lines.push(
          `- Gate \`${e.payload.gate}\` of stage \`${e.stage ?? "?"}\` opened: ${e.payload.question ?? e.payload.prompt}`,
        );
        break;
      case "gate.answered": {
        const answer = [
          e.payload.choice && `choice "${e.payload.choice}"`,
          e.payload.text !== undefined &&
            `text ${JSON.stringify(e.payload.text)}`,
        ]
          .filter(Boolean)
          .join(", ");
        lines.push(
          `- Gate \`${e.payload.gate}\` answered by ${e.payload.by} (${e.payload.channel}): ${answer}`,
        );
        break;
      }
      default:
        break;
    }
  }
  if (turn === 0)
    lines.push("(No agent turns of this target were recorded.)", "");
  lines.push(
    `### Task status: ${task.status}${task.failureReason ? ` (${task.failureReason})` : ""}`,
  );
  return clip(lines.join("\n"), EVIDENCE_TOTAL_LIMIT);
}
