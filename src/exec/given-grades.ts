/**
 * The grades of scorers in the request of a task: one that proposes an improvement, or that a loop
 * started, is given the tasks a judge failed, each as its event and what the judge said
 * (`evidenceLines` in `src/improve/watch.ts`). They were trusted when the request was written. A
 * reader's copy of the request is without those that are hidden now (docs/measure.md, "Hidden until
 * validated"); the stored request, which the agent reads, stays as it was written. Text alone:
 * whether a grade is hidden is asked of the caller (`src/measure/veil.ts`).
 */

/** One grade: the line that names its event, and what the judge said under it. */
const GRADE =
  /^- (e-\w+) \(task [^\n]*\): judge-failed\b[^\n]*(?:\n {2}(?:>|\(excerpt left out)[^\n]*)*/gm;
/** The sentence that counts the group, and the failed tasks it names. */
const TASKS =
  /^(The problem that repeats: judge failed the run[^\n]* from \d+ tasks?) \([^)\n]*\)\.$/gm;

/** Whether the text may hold a grade; to ask it costs less than to look for each. */
export const mayHoldGrades = (text: string): boolean =>
  text.includes("): judge-failed");

/** The text with `instead` for each grade of an event that `hides` names; itself without one. */
export function withoutGrades(
  text: string,
  hides: (eventId: string) => boolean,
  instead: string,
): string {
  if (!mayHoldGrades(text)) return text;
  let left = false;
  const out = text.replace(GRADE, (grade: string, eventId: string) => {
    if (!hides(eventId)) return grade;
    left = true;
    return `- ${instead}`;
  });
  return left ? out.replace(TASKS, "$1.") : text;
}

/** The request as a list of tasks or one task's record gives it: with no grade, trusted or not. */
export const listedRequest = (request: string): string =>
  withoutGrades(
    request,
    () => true,
    "(the grade of a scorer: the task's log has it while it may be shown)",
  );
