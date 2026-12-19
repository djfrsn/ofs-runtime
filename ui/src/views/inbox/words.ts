/**
 * Words the inbox needs that `format.ts` does not have yet, ported from the current page
 * (`src/ui/web/format.ts`): a short commit hash, and who gave a recorded answer. Candidates for
 * `format.ts`.
 */

/** The first ten characters of a commit hash. */
export function shortSha(sha: string): string {
  return sha.slice(0, 10);
}

export interface Actor {
  /** True only when the log says a person typed it in an interactive terminal. */
  readonly person: boolean;
  readonly text: string;
}

const SCRIPT_CHANNEL = /(^|[-_ ])(script|test|benchmark|ci|bot)([-_ ]|$)/i;
const SCRIPT_BY = /(^|[-_ ])(script|test|bot|benchmark|operator)([-_ ]|$)/i;

/**
 * Who made a recorded answer, from `by`, `channel` and `interactive` (decision 86). An answer by
 * a script, a test, CI or a bot is never called a person; one the log says nothing about says
 * so. `by` and `channel` are read as words separated by `-`, `_` or a space (decision 128).
 */
export function actor(who: {
  readonly by?: string;
  readonly channel?: string;
  readonly interactive?: boolean;
}): Actor {
  const by = who.by ?? "unknown";
  const channel = who.channel ?? "unknown";
  const scripted =
    who.interactive === false ||
    SCRIPT_CHANNEL.test(channel) ||
    SCRIPT_BY.test(by);
  if (scripted) {
    return {
      person: false,
      text: `by ${by} via ${channel} — non-interactive: a script or test operator, not a person at a terminal`,
    };
  }
  if (who.interactive === true) {
    return {
      person: true,
      text: `by ${by} via ${channel}, in an interactive terminal`,
    };
  }
  return {
    person: false,
    text: `by ${by} via ${channel} — whether a person typed it is not recorded`,
  };
}
