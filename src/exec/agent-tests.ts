/**
 * What a stage's turn is told about running tests and builds of its own: `x-ofs.agentTests` of
 * factory.yaml (docs/work-pool.md). The runtime's checks and command stages do not follow it.
 */
import { z } from "zod";
import type { JsonObject } from "../model/types.js";
import { ConfigError, xofs } from "./config.js";

/** The default text. */
export const SHARED_MACHINE_NOTE =
  "You share this machine with other agents working at the same time. Run the fewest tests that verify your work.";

/** What follows it when agents are to use the machine's work pool; it names no tool, because a factory's test command is its own. */
const WORK_POOL_NOTE =
  "Run tests, builds and other commands that keep the processor busy as `ofs exec -- <command>`: every task on this machine shares its processors through it, and the command starts as soon as there is room. If `ofs` is not found or does not know `exec`, run the command as it is.";

const AgentTests = z.strictObject({
  queue: z.boolean().default(false),
  prompt: z.string().optional(),
});

/** The text for a factory's agents; "" when the factory's own prompt is empty. */
export function agentTestsNote(factoryExt: JsonObject): string {
  const value = xofs(factoryExt, "factory")["agentTests"];
  const read = AgentTests.safeParse(value ?? {});
  if (!read.success)
    throw new ConfigError(
      "factory: x-ofs.agentTests takes `queue`, true or false, and `prompt`, a text",
    );
  const { queue, prompt } = read.data;
  if (prompt !== undefined) return prompt.trim();
  return queue
    ? `${SHARED_MACHINE_NOTE} ${WORK_POOL_NOTE}`
    : SHARED_MACHINE_NOTE;
}
