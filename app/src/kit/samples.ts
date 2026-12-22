/** What the workbench's sections and the tests draw. Made up; nothing here was measured. */

/** Text longer than its place, with a word that has no place to break. */
export const LONG =
  "Check that the pull request still merges after the queue has moved, in ofs-runtime/workspaces/a-name-with-no-place-to-break-anywhere-in-it";

/** One word that has no place to break. */
export const UNBROKEN = "implementation-checkpoint-".repeat(8);

export const ELSEWHERE = {
  kind: "outside",
  url: "https://example.com/pull/12",
} as const;

export const TASKS = { kind: "inside", path: "/tasks?state=failed" } as const;
