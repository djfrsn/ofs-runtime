/**
 * The stage that checks a change after it was merged (docs/review.md, "An agent that checks after
 * the merge"): `x-ofs.checkMerged` on a stage whose worker tries to break the change of a finished
 * task. It answers in two steps of one conversation. In the first it has not seen the review; its
 * answer is written into the log of the task it checks at once, and nothing it says later changes
 * the result or a finding. In the second it is shown the review, and says of each of its findings
 * what the reviewer had said of it.
 *
 * What the executor asks at each step is here, as for a proposal (`improvement.ts`): every function
 * returns nothing for a stage without the setting. Which step it is comes from the logs alone.
 */
import { checksMerged } from "../load/xofs-read-only.js";
import type { Json, Stage } from "../model/types.js";
import type { Actor } from "./actor.js";
import type { IntervenedBy, PayloadMap } from "./events.js";
import type { QaChecker, QaReviewed } from "./events/qa.js";
import { qaChecks, type QaCheck } from "./qa.js";
import {
  First,
  firstAsk,
  MAX_REVIEWED,
  outputsProblem,
  Second,
} from "./qa-answers.js";
import { type QaAsk, QaError } from "./qa-ask.js";
import { checkBrief, comparePrompt, reviewOf } from "./qa-prompts.js";
import { writeQa } from "./qa-write.js";
import type { Store } from "./store.js";

type Asked = PayloadMap["qa.asked"];
type Assigned = PayloadMap["qa.assigned"];
type Recorded = PayloadMap["qa.recorded"];

/** What the task is to check; undefined for any stage but the one that checks. */
const askedOf = (
  store: Store,
  taskId: string,
  stage: Stage,
): Asked | undefined =>
  checksMerged(stage)
    ? store.eventsOf(taskId, ["qa.asked"])[0]?.payload
    : undefined;

/** What this QA task recorded first of the task it checks: the answer that stands. */
const firstAnswer = (
  store: Store,
  taskId: string,
  { task }: Asked,
): Recorded | undefined =>
  store
    .eventsOf(task, ["qa.recorded"])
    .find(({ payload }) => payload.checker?.task === taskId)?.payload;

/** Who checks in this QA task; undefined for any other stage, and until the stage was entered. */
export const checkerOf = (
  store: Store,
  taskId: string,
  stage: Stage,
): Assigned | undefined =>
  checksMerged(stage)
    ? store.eventsOf(taskId, ["qa.assigned"]).at(-1)?.payload
    : undefined;

/** Why the stage cannot start: nothing but `ofs qa check` says what is to be checked. */
export function checkStartRefusal(
  store: Store,
  taskId: string,
  stage: Stage,
): string | undefined {
  if (!checksMerged(stage) || askedOf(store, taskId, stage) !== undefined)
    return undefined;
  return `stage ${stage.name} checks a merged change, and this task names none: start one with ofs qa check <task>`;
}

/** The log of the task that is checked, for the choice of who checks it. */
export const checkedEvents = (store: Store, taskId: string, stage: Stage) =>
  store.events(askedOf(store, taskId, stage)?.task ?? taskId);

/** What the first step is told after the stage's own prompt ("" for any other stage). */
export function checkPrompt(
  store: Store,
  taskId: string,
  stage: Stage,
): string {
  const asked = askedOf(store, taskId, stage);
  return asked === undefined ? "" : checkBrief(asked);
}

/** The second step's prompt when the first answer is recorded already: the stage was entered again. */
export function checkAgainPrompt(
  store: Store,
  taskId: string,
  stage: Stage,
): string | undefined {
  const asked = askedOf(store, taskId, stage);
  const first = asked && firstAnswer(store, taskId, asked);
  return asked && first && comparePrompt(store, asked, first);
}

/** Why the outputs are no answer to the step they are for; undefined when they are, and for any other stage. */
export function checkProblem(
  store: Store,
  taskId: string,
  stage: Stage,
  outputs: Json,
): string | undefined {
  const asked = askedOf(store, taskId, stage);
  if (asked === undefined) return undefined;
  const first = firstAnswer(store, taskId, asked);
  if (first !== undefined)
    return secondProblem(
      outputs,
      first.findings.length,
      reviewOf(store, asked.task)?.blocking.length ?? 0,
    );
  const read = First.safeParse(outputs);
  if (!read.success) return outputsProblem(read.error);
  try {
    firstAsk(read.data, asked);
    return undefined;
  } catch (error) {
    if (error instanceof QaError) return error.message;
    throw error;
  }
}

/** What is wrong with the second answer: it marks `own` findings, and may look at `blocking` others. */
function secondProblem(
  outputs: Json,
  own: number,
  blocking: number,
): string | undefined {
  const read = Second.safeParse(outputs);
  if (!read.success)
    return `${outputsProblem(read.error)}\nThe result and the findings were recorded before you saw the review, and stay as they are`;
  const { marks, reviewed } = read.data;
  const marked = marks.map(({ finding }) => finding).toSorted((a, b) => a - b);
  if (marked.length !== own || marked.some((n, i) => n !== i + 1))
    return `\`marks\` must hold each of your findings once, by its number (${own === 0 ? "you have none" : `1 to ${own}`})`;
  const looked = new Set(reviewed.map(({ finding }) => finding));
  if (
    looked.size !== reviewed.length ||
    [...looked].some((n) => n < 1 || n > blocking)
  )
    return `\`reviewed\` names at most ${MAX_REVIEWED} findings the reviewer blocked on, each once, by their numbers (${blocking === 0 ? "there are none" : `1 to ${blocking}`})`;
  return undefined;
}

/** What the accepted answer of a step does. */
interface Answered {
  /** Writes it into the log of the checked task; to be called in the transaction of the step. */
  write: () => void;
  /** The prompt of the step that follows; absent when the stage is done. */
  next?: string;
}

/** What an accepted answer does; undefined for any other stage. `role` names the agent. */
export function checkAnswered(
  store: Store,
  taskId: string,
  stage: Stage,
  { outputs, role = "qa" }: { outputs: Json; role: string | undefined },
): Answered | undefined {
  const asked = askedOf(store, taskId, stage);
  const assigned = checkerOf(store, taskId, stage);
  if (asked === undefined || assigned === undefined) return undefined;
  const actor: Actor = { kind: "agent", name: role, via: "runtime" };
  const who: IntervenedBy = { by: "agent", channel: "runtime", actor };
  const first = firstAnswer(store, taskId, asked);
  if (first !== undefined) {
    const answer = Second.parse(outputs);
    return { write: () => compare(store, asked.task, { first, answer, who }) };
  }
  const ask = firstAsk(First.parse(outputs), asked);
  const { adapter, model, reasoningLevel, independence, reviewed } = assigned;
  const checker: QaChecker = {
    task: taskId,
    adapter,
    model,
    independence,
    reviewed,
  };
  if (reasoningLevel !== undefined) checker.reasoningLevel = reasoningLevel;
  const answered: Answered = {
    write: () => {
      writeQa(store, asked.task, ask, { who, checker });
    },
  };
  const next = comparePrompt(store, asked, ask);
  if (next !== undefined) answered.next = next;
  return answered;
}

/** Whether the check still says what the checker recorded; else somebody has corrected it. */
const unchanged = (now: QaCheck, first: Recorded): boolean =>
  now.result === first.result &&
  JSON.stringify(now.findings) === JSON.stringify(first.findings);

/**
 * Writes the marks on the check as it stands. A check somebody corrected meanwhile is left alone:
 * the marks are of other findings then, and stay in the QA task's own log.
 */
function compare(
  store: Store,
  task: string,
  {
    first,
    answer: { marks, reviewed },
    who,
  }: { first: Recorded; answer: Second; who: IntervenedBy },
): void {
  const { cycle } = first;
  const now = qaChecks(store, task).find((one) => one.cycle === cycle);
  if (now === undefined || !unchanged(now, first)) return;
  const blocking = reviewOf(store, task)?.blocking ?? [];
  const compared = reviewed.flatMap(({ finding, verdict, shown }) => {
    const of = blocking[finding - 1];
    if (of === undefined) return [];
    const { description: what, file, line } = of;
    const one: QaReviewed = { what, file, line, verdict, shown };
    return [one];
  });
  const ask: QaAsk = {
    result: now.result,
    findings: now.findings.map((finding, i) => {
      const mark = marks.find((one) => one.finding === i + 1);
      return mark === undefined ? finding : { ...finding, review: mark.review };
    }),
    replaces: cycle,
  };
  for (const key of ["commit", "note", "run"] as const)
    if (now[key] !== undefined) ask[key] = now[key];
  writeQa(store, task, ask, { who, compared });
}
