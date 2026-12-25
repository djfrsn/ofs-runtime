/**
 * An old spelling of a command (docs/removed.md): for one version it does what it did, is not in
 * the help, and says on standard error what to write.
 */
import type { CliIO } from "./context.js";

export function oldSpelling(io: CliIO, old: string, now: string): void {
  io.stderr(
    `note: \`${old}\` is an old spelling, gone in the next version; write \`${now}\`\n`,
  );
}
