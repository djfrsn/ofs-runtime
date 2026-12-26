/** What a task that repairs main is there to mend; nothing for any other task. */
export function toMend(): { key: string; system: string }[] | undefined;

/** The landing that broke it, from how each commit ended, oldest first; or why it cannot be told. */
export function culpritOf(
  commits: readonly string[],
  ended: ReadonlyMap<string, string | null>,
): { sha?: string; why?: string };

/** What the change that broke main gets: whether it is taken back out, and why. */
export function decide(found: {
  /** It failed twice on the same commit of main. */
  twice: boolean;
  /** The failures that take a change back out, each with what they say. */
  weighty: readonly { why: string }[];
  landing?: string | undefined;
  /** It was looked for on the commit before the landing and is not there. */
  without?: boolean;
  why?: string | undefined;
}): { result: "revert" | "fix"; reason: string };
