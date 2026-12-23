/**
 * Recorded decisions (`x-ofs.decisions: true` on a leaf stage, docs/execution.md): the stage's
 * outputs carry a list `decisions` of what the request did not settle, each with what was
 * unclear, what was chosen and the alternative. The runtime adds the list to the stage's output
 * schema, gives each entry an id (`D1`, `D2`, ... per task, never used twice) and marks the
 * `output.accepted` that holds them. Every reader takes the task's list from the log
 * (`taskDecisions`): a later entry that names an earlier one in `changes` replaces it, and both
 * stay readable. The module is loaded only where a factory declares the setting or a task's log
 * holds such a list: the executor and every read import it lazily.
 */
import { z } from "zod";
import { isObject } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";
import type { StageSettings } from "./config.js";

/** The output of a declaring stage that holds the list. */
const OUTPUT = "decisions";
/** Most entries one visit of a stage may record, and the longest text of one field. */
const MAX_ENTRIES = 20;
const MAX_TEXT = 600;

const text = (description: string, maxLength = MAX_TEXT): JsonObject => ({
  type: "string",
  minLength: 1,
  maxLength,
  description,
});

const LIST_SCHEMA: JsonObject = {
  type: "array",
  maxItems: MAX_ENTRIES,
  description:
    "Decisions the request and the criteria did not settle; [] when there is none.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["unclear", "chosen", "alternative"],
    properties: {
      unclear: text("What the request left open."),
      chosen: text("What you chose and built."),
      alternative: text("The other reasonable choice, which you did not take."),
      where: text("The file or area it concerns.", 200),
      changes: {
        type: "string",
        pattern: "^D[1-9][0-9]*$",
        description:
          "The id of an earlier decision of this task that this one replaces.",
      },
    },
  },
};

/**
 * A stage's settings as the executor runs it: for one that declares decisions, the list is in
 * its output schema as a required output. Here and not in `config.ts`, which `ofs validate` and
 * every reader of a factory load.
 */
export function withDecisions(settings: StageSettings): StageSettings {
  if (!settings.decisions) return settings;
  // A review's and a delivery's outputs are the runtime's own: `ofs validate` refuses the
  // setting beside them and beside `x-ofs.run`, and a factory run all the same records none.
  const { decisions: _declared, ...plain } = settings;
  if (settings.review || settings.deliver) return plain;
  return {
    ...settings,
    outputSchema: withDecisionsSchema(settings.outputSchema),
  };
}

function withDecisionsSchema(schema: JsonObject | undefined): JsonObject {
  const properties = isObject(schema?.["properties"])
    ? schema["properties"]
    : {};
  const required = Array.isArray(schema?.["required"])
    ? schema["required"].filter((name) => name !== OUTPUT)
    : [];
  return {
    type: "object",
    ...schema,
    properties: { ...properties, [OUTPUT]: LIST_SCHEMA },
    required: [...required, OUTPUT],
  };
}

/** An id in running text: `D2` as a word of its own. */
const ID_IN_TEXT = /\bD[1-9]\d*\b/g;

/** One entry of the list as a stage's turn gives it; the runtime adds the id. */
const DecisionEntry = z.object({
  unclear: z.string(),
  chosen: z.string(),
  alternative: z.string(),
  where: z.string().exactOptional(),
  changes: z.string().exactOptional(),
});
const Recorded = DecisionEntry.extend({ id: z.string() });

/** One decision of a task, as the log holds it. */
export interface TaskDecision extends z.infer<typeof Recorded> {
  /** The stage and the visit that recorded it, and when. */
  stage: string;
  visit: number;
  at?: string;
  /**
   * Who decided: the worker, adapter and model of the `output.accepted` that holds it, which is
   * the worker as the task runs it and the model it is configured with. A model name the agent
   * itself reported is on the visit's `turn.completed`.
   */
  worker?: string;
  adapter?: string;
  model?: string;
  /** The later decision that replaced this one; absent while it is open. */
  changedBy?: string;
  /** The gates whose answer named this decision's id in its text. */
  namedIn?: string[];
}

/** The fields of a logged event `taskDecisions` reads. */
interface DecisionEvent {
  type: string;
  stage?: string;
  time?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  payload: unknown;
}

/** The event types `taskDecisions` reads; `store.eventsOf` is given this list. */
export const DECISION_EVENTS = ["output.accepted", "gate.answered"] as const;

const Accepted = z.object({
  decisions: z.literal(true),
  visit: z.number(),
  outputs: z.object({ decisions: z.array(Recorded) }),
});
const Answered = z.object({ gateId: z.string(), text: z.string() });

/** An answer at a gate: every decision its text names by id is noted as named there. */
function noteNamed(all: TaskDecision[], event: DecisionEvent): void {
  const answered = Answered.safeParse(event.payload);
  if (!answered.success) return;
  const { gateId, text: said } = answered.data;
  for (const [id] of said.matchAll(ID_IN_TEXT)) {
    const named = all.find((d) => d.id === id);
    if (named !== undefined && !named.namedIn?.includes(gateId))
      named.namedIn = [...(named.namedIn ?? []), gateId];
  }
}

/** The accepted outputs of a declaring stage: its entries join the list, with who made them. */
function noteRecorded(all: TaskDecision[], event: DecisionEvent): void {
  const accepted = Accepted.safeParse(event.payload);
  if (!accepted.success) return;
  for (const entry of accepted.data.outputs.decisions) {
    const changed = all.find((d) => d.id === entry.changes);
    if (changed !== undefined) changed.changedBy = entry.id;
    const decision: TaskDecision = {
      ...entry,
      stage: event.stage ?? "?",
      visit: accepted.data.visit,
    };
    if (event.time !== undefined) decision.at = event.time;
    if (event.worker !== undefined) decision.worker = event.worker;
    if (event.adapter !== undefined) decision.adapter = event.adapter;
    if (event.model !== undefined) decision.model = event.model;
    all.push(decision);
  }
}

/**
 * Every decision of a task, oldest first, from its events in log order. A decision is open until
 * a later one names it in `changes`.
 */
export function taskDecisions(
  events: readonly DecisionEvent[],
): TaskDecision[] {
  const all: TaskDecision[] = [];
  for (const event of events) {
    if (event.type === "gate.answered") noteNamed(all, event);
    if (event.type === "output.accepted") noteRecorded(all, event);
  }
  return all;
}

/** The decisions no later one replaced. */
const openDecisions = (all: readonly TaskDecision[]): TaskDecision[] =>
  all.filter((d) => d.changedBy === undefined);

/** The open decisions as lines for a reviewer; undefined when there is none. */
export function openDecisionLines(
  all: readonly TaskDecision[],
): string[] | undefined {
  const open = openDecisions(all);
  return open.length === 0 ? undefined : decisionLines(open);
}

/** One decision per line, as a prompt, a gate and `ofs show` list it. */
export function decisionLines(list: readonly TaskDecision[]): string[] {
  return list.map((d) => {
    const where = d.where === undefined ? "" : ` (${d.where})`;
    return `- \`${d.id}\`${where} ${d.unclear} Chosen: ${d.chosen} Alternative: ${d.alternative}`;
  });
}

/** A gate's question with the task's open decisions listed under it; unchanged when there is none. */
export function withOpenDecisions(
  prompt: string,
  known: readonly TaskDecision[],
): string {
  const open = openDecisions(known);
  if (open.length === 0) return prompt;
  return [
    prompt.trimEnd(),
    "",
    "Decisions the request did not settle, as the agents of this task made them. To have one changed, name its id in the text of an answer that sends the task back:",
    ...decisionLines(open),
  ].join("\n");
}

/**
 * The outputs of a declaring stage's turn with an id on each entry of the list, or why the list
 * is refused: an entry may only replace a decision of the task that is still open. `known` is
 * the task's list from the log, so an attempt that is rejected uses up no id.
 */
export function stampDecisions(
  outputs: JsonObject,
  known: readonly TaskDecision[],
): { outputs: JsonObject; reject?: undefined } | { reject: string } {
  const list = Array.isArray(outputs[OUTPUT]) ? outputs[OUTPUT] : [];
  const open = new Set(openDecisions(known).map((d) => d.id));
  const stamped: Json[] = [];
  for (const [i, entry] of list.filter(isObject).entries()) {
    const { changes } = DecisionEntry.partial().safeParse(entry).data ?? {};
    if (changes !== undefined && !open.delete(changes)) {
      const by = known.find((d) => d.id === changes)?.changedBy;
      const why =
        by === undefined
          ? `this task has no open decision of that id (open: ${[...open].join(", ") || "none"})`
          : `that decision was already replaced by ${by}`;
      return {
        reject: `outputs.decisions[${i}].changes is ${changes}, but ${why}`,
      };
    }
    stamped.push({ id: `D${known.length + stamped.length + 1}`, ...entry });
  }
  return { outputs: { ...outputs, [OUTPUT]: stamped } };
}

/** The section a declaring stage's prompt ends its instructions with. */
export function decisionsSection(known: readonly TaskDecision[]): string {
  const open = openDecisions(known);
  const lines = [
    "## Decisions the request did not settle",
    "In the output `decisions`, list every decision you made that the request and the acceptance criteria do not settle, where another reasonable person might have chosen differently and the choice changes behaviour or scope. The runtime gives each an id; a reviewer and the person who accepts the work read them.",
    "Not in the list: ordinary implementation choices (a name, a structure, which helper), anything the request or a criterion settles, and questions. A decision is made, not asked: choose, build it that way and record it.",
    'Never end a turn with an offer or a question in prose ("let me know if you want ...", "should I also ...?"): nobody reads it. Put what you chose in the list. An empty list is valid and is the usual case.',
  ];
  if (open.length > 0)
    lines.push(
      "",
      "Recorded for this task so far. List only new decisions. When you change one of these (an answer at a gate or a review may name its id), add an entry for what you chose now with its id in `changes`:",
      ...decisionLines(open),
    );
  return lines.join("\n");
}

/** The task's decisions as `ofs show` prints them: who made each, and what replaced or named it. */
export function shownDecisions(list: readonly TaskDecision[]): string {
  const lines = list.map((d) => {
    const who = [d.worker, d.adapter, d.model].filter(Boolean).join("/");
    const state = [
      d.changes === undefined ? "" : `, replaces ${d.changes}`,
      d.changedBy === undefined ? "" : `, replaced by ${d.changedBy}`,
      d.namedIn === undefined ? "" : `, named at gate ${d.namedIn.join(", ")}`,
    ].join("");
    return `  ${decisionLines([d]).join("")}\n      by ${who || "unknown"} in stage ${d.stage} visit ${d.visit}${state}\n`;
  });
  return lines.length === 0 ? "" : `  decisions:\n${lines.join("")}`;
}
