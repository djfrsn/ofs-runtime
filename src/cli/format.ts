import type { Diagnostic } from "../model/types.js";
import { countBySeverity } from "../load/diagnostics.js";
import type { CliIO } from "./context.js";

/** `<file>:<pointer> <severity> <code> <message>`; `.` stands for the factory root. */
export function formatDiagnostic(d: Diagnostic): string {
  const where = `${d.file ?? "."}${d.pointer ? `:${d.pointer}` : ""}`;
  return `${where} ${d.severity} ${d.code} ${d.message}`;
}

export function formatSummary(diagnostics: readonly Diagnostic[]): string {
  const { errors, warnings } = countBySeverity(diagnostics);
  const counts = `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`;
  return errors === 0 ? `valid (${counts})` : `invalid (${counts})`;
}

/**
 * The last part of `ofs doctor`'s text: the names a command the runtime runs for a factory (a
 * check, a gate's `openIf`, a proof) would be given on this machine. Names only, never a value: a
 * tool that needs a variable it does not find is then one list away from the reason. Pass more
 * with `commands.env.pass` (docs/config.md).
 */
export function printCommandEnv(io: CliIO, names: readonly string[]): void {
  io.stdout("\ncommand environment\n");
  io.stdout(
    "      the names a check, an openIf command or a proof command gets here (values are never shown or logged):\n",
  );
  io.stdout(`      ${names.join(", ")}\n`);
  io.stdout(
    "      OFS_TASK_ID, OFS_STAGE and the task's OFS_TASK_BASE are added per command; everything else is left out.\n",
  );
  io.stdout(
    "      a proof command also gets its own OFS_* variables (docs/proof.md) and never the agents' model credentials.\n",
  );
}

/** A line and, under it, one line for each diagnostic. */
export function withDiagnostics(
  line: string,
  diagnostics: readonly Diagnostic[],
): string {
  return [line, ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`)].join(
    "\n",
  );
}
