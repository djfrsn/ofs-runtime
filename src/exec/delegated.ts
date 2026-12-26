/**
 * A retry, a reopening or a cancel a delegate gave (`ofs retry | reopen | cancel --as`, docs/cli.md), as every reader of
 * a task carries it; `intervened.ts` reads them back from the log. A resolution and a message have
 * types of their own. Only types are here, so that no command loads a module for them.
 */
export interface DelegatedCommand {
  at: string;
  command: "retry" | "reopen" | "cancel";
  by: string;
  delegate: string;
  for?: string;
  /** The note of a retry, the reason of the two others. */
  text?: string;
}
