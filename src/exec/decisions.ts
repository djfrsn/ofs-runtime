/**
 * Recorded decisions (`x-ofs.decisions: true` on a leaf stage, docs/execution.md): the stage's
 * outputs carry a list `decisions` of what the request did not settle, each with what was
 * unclear, what was chosen and the alternative. The runtime adds the list to the stage's output
 * schema, gives each entry an id (`D1`, `D2`, ... per task, never used twice) and marks the
 * `output.accepted` that holds them. Every reader takes the task's list from the log
 * (`taskDecisions` in `answerer.ts`): a later entry that names an earlier one in `changes`
 * replaces it, and both stay readable. This module is the writing side: the schema, the ids and
 * the texts of a prompt and a gate.
 */
import { isObject } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";
import type { StageSettings } from "./config.js";
import {
  DecisionEntry,
  decisionLines,
  openDecisions,
  type TaskDecision,
} from "./answerer.js";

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
  return settings.decisions
    ? { ...settings, outputSchema: withDecisionsSchema(settings.outputSchema) }
    : settings;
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
