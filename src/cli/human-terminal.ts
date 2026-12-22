/**
 * The check the human-only commands make before they act. A module of its own because it reaches
 * `runtime/human.ts`: a command that is not a person's must not load it, and neither must one
 * that only reads state (decision 371).
 */
import { assertHuman, HumanOnlyError } from "../runtime/human.js";
import type { Runtime } from "../runtime/runtime.js";
import type { CliContext } from "./context.js";

/** Set to `1` to let `answer`, `cancel` and `retry` run without an interactive terminal (a person's own scripts). */
export const HUMAN_NON_INTERACTIVE = "OFS_HUMAN_NON_INTERACTIVE";

/** Whether the person runs the command at an interactive terminal (recorded in the event log). */
interface HumanTerminal {
  interactive: boolean;
}

/**
 * The human-only commands (`answer`, `cancel`, `retry`) refuse inside an agent (see `assertHuman`)
 * and when standard input is not an interactive terminal, unless `OFS_HUMAN_NON_INTERACTIVE=1`.
 * Returns whether the terminal is interactive, for the event log.
 */
export function humanTerminal(
  context: CliContext,
  runtime: Pick<Runtime, "env">,
  action: string,
): HumanTerminal {
  assertHuman(runtime, action);
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  const env = context.options.env ?? process.env;
  if (!interactive && env[HUMAN_NON_INTERACTIVE] !== "1") {
    throw new HumanOnlyError(
      action,
      `standard input is not an interactive terminal (in a script of your own, set ${HUMAN_NON_INTERACTIVE}=1)`,
    );
  }
  return { interactive };
}
