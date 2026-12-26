/**
 * An old spelling of a command (docs/removed.md): for one version it does what it did, is not in
 * the help, and says on standard error what to write.
 */
import type { CliIO } from "./context.js";

/** `where`: what to know to run it, where that is not everywhere `ofs` runs. */
export function oldSpelling(
  io: CliIO,
  old: string,
  now: string,
  where?: string,
): void {
  io.stderr(
    `note: \`${old}\` is an old spelling, gone in the next version; write \`${now}\`${where === undefined ? "" : ` ${where}`}\n`,
  );
}
