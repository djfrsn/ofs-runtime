/** What the workbench's sections and the tests draw. Made up; nothing here was measured. */

export const LONG =
  "The review sent the change back twice, because the check of the migration ran against a copy of the store that was older than the one the task had written, and nobody had said so in the request.";

/** One word that has no place to break. */
export const UNBROKEN = "implementation-checkpoint-".repeat(8);

export const ELSEWHERE = {
  kind: "outside",
  url: "https://example.com/pull/12",
} as const;

export const TASKS = { kind: "inside", path: "/tasks?state=failed" } as const;
