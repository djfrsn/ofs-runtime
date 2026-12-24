/**
 * The note of a `task.resolved` the runner wrote itself (D-found-work-1): where it found the work,
 * and by which of its two signals. Written and read back here, so the two cannot drift apart.
 */

const SIGNALS = {
  /** A commit of the target names the task. */
  named: "the commit names the task",
  /** Merging the task's branch into the target changes nothing. */
  "no-change": "merging the task's branch there changes nothing",
} as const;

export type FoundSignal = keyof typeof SIGNALS;

/** `where` is a branch and its commit, `main at 0123456789ab`, or more of them joined. */
export const foundNote = (where: string, signal: FoundSignal): string =>
  `its work is in ${where}: ${SIGNALS[signal]}`;

/**
 * The branch and the signal such a note names; undefined for any other text. When the work was
 * found in more than one repository the branch is the first one's, whose commit the event names.
 */
export function readFoundNote(
  note: string,
): { branch: string; signal: FoundSignal } | undefined {
  const branch = /^its work is in (\S+) at [0-9a-f]+/.exec(note)?.[1];
  if (branch === undefined) return undefined;
  if (note.endsWith(`: ${SIGNALS.named}`)) return { branch, signal: "named" };
  if (note.endsWith(`: ${SIGNALS["no-change"]}`))
    return { branch, signal: "no-change" };
  return undefined;
}
