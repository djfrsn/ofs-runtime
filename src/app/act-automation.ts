/**
 * Running an automation now from the page (`POST /api/act/automation/run`, docs/ui.md): what `ofs
 * triggers run <name>` does. The server keeps the request; a runner runs it at its next look.
 */
import { z } from "zod";

export const AUTOMATION_RUN_PATH = "/api/act/automation/run";

export const AutomationRunBody = z.strictObject({
  /** The factory's id. */
  factory: z.string().min(1).max(200),
  /** The automation's name: its folder under `automations/`. */
  automation: z.string().min(1).max(200),
});
export type AutomationRunBody = z.infer<typeof AutomationRunBody>;

export const AutomationAsked = z.object({
  /** One poll, or one task. */
  does: z.enum(["poll", "task"]),
  /** When the request that waits was made, ISO 8601. */
  at: z.string(),
  /** False when a request waited already: it runs once for both. */
  kept: z.boolean(),
  /** Whether a runner is on; without one nothing starts until there is. */
  runnerAlive: z.boolean(),
});
export type AutomationAsked = z.infer<typeof AutomationAsked>;
