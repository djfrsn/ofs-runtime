/**
 * Who answered a gate, in words. A gate is answered by a person (`by: "human"`) or by a named
 * delegate of one (`by: "delegate"` with the delegate's name, docs/cli.md); every reader that
 * names the answerer says it the same way, through this one function.
 */

/** The `by` of a `gate.answered` event written by `ofs answer --as`. */
export const DELEGATE_BY = "delegate";

/**
 * `foreman-bot (delegate)` for a delegate's answer, and the plain `by` for anyone else. A record
 * that says `by: "delegate"` and names no delegate is left as it stands: the log is the truth,
 * and this function does not invent a name for one that was written without it.
 */
export function answererText(by: string, delegate?: string): string {
  return delegate === undefined || delegate === ""
    ? by
    : `${delegate} (${DELEGATE_BY})`;
}
