/** What the criteria of an issue that a workflow opens are held to (docs/review.md, "How a criterion is written"). */
import { expect } from "vitest";

/** A code span or a path, a file's name, a program to run, a test, or the task's summary. */
const INSTRUCTION =
  /[`/]|\.(?:ts|m?js|json|ya?ml|md)\b|\b(?:node|npm|npx|gh|vitest|tests?|summary)\b/i;

/** Each criterion is an outcome: it names no command, no file path and no test. */
export function expectOutcomes(criteria: readonly string[] | undefined): void {
  expect(criteria?.length).toBeGreaterThan(0);
  for (const text of criteria ?? []) {
    expect(text).toMatch(/^Given .*, then /);
    expect(text).not.toMatch(INSTRUCTION);
  }
}
