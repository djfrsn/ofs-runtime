/**
 * Acceptance criteria proposed by the factory itself (docs/review.md, "Criteria the factory
 * proposes"). A factory that says `x-ofs.request.criteria: proposed` takes a request without
 * criteria: the task then starts at the stage that sets `x-ofs.proposeCriteria`, whose worker
 * (by convention the foreman) returns a list, and a person approves or changes it at that
 * stage's gate. A task that was given criteria never enters the stage.
 *
 * What the executor asks at each step is here, as for proof (`src/proof/hooks.ts`): every
 * function returns nothing for a stage without the setting, so other factories run as before.
 */
import { z } from "zod";
import { isObject } from "../load/json.js";
import type { EffectiveFactory, Gate, Json, Stage } from "../model/types.js";
import { CRITERIA_EVENTS, criteriaProposal } from "./answerer.js";
import { criteriaAfter, criteriaLimit, criteriaOfEntries } from "./criteria.js";
import { newEvent, type EventContext, type NewEvent } from "./events.js";
import type { ProposalPayloadMap } from "./proposal-types.js";
import { proposalSettings } from "../load/xofs-read-only.js";
import type { Store } from "./store.js";

/** The key of a proposing stage's outputs that holds the list: one text per criterion. */
const KEY = "criteria";
/** How often a proposing stage with a gate is asked again before the person writes the list. */
const RETRIES = 1;

const Texts = z.array(z.string());

/** The list of texts `value` is; none when it is anything else. */
function strings(value: Json | undefined): string[] {
  return Texts.safeParse(value).data ?? [];
}

/** What a proposing stage's turn is told, after the stage's own prompt ("" for any other stage). */
export function proposalPrompt(
  factory: Pick<EffectiveFactory, "ext">,
  stage: Stage,
  visit: number,
): string {
  const settings = proposalSettings(stage);
  if (settings === undefined) return "";
  const after =
    settings.gate === undefined
      ? "They are in force as you return them: the change is built and reviewed against them."
      : `A person approves or changes the list at gate \`${settings.gate}\` before any work starts.`;
  const again =
    visit > 1
      ? "\nAn earlier list of yours was not approved. The answer is under Context above: propose a list that takes it up."
      : "";
  return `

## Propose the acceptance criteria
This task was started without acceptance criteria. Propose them from the request and from what you read in the repository. Change no file.
- Cover what the request asks for and nothing it does not ask for: as few criteria as that takes, at most ${criteriaLimit(factory.ext)}.
- Return them in your outputs under \`"${KEY}"\`: a list of strings, one criterion each, without numbers. The runtime gives each its id (\`AC1\`, \`AC2\`, ...).

How to write one, unless this stage's own prompt asks for another form or another rule; then follow that prompt:
- A criterion is a black box. It states one outcome someone can observe from outside the code (a person on a page, a caller of a command or an API, an operator reading a log or the forge), never an instruction to whoever builds or reviews the change.
- It names no test to write, no file to change, no command to run as a check, no way to measure, and nothing the summary must say. Those belong to the request.
- An internal change (speed, a refactor, a test's shape) is stated one level up: what stays true and what gets better, as someone outside would notice it.
- An instruction, so not a criterion: "Add an index to the orders table and a test that the query is fast." The same as an outcome: "Given a shop with 100,000 orders, when a person opens the list of orders, then it shows within a second."
- The form is given/when/then: "Given <a situation>, when <something is done>, then <what must hold>". Who wants it and why ("As a ..., I want ..., so that ...") may lead it where that helps.

${after}${again}`;
}

/**
 * Why a proposing stage's outputs hold no list the task can take: not a list of texts, none, too
 * many, or a text that is too long. How a text is worded is never a reason: the brief advises a
 * form, and the factory's prompt may ask for another. Undefined when they do, and for any other
 * stage.
 */
export function proposalProblem(
  factory: Pick<EffectiveFactory, "ext">,
  stage: Stage,
  outputs: Json,
): string | undefined {
  if (proposalSettings(stage) === undefined) return undefined;
  const list = isObject(outputs) ? outputs[KEY] : undefined;
  const texts = strings(list);
  if (!Texts.safeParse(list).success)
    return `outputs.${KEY} must be a list of strings, one acceptance criterion each`;
  const { problem, criteria = [] } = criteriaOfEntries(texts);
  if (problem !== undefined) return `outputs.${KEY}: the list ${problem}`;
  const max = criteriaLimit(factory.ext);
  if (criteria.length > max)
    return `outputs.${KEY}: ${criteria.length} criteria are more than a task of this factory may have (${max})`;
  return undefined;
}

/**
 * Whether a refused result of this attempt ends the asking: a proposing stage with a gate is
 * asked once more, and then its gate opens with nothing proposed, for the person to write the list.
 */
export function proposalGivenUp(stage: Stage, attempt: number): boolean {
  return proposalSettings(stage)?.gate !== undefined && attempt > RETRIES;
}

/** The outputs a proposing stage ends with when its worker gave no valid list: none, and why. */
export function noProposal(reason: string): Json {
  return { [KEY]: [], problem: reason };
}

/**
 * `criteria.proposed` of a proposing stage whose outputs were accepted: the list with the ids it
 * has in this task (`criteriaAfter`, as for a list a person gives), or an empty one and why.
 */
export function proposalRecorded(
  at: {
    store: Store;
    taskId: string;
    visit: number;
    role?: string | undefined;
  },
  factory: Pick<EffectiveFactory, "ext">,
  stage: Stage,
  outputs: Json,
  context: Partial<EventContext>,
): NewEvent[] {
  const settings = proposalSettings(stage);
  if (settings === undefined) return [];
  const problem = proposalProblem(factory, stage, outputs);
  const said = isObject(outputs) ? outputs["problem"] : undefined;
  const texts =
    problem === undefined && isObject(outputs) ? strings(outputs[KEY]) : [];
  const after = criteriaAfter(
    at.store.eventsOf(at.taskId, CRITERIA_EVENTS),
    criteriaOfEntries(texts).criteria ?? [],
  );
  const payload: ProposalPayloadMap["criteria.proposed"] = {
    visit: at.visit,
    criteria: after.criteria,
    criteriaOps: after.ops,
  };
  if (at.role !== undefined) payload.role = at.role;
  if (settings.gate !== undefined) {
    payload.gate = settings.gate;
    payload.approve = settings.approve;
  }
  if (problem !== undefined)
    payload.problem = z.string().safeParse(said).data ?? problem;
  return [newEvent("criteria.proposed", payload, context)];
}

/** `needs_gate` for the approving gate is refused: it opens by itself once the list is recorded. */
export function refuseProposalGate(
  stage: Stage,
  gate: string,
): string | undefined {
  if (proposalSettings(stage)?.gate !== gate) return undefined;
  return `gate ${gate} approves the proposed criteria; it opens by itself when you finish the stage with the list in "${KEY}". Finish the stage instead of asking for it`;
}

/** The prompt of the approving gate: the gate's own, then the proposed list and who proposed it. */
export function proposalGatePrompt(
  store: Store,
  taskId: string,
  stage: Stage,
  gate: Gate,
): string | undefined {
  const settings = proposalSettings(stage);
  if (settings?.gate !== gate.name) return undefined;
  const offer = criteriaProposal(store.eventsOf(taskId, CRITERIA_EVENTS));
  if (offer === undefined) return undefined;
  const approve = settings.approve.join(" or ");
  const list = offer.criteria.map((c) => `  ${c.id}: ${c.text}`);
  const how = `with --criteria <file> for a whole list, or with --add-criterion <text>, --remove-criterion <id>, --change-criterion <id>=<text>`;
  const body =
    list.length === 0
      ? `No acceptance criteria are proposed: ${offer.by} returned no list the task can take (${offer.problem ?? "no reason recorded"}). Write them yourself: answer ${approve} ${how}.`
      : `Acceptance criteria proposed by ${offer.by}:\n${list.join("\n")}\nAnswer ${approve} to put them in force as they are, or ${approve} ${how}.`;
  return `${gate.prompt.trim()}\n\n${body}`;
}
