/**
 * A retry, a reopening, a cancel, a pause, a stop or a resume a delegate gave (`--as`,
 * docs/cli.md), as every reader of a task carries it; `intervened.ts` reads them back from the log. A resolution and a message have
 * types of their own. Only types are here, so that no command loads a module for them.
 */
export interface DelegatedCommand {
  at: string;
  command: "retry" | "reopen" | "cancel" | "pause" | "stop" | "resume";
  by: string;
  delegate: string;
  for?: string;
  /** The reason of a reopening or a cancel, the note of any other. */
  text?: string;
}
