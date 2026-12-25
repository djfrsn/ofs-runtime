/**
 * Who did it: the one shape of the `actor` field an event carries when a person, a delegate of
 * one, an agent or the runtime itself caused it (docs/events.md, "Who caused an event"). The field
 * is optional: a log written before it was recorded has none, and every reader then says nothing.
 *
 * This module holds the shape, its words and the setting of a person's name. Who acts in a given
 * command is worked out in `src/runtime/actor.ts`.
 */
import { z } from "zod";
import { NOT_ONE_LINE } from "./gate-note-types.js";

const actorSchema = z.object({
  kind: z.enum(["person", "delegate", "agent", "runtime"]),
  /**
   * A person's name on this machine, the delegate's declared name, the agent's role (`agent` when
   * the runtime is not told one), or `runtime`.
   */
  name: z.string(),
  /** The way in: a command, the MCP server, the control room, a poll, or the runner itself. */
  via: z.enum(["cli", "mcp", "control-room", "poll", "runtime"]),
  /** The runtime started it for a task, an agent or a command: no person asked for what it does. */
  ofTask: z.literal(true).optional(),
});

export type Actor = z.output<typeof actorSchema>;

/** The actor a stored value holds; undefined for anything that is not one. */
export function actorIn(value: unknown): Actor | undefined {
  return actorSchema.safeParse(value).data;
}

/** Why `name` cannot be an actor's name, or undefined when it can: it is printed in one line. */
export function actorNameProblem(name: string): string | undefined {
  if (NOT_ONE_LINE.test(name))
    return "must be one line of plain text, without control characters";
  return name.trim() === "" ? "must not be empty" : undefined;
}

/** `actor` of the machine config: the person who uses this machine, as their events name them. */
export const actorSettingSchema = z
  .object({
    name: z
      .string()
      .superRefine((name, ctx) => {
        const problem = actorNameProblem(name);
        if (problem !== undefined)
          ctx.addIssue({ code: "custom", message: problem });
      })
      .transform((name) => name.trim()),
  })
  .strict();

/** An agent that calls the MCP server: the protocol does not say which role it has. */
export const MCP_ACTOR: Actor = { kind: "agent", name: "agent", via: "mcp" };

/** The poll of an automation (`ofs start`). */
export const POLL_ACTOR: Actor = {
  kind: "runtime",
  name: "runtime",
  via: "poll",
};

/** The runtime by itself: `ofs start` picking up a task, the script of a benchmark. */
export const RUNTIME_ACTOR: Actor = {
  kind: "runtime",
  name: "runtime",
  via: "runtime",
};

/** Puts the actor into a record that may carry one, when it is known. */
export function noteActor(
  record: { actor?: Actor },
  actor: Actor | undefined,
): void {
  if (actor !== undefined) record.actor = actor;
}

/** `alex (person) via cli`, `agent via mcp`, `runtime via poll`, or `runtime` for the runner. */
export function actorText(actor: Actor): string {
  const { kind, name, via } = actor;
  const who = name === kind ? name : `${name} (${kind})`;
  return via === "runtime" ? who : `${who} via ${via}`;
}

/** The actor at the end of a line, in brackets; nothing for a record without one. */
export function actorSuffix(record: { actor?: Actor }): string {
  return record.actor === undefined ? "" : ` [${actorText(record.actor)}]`;
}
