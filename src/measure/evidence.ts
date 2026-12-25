import type { EffectiveFactory, Stage } from "../model/types.js";
import { isCheckRun } from "../exec/check-runs.js";
import type {
  EventOf,
  OfsEvent,
  ScoreTarget,
  TextRef,
} from "../exec/events.js";
import { BlueprintIndex } from "../exec/graph.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { readReviewContext } from "../review/evidence.js";
import { reviewStagesOf } from "../review/rounds.js";

/**
 * The evidence a scorer's judge reads: the request, the acceptance criteria, the change
 * (`code.ts`), and from the task's event log what the agents of one worker, one stage or the whole
 * task said, with the check results. Never environment values (the runtime does not log them), and
 * no other verdict on the work: no gate and its answer, no review, no earlier score, no routing
 * decision, nothing of a delivery and not how the task ended (docs/measure.md, "What the judge
 * reads").
 */

/** Per text: keep the head and tail of anything longer. */
const EVIDENCE_TEXT_LIMIT = 6000;
/** What the agents said and the checks gave is cut at this many characters together. */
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

/**
 * The stages whose results say what became of the work and are not the work: the reviews, the
 * deliveries and the stages that ran a command (a landing, say). The log alone tells them.
 */
function verdictStages(events: readonly OfsEvent[]): Set<string> {
  const out = new Set(reviewStagesOf(events));
  for (const e of events) {
    if (e.stage === undefined) continue;
    const delivers =
      e.type.startsWith("deliver.") ||
      (e.type === "turn.started" && e.payload.deliver === true);
    if (delivers || e.type === "command.started") out.add(e.stage);
  }
  return out;
}

/** A finished turn of a stage: a judge's, a title's and the routing decisions' are none. */
const isStageTurn = (e: OfsEvent): e is EventOf<"turn.completed"> =>
  e.type === "turn.completed" && e.payload.kind === "stage";

/**
 * The last commit of the work and the turn that made it: the last one of its stage before it. The
 * runtime commits a stage's work when the stage is done, after the gates of the stage.
 */
function lastCommit(events: readonly OfsEvent[]) {
  const commit = events.findLast((e) => e.type === "workspace.committed");
  if (commit === undefined) return undefined;
  const turn = events
    .filter(isStageTurn)
    .findLast((e) => e.stage === commit.stage && e.seq < commit.seq);
  return { commit, turn };
}

/**
 * Where the work ended: the first answer at a gate, review or delivery after the turn that made the
 * last commit. What an agent says after it (a closing report) tells what was decided. Without a
 * commit of the runtime nothing tells work from a report, so it is the last of them.
 */
function workEnd(
  events: readonly OfsEvent[],
  verdicts: ReadonlySet<string>,
): number {
  const decides = (e: OfsEvent) =>
    e.type === "gate.answered" ||
    (e.stage !== undefined && verdicts.has(e.stage));
  const last = lastCommit(events);
  const from = (last?.turn ?? last?.commit)?.seq;
  const end =
    from === undefined
      ? events.findLast(decides)
      : events.find((e) => e.seq > from && decides(e));
  return end?.seq ?? Number.POSITIVE_INFINITY;
}

/** The events of the target a judge is told of, and the stages whose name would tell a verdict. */
interface Told {
  events: OfsEvent[];
  verdicts: ReadonlySet<string>;
}

/**
 * The target's events without the other verdicts on the work, whatever the target is; the checks
 * all stay. Of a worker or a stage that only reviewed or reported, no word is left.
 */
function toldEvents(
  factory: EffectiveFactory,
  events: readonly OfsEvent[],
  target: ScoreTarget,
): Told {
  const own = events.filter(matcher(factory, target));
  const verdicts = verdictStages(events);
  const end = workEnd(events, verdicts);
  const isWork = (e: OfsEvent) =>
    e.seq < end && (e.stage === undefined || !verdicts.has(e.stage));
  return {
    events: own.filter((e) =>
      e.type === "check.ran" ? isCheckRun(e) : isWork(e),
    ),
    verdicts,
  };
}

/** The agent that did the work of a target, as its turns ran. */
export interface DoneBy {
  adapter: string;
  model: string;
}

/**
 * The adapter and model that did the target's work: of the last turn before its last commit, else
 * of its last turn; for a target that only reviewed or reported, those of the whole task's work.
 * Undefined when no agent worked on the task.
 */
export function doneBy(
  factory: EffectiveFactory,
  events: readonly OfsEvent[],
  target: ScoreTarget,
): DoneBy | undefined {
  const told = toldEvents(factory, events, target).events;
  const ran = lastCommit(told)?.turn ?? told.findLast(isStageTurn);
  if (ran === undefined && target.kind !== "task")
    return doneBy(factory, events, { kind: "task" });
  return ran?.adapter === undefined || ran.model === undefined
    ? undefined
    : { adapter: ran.adapter, model: ran.model };
}

/**
 * The lines of one agent turn of the target: what the agent replied. What the runtime asked is left
 * out, because a prompt repeats the outputs of reviews and the answers at gates.
 */
function turnLines(
  store: Store,
  e: EventOf<"turn.completed">,
  turn: number,
): string[] {
  const stage = e.stage === undefined ? "" : `stage \`${e.stage}\` `;
  return [
    `### Turn ${turn}: ${stage}by worker \`${e.worker ?? "?"}\` (attempt ${e.payload.attempt})`,
    ...fence(clip(read(store, e.payload.reply), EVIDENCE_TEXT_LIMIT)),
    "",
  ];
}

function checkLines(
  store: Store,
  e: EventOf<"check.ran">,
  verdicts: ReadonlySet<string>,
): string[] {
  const p = e.payload;
  const stage =
    e.stage === undefined || verdicts.has(e.stage)
      ? ""
      : ` of stage \`${e.stage}\``;
  return [
    `### Check \`${p.name}\`${stage}: ${p.passed ? "passed" : `failed (exit ${p.exitCode ?? "none"}${p.timedOut ? ", timed out" : ""})`}`,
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

/** The lines of an event of the target other than an agent turn; none for the events judges do not read. */
function eventLines(
  store: Store,
  e: OfsEvent,
  verdicts: ReadonlySet<string>,
): string[] {
  switch (e.type) {
    case "output.rejected":
      return [
        `- Result of stage \`${e.stage ?? "?"}\` rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`,
      ];
    case "output.accepted":
      return [
        `### Outputs of stage \`${e.stage ?? "?"}\` (visit ${e.payload.visit})`,
        ...fence(JSON.stringify(e.payload.outputs, null, 2), "json"),
        "",
      ];
    case "check.ran":
      return checkLines(store, e, verdicts);
    case "bench.check.ran":
      return benchCheckLines(store, e);
    default:
      return [];
  }
}

/** The acceptance criteria in force, without who set them or when. */
function criteriaLines(events: readonly OfsEvent[], request: string): string[] {
  const { criteria, criteriaSource } = readReviewContext(events, request);
  return [
    "### Acceptance criteria",
    ...(criteriaSource === "request"
      ? ["None were given: the change is to do what the request asks."]
      : criteria.map(
          (c) =>
            `- \`${c.id ?? "?"}\` ${c.text.trim().split("\n").join("\n  ")}`,
        )),
    "",
  ];
}

export function buildEvidence(input: {
  factory: EffectiveFactory;
  store: Store;
  task: TaskRecord;
  target: ScoreTarget;
  /** The change as the judge is shown it, or that it cannot be (`code.ts`). */
  change?: string;
}): string {
  const { store, task, target } = input;
  const all = store.events(task.id);
  const { events, verdicts } = toldEvents(input.factory, all, target);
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
    ...criteriaLines(all, task.request),
  ];
  // The change has a limit of its own and says itself what was cut, so it is not cut again here.
  if (input.change !== undefined) lines.push(input.change, "");
  const account: string[] = [];
  let turn = 0;
  for (const e of events) {
    if (isStageTurn(e)) {
      turn += 1;
      account.push(...turnLines(store, e, turn));
    } else account.push(...eventLines(store, e, verdicts));
  }
  if (turn === 0)
    account.push(
      "(There are no words of an agent to give for this target.)",
      "",
    );
  lines.push(
    "### What the agents said, and the checks",
    "An agent's words are claims. A check's result is what the runtime saw.",
    "",
    clip(account.join("\n"), EVIDENCE_TOTAL_LIMIT),
  );
  return lines.join("\n");
}
