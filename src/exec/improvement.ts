/**
 * The stage that proposes an improvement (docs/improve.md): `x-ofs.proposeChange` on a stage whose
 * worker reads a group of like problems of earlier tasks and answers with a finding and one request,
 * or with nothing in common. A person answers at the stage's gate; approving starts the task that
 * makes the change (`src/runtime/approve-proposal.ts`).
 *
 * What the executor asks at each step is here, as for criteria (`proposal.ts`): every function
 * returns nothing for a stage without the setting, so other stages run as before.
 */
import { z } from "zod";
import { changeGate } from "../load/xofs-read-only.js";
import type { Gate, Json, Stage } from "../model/types.js";
import { newEvent, type EventContext, type NewEvent } from "./events.js";
import type {
  ChangeKind,
  ImprovementPayloadMap,
} from "./events/improvement.js";
import { heldIn, logTextOf } from "./log-evidence.js";
import type { Store } from "./store.js";
import { taskNameProblem, TITLE_ASKED, tooLongTitle } from "./task-name.js";

const KINDS = ["factory", "code", "machine", "nothing"] as const;

/** What a proposing stage returns; `title`, `cases` and `request` may be left out for `nothing`. */
const Outputs = z.object({
  kind: z.enum(KINDS),
  finding: z.string(),
  title: z.string().default(""),
  cases: z.array(z.string()).default([]),
  request: z.string().default(""),
});

/** What each kind asks for, as the gate's prompt says it. */
const ASKS = {
  factory: "a change to the factory",
  code: "a change to the code of the repository",
  machine:
    "something to do on this machine; approve once you have done it, no task starts",
} as const satisfies Record<Exclude<ChangeKind, "nothing">, string>;

/** What a proposing stage's turn is told, after the stage's own prompt ("" for any other stage). */
export function changePrompt(stage: Stage, visit: number): string {
  const gate = changeGate(stage);
  if (gate === undefined) return "";
  const again =
    visit > 1
      ? "\n\nA person sent your last proposal back. Their note is under Context above: answer it with a whole new version of the outputs."
      : "";
  return `

## Propose one improvement
The request holds problems of earlier tasks, each with the id of its event. Find what they have in common and what would prevent them. Read what you need. Change no file: another task makes the change, if a person approves it.

Return these outputs:
- \`"kind"\`: one of
  - \`"factory"\`: one change to this factory's files (its prompts, workers, checks, limits), when your workspace holds them;
  - \`"code"\`: one change to the code of the repository;
  - \`"machine"\`: one thing a person does on this machine (a sign-in, a setting, a tool to install), and a change to factory files your workspace does not hold;
  - \`"nothing"\`: the problems have nothing in common that one change would prevent. Say so rather than propose something weak.
- \`"finding"\`: what goes wrong and why, in a few sentences.
- \`"cases"\`: the event ids of the given problems that show it.
- \`"title"\`: the change, as ${TITLE_ASKED}.
- \`"request"\`: for \`factory\` and \`code\`, the whole request of the task that makes the change: what is to be different and why, for someone who has not seen this one. For \`machine\`, what to do, with the exact commands. Leave it out for \`nothing\`.

The new task may not change scorers, benchmarks or automations, and may not loosen a control (remove a check or a gate, widen a permission, raise a limit), so do not ask for that. Title and request are in your own words: text of the log in them is refused.

A person approves, changes or rejects the proposal at gate \`${gate}\`, which opens by itself when you finish.${again}`;
}

type Proposed = z.infer<typeof Outputs>;

/** What is wrong with a proposal that asks for something. */
function askProblem(
  store: Store,
  taskId: string,
  out: Proposed,
): string | undefined {
  const title = tooLongTitle(out.title) ?? taskNameProblem(out.title);
  if (title !== undefined) return `outputs.title: ${title}`;
  if (out.request.trim() === "")
    return `outputs.request is empty: a proposal of kind ${out.kind} says what is to be done`;
  const events = store.eventsOf(taskId, ["task.created", "improvement.asked"]);
  const given = new Set(
    events.flatMap((e) =>
      e.type === "improvement.asked" ? e.payload.cases.map((c) => c.event) : [],
    ),
  );
  if (out.cases.length === 0)
    return "outputs.cases is empty: name the events of the given problems that show the finding";
  const unknown = out.cases.filter((id) => !given.has(id));
  if (unknown.length > 0)
    return `outputs.cases names ${unknown.join(", ")}, which the request does not hold`;
  const log = logTextOf(events);
  if (log === undefined) return undefined;
  for (const key of ["title", "request"] as const) {
    const held = heldIn(log, out[key]);
    if (held !== undefined)
      return `outputs.${key} holds text of another task's log, which stays on this machine: ${JSON.stringify(held)}. Say it in your own words`;
  }
  return undefined;
}

/** Why a proposing stage's outputs are no proposal; undefined when they are, and for any other stage. */
export function changeProblem(
  store: Store,
  taskId: string,
  stage: Stage,
  outputs: Json,
): string | undefined {
  if (changeGate(stage) === undefined) return undefined;
  const read = Outputs.safeParse(outputs);
  if (!read.success)
    return `the outputs are no proposal: ${z.prettifyError(read.error)}`;
  if (read.data.finding.trim() === "")
    return "outputs.finding is empty: say what goes wrong and why";
  if (read.data.kind === "nothing") return undefined;
  return askProblem(store, taskId, read.data);
}

/** The gate that does not open: a proposing stage that found nothing in common waits for nobody. */
export function gateNotNeeded(stage: Stage, outputs: Json): string[] {
  const gate = changeGate(stage);
  const read = Outputs.safeParse(outputs);
  return gate !== undefined && read.success && read.data.kind === "nothing"
    ? [gate]
    : [];
}

/** `improvement.proposed` of a proposing stage whose outputs were accepted. */
export function changeRecorded(
  stage: Stage,
  visit: number,
  outputs: Json,
  context: Partial<EventContext>,
): NewEvent[] {
  const gate = changeGate(stage);
  if (gate === undefined) return [];
  const { kind, finding, title, cases, request } = Outputs.parse(outputs);
  const payload: ImprovementPayloadMap["improvement.proposed"] = {
    visit,
    kind,
    title: title.trim(),
    finding: finding.trim(),
    cases: [...new Set(cases)],
  };
  if (kind !== "nothing") {
    payload.request = request.trim();
    payload.gate = gate;
  }
  return [newEvent("improvement.proposed", payload, context)];
}

/** `needs_gate` for the gate of a proposal is refused: it opens by itself. */
export function refuseChangeGate(
  stage: Stage,
  gate: string,
): string | undefined {
  if (changeGate(stage) !== gate) return undefined;
  return `gate ${gate} answers your proposal; it opens by itself when you finish the stage. Finish the stage instead of asking for it`;
}

/** The prompt of the gate of a proposal: the gate's own, then the proposal. */
export function changeGatePrompt(
  store: Store,
  taskId: string,
  stage: Stage,
  gate: Gate,
): string | undefined {
  if (changeGate(stage) !== gate.name) return undefined;
  const last = store.eventsOf(taskId, ["improvement.proposed"]).at(-1);
  if (last?.type !== "improvement.proposed") return undefined;
  const { title, finding, kind, request = "" } = last.payload;
  const asks = kind === "nothing" ? "nothing" : ASKS[kind];
  return `${gate.prompt.trim()}\n\n${title}\n\nWhat was found:\n${finding}\n\nIt asks for ${asks}:\n${request}`;
}
