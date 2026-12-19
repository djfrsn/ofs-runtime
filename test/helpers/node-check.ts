/**
 * A check command written once for every machine's shell: `sh` and Windows' `cmd.exe` both run
 * `node -e "<script>"` the same way, as long as the script holds no `$`, backtick, backslash,
 * `%` or double quote. Checks and proofs run through the machine's shell (docs/execution.md).
 */

/** A command that exits 0 when the JavaScript expression `condition` is true, else 1. */
export function nodeCheck(condition: string): string {
  return `node -e "process.exit((${condition}) ? 0 : 1)"`;
}
