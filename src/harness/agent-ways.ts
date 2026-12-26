/**
 * Where an agent goes its own way in the protocol: what a preset knows of one agent and no
 * machine config says. Every field left out is the way of the others.
 */
import type { JsonObject } from "../model/types.js";

export interface AgentWays {
  /**
   * The agent's own name in `_meta`, for one that reads a `meta` system prompt below it
   * (`_meta.<name>.systemPrompt.append`).
   */
  metaName?: string;
  /** The agent ends its turn when a request is refused, so the runtime asks it to go on (`refusals.ts`). */
  endsOnRefusal?: true;
  /**
   * What shows that one of its model calls ended and another began, beside a tool call that ends
   * (`model-calls.ts`): the text of each call has an id of its own (`text-id`), or the agent reports
   * the usage after each (`usage`). The runtime learns by it whether a message was read.
   */
  callEnds?: "text-id" | "usage";
  /** The agent repeats its answer to a change of an option as an update, which then is no news. */
  echoesAnswers?: true;
  /**
   * Files and folders of a repository, as `<folder>/<name>`, by which the agent does things without
   * asking the runtime. A turn does not run beside one (`repository-guard.ts`).
   */
  repositoryFiles?: readonly string[];
  /**
   * The agent's own sign-in is for work a person asked for, so it does none of a task nobody
   * attends (`attended.ts`), unless one of these keys reaches it: then the person pays by key.
   */
  attendedUnlessKey?: readonly string[];
  /**
   * The agent can be asked for its own sign-in: `ask` goes after the adapter's arguments and is
   * answered in JSON (`src/doctor/sign-in.ts`), and `again` is what a person runs to sign in.
   */
  signIn?: { ask: readonly string[]; again: string };
}

/** After `--cli` the adapter runs the very Claude Code its sessions use. */
export const CLAUDE_SIGN_IN: NonNullable<AgentWays["signIn"]> = {
  ask: ["--cli", "auth", "status", "--json"],
  again: "claude auth login",
};

/** The part of `_meta` that brings a worker's system prompt to the agent. */
export function promptMeta(
  ways: AgentWays | undefined,
  prompt: string,
): JsonObject {
  const meta: JsonObject = { systemPrompt: { append: prompt } };
  return ways?.metaName === undefined ? meta : { [ways.metaName]: meta };
}
