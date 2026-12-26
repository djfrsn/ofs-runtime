/** How a task was started, as every page says it: by a person, by an agent, or by an automation. */
import { z } from "zod";
import { KIND_WORD, type ShownStart } from "../kit/start-mark.tsx";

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

/** How a person or an agent came in, as a label. */
const VIA = new Map([
  ["cli", "Terminal"],
  ["mcp", "MCP"],
  ["control-room", "Control room"],
  ["poll", "Poll"],
  ["runtime", "Runtime"],
]);

const AGENTS = new Set(["agent", "delegate"]);

/** What a list is narrowed by: `manual`, `agent` or `by:<automation>`; empty where it is not said. */
export function startKey(start: Start): string {
  if (start === undefined) return "";
  if (start.kind === "trigger") return `by:${start.automation}`;
  return AGENTS.has(start.by?.kind ?? "") ? "agent" : "manual";
}

/** The key of what a loop found in the log is made of ids, and says nothing to a reader. */
const FOUND_IN_LOG = /^p-[0-9a-f]{8}-[0-9a-f]{12}$/;

/** What the automation started it for, in its own word; none for what was found in the log. */
export const itemWord = (key: string): string | undefined =>
  FOUND_IN_LOG.test(key) ? undefined : key;

/** How an automation came to start it: by its schedule, by hand, as a loop or by its poll. */
function howOf({
  cause,
  loop,
}: Extract<NonNullable<Start>, { kind: "trigger" }>): string {
  if (cause === "schedule") return "Schedule";
  if (cause === "asked") return "Run now";
  return loop === undefined ? "Poll" : "Loop";
}

/** `Started by agent · Terminal`: who or what, and how where it is known. */
const detailOf = (who: string, how?: string) =>
  `Started by ${who}${how === undefined ? "" : ` · ${how}`}`;

/** The ways in that are worth a word: a page of the control room is where the reader is anyway. */
const WAYS = new Map([
  ["cli", "CLI"],
  ["mcp", "MCP"],
]);

const COMMIT = /^[0-9a-f]{12,40}$/;

/** What an automation started it for, in a word: `Schedule`, `Run now`, `#412`. */
function forWhat({
  key,
  cause,
}: Extract<NonNullable<Start>, { kind: "trigger" }>): string | undefined {
  if (cause === "schedule") return "Schedule";
  if (cause === "asked") return "Run now";
  const number = /^\d+$/.exec(key)?.[0] ?? /#(\d+)$/.exec(key)?.[1];
  if (number !== undefined) return `#${number}`;
  return COMMIT.test(key) ? key.slice(0, 7) : itemWord(key);
}

/** Names that say the kind and nobody: an older log has them. */
const NOBODY = new Set(["", "agent", "delegate", "human", "person"]);

/** Who or what started it, and by which way; nothing where the server does not say. */
export function startWord(start: Start): ShownStart | undefined {
  if (start === undefined) return undefined;
  if (start.kind === "trigger")
    return {
      kind: "automation",
      name: start.automation,
      more: forWhat(start),
      detail: detailOf(start.automation, howOf(start)),
    };
  const { by } = start;
  const kind = startKey(start) === "agent" ? "agent" : "person";
  if (by === undefined)
    return { kind, name: KIND_WORD[kind], detail: detailOf(kind) };
  const named = !NOBODY.has(by.name);
  return {
    kind,
    name: named ? by.name : KIND_WORD[kind],
    // The name of an agent says enough; a person is at one of several places.
    more: named && kind === "agent" ? undefined : WAYS.get(by.via),
    detail: detailOf(named ? by.name : kind, VIA.get(by.via) ?? by.via),
  };
}
