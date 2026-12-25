/** How a task was started, as every page says it: by a person, by an agent, or by an automation. */
import { z } from "zod";

const By = z
  .object({ kind: z.string(), name: z.string(), via: z.string() })
  .optional()
  .catch(undefined);

/** A kind this page does not know is read as none. */
export const StartedBy = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("manual"),
      by: By,
    }),
    z.object({
      kind: z.literal("trigger"),
      automation: z.string(),
      /** The key of a poll's item; with `cause`, when it was due or asked for. */
      key: z.string(),
      cause: z.enum(["schedule", "asked"]).optional().catch(undefined),
      /** The kind of loop the automation says it is; absent for one that is none. */
      loop: z.string().optional().catch(undefined),
      by: By,
    }),
  ])
  .optional()
  .catch(undefined);

type Start = z.infer<typeof StartedBy>;

const VIA = new Map([
  ["cli", "in a terminal"],
  ["mcp", "through an agent's session"],
  ["control-room", "in the control room"],
  ["poll", "by a poll trigger"],
  ["runtime", "by the runtime"],
]);

export const viaWords = (via: string) => VIA.get(via) ?? `through ${via}`;

const AGENTS = new Set(["agent", "delegate"]);

/** What a list is narrowed by: `manual`, `agent` or `by:<automation>`; empty where it is not said. */
export function startKey(start: Start): string {
  if (start === undefined) return "";
  if (start.kind === "trigger") return `by:${start.automation}`;
  return AGENTS.has(start.by?.kind ?? "") ? "agent" : "manual";
}

/** `sam in the control room`. */
const whoWords = (by: { readonly name: string; readonly via: string }) =>
  `${by.name === "agent" ? "an agent" : by.name} ${viaWords(by.via)}`;

/** The key of what a loop found in the log is made of ids, and says nothing to a reader. */
const FOUND_IN_LOG = /^p-[0-9a-f]{8}-[0-9a-f]{12}$/;

/** What the automation started it for, in its own word; none for what was found in the log. */
export const itemWord = (key: string): string | undefined =>
  FOUND_IN_LOG.test(key) ? undefined : key;

/** Which automation started it, and what for. */
function triggerWords(
  start: Extract<NonNullable<Start>, { kind: "trigger" }>,
): string {
  const { automation, key, cause, by, loop } = start;
  if (cause === "schedule") return `Started by the schedule of ${automation}`;
  if (cause === "asked")
    return `Started by ${automation}, run now${by === undefined ? "" : ` by ${whoWords(by)}`}`;
  const item = itemWord(key);
  const from = `Started by the ${loop === undefined ? "poll trigger" : "loop"} ${automation}`;
  return item === undefined ? from : `${from} for ${item}`;
}

/** In a word, with who it was and where for its title; nothing where the server does not say. */
export function startWord(
  start: Start,
): { readonly text: string; readonly detail: string } | undefined {
  if (start === undefined) return undefined;
  if (start.kind === "trigger")
    return { text: start.automation, detail: triggerWords(start) };
  const { by } = start;
  return {
    text: startKey(start) === "agent" ? "Agent" : "Manual",
    detail: by === undefined ? "Started by hand" : `Started by ${whoWords(by)}`,
  };
}
