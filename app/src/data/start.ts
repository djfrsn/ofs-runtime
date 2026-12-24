/** How a task was started, as every page says it: by a person, by an agent, or by an automation. */
import { z } from "zod";

/** A kind this page does not know is read as none. */
export const StartedBy = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("manual"),
      by: z
        .object({ kind: z.string(), name: z.string(), via: z.string() })
        .optional()
        .catch(undefined),
    }),
    z.object({
      kind: z.literal("trigger"),
      automation: z.string(),
      key: z.string(),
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

/** In a word, with who it was and where for its title; nothing where the server does not say. */
export function startWord(
  start: Start,
): { readonly text: string; readonly detail: string } | undefined {
  if (start === undefined) return undefined;
  if (start.kind === "trigger")
    return {
      text: start.automation,
      detail: `Started by the poll trigger ${start.automation} for ${start.key}`,
    };
  const { by } = start;
  return {
    text: startKey(start) === "agent" ? "Agent" : "Manual",
    detail:
      by === undefined
        ? "Started by hand"
        : `Started by ${by.name === "agent" ? "an agent" : by.name} ${viaWords(by.via)}`,
  };
}
