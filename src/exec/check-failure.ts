/**
 * Whether a check passed, by its exit code, its time and the commit it left, and what is said when it
 * did not. One cause is named before everything else: no browser could be started, which a test runner
 * says deep in a stack, once for each file, and which no change to the code mends.
 */
import { stripVTControlCharacters } from "node:util";
import type { CommandResult } from "./commands.js";
import type { CheckSpec } from "./config.js";

/** How Playwright begins every error of a browser that did not start, and its reason after that. */
const NOT_STARTED = /\bbrowserType\.launch\w*: ([^\r\n]+)/;

/** Why no browser could be started, in Playwright's words, when the output holds such an error. */
function noBrowser(run: CommandResult): string | undefined {
  return NOT_STARTED.exec(stripVTControlCharacters(run.output))?.[1]?.trim();
}

function ending(run: CommandResult, changed: boolean, seconds: number): string {
  if (changed) return "changed the delivery candidate";
  if (run.timedOut) return `timed out after ${seconds}s`;
  return `exited with code ${run.exitCode ?? "none"}`;
}

/** What a run of a check comes to. */
interface CheckVerdict {
  /** Why the stage is sent back; undefined when the check passed. */
  reason?: string;
  /** The output as the log keeps it. */
  output: string;
}

/**
 * Whether the check passed, and the words when it did not. `changed`: it left another commit than
 * the one a delivery would push.
 */
export function checkVerdict(
  check: CheckSpec,
  run: CommandResult,
  changed: boolean,
): CheckVerdict {
  const { output } = run;
  if (run.exitCode === 0 && !run.timedOut && !changed) return { output };
  const failed = `check ${check.name} failed:`;
  const said = `\`${check.run}\` ${ending(run, changed, check.timeoutSeconds)}`;
  if (changed)
    return {
      reason: `${failed} ${said}`,
      output: `${output}\nDelivery candidate changed during verification.`,
    };
  const browser = noBrowser(run);
  if (browser === undefined) return { reason: `${failed} ${said}`, output };
  return {
    reason: `${failed} no browser could be started: ${said}`,
    output: `No browser could be started: ${browser}\n\n${output}`,
  };
}
