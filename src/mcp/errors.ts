/**
 * Turns the runtime's errors into tool error text. Kept apart from the CLI's `exit.ts`, which
 * imports the human-only modules this server must not reach.
 */
import type { Diagnostic } from "../model/types.js";
import { MachineConfigError } from "../registry/config.js";
import { RegistryError } from "../registry/registry.js";
import { LookupError } from "../runtime/records.js";
import { FactoryNotRunnableError } from "../runtime/runtime.js";

function formatDiagnostic(d: Diagnostic): string {
  return `${d.file ?? "."}${d.pointer ? `:${d.pointer}` : ""} ${d.severity} ${d.code} ${d.message}`;
}

/** Errors that describe a problem with the call or the machine, not a bug in the server. */
export function isExpectedError(error: unknown): boolean {
  return (
    error instanceof RegistryError ||
    error instanceof FactoryNotRunnableError ||
    error instanceof LookupError ||
    error instanceof MachineConfigError
  );
}

/** The message of an error, with its diagnostics (at most 30) one per line. */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const diagnostics =
    error instanceof RegistryError || error instanceof FactoryNotRunnableError
      ? error.diagnostics
      : [];
  const lines = [message];
  if (diagnostics.length > 0) {
    lines.push("diagnostics:");
    for (const d of diagnostics.slice(0, 30))
      lines.push(`  ${formatDiagnostic(d)}`);
    if (diagnostics.length > 30)
      lines.push(
        `  … ${diagnostics.length - 30} more (run: ofs validate <factory folder>)`,
      );
  }
  return lines.join("\n");
}
