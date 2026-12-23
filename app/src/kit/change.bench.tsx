/** A change to files: its lines put in and taken away, and the files that have none to show. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { type ChangeFile, ChangeFiles } from "./change.tsx";
import { UNBROKEN } from "./samples.ts";

const WORKER: ChangeFile = {
  name: "workers/implementer/worker.md",
  change: "changed",
  added: 4,
  removed: 1,
  hunks: [
    {
      header: "@@ -12,3 +12,6 @@ ## Before you finish",
      lines: [
        { kind: "same", before: 12, after: 12, text: "## Before you finish" },
        {
          kind: "removed",
          before: 13,
          text: "- Tell the reviewer you are done.",
        },
        {
          kind: "added",
          after: 13,
          text: "- Run the tests of the files you touched.",
        },
        {
          kind: "added",
          after: 14,
          text: "- Name the command and its last line in",
        },
        { kind: "added", after: 15, text: "  your answer." },
        { kind: "added", after: 16, text: "" },
        {
          kind: "same",
          before: 14,
          after: 17,
          text: "- Leave other files as they are.",
        },
      ],
    },
  ],
};

const OTHERS: readonly ChangeFile[] = [
  {
    name: "skills/edge-cases/SKILL.md",
    change: "added",
    added: 2,
    removed: 0,
    hunks: [
      {
        header: "@@ -0,0 +1,2 @@",
        lines: [
          { kind: "added", after: 1, text: "# Edge cases" },
          { kind: "added", after: 2, text: "<b>markup is text</b>" },
        ],
      },
    ],
  },
  {
    name: "workers/reviewer/notes.md",
    from: "workers/reviewer/old-notes.md",
    change: "renamed",
    added: 0,
    removed: 0,
    hunks: [],
  },
  {
    name: "workers/reviewer/mark.png",
    change: "changed",
    added: 0,
    removed: 0,
    binary: true,
    hunks: [],
  },
];

const LONG: ChangeFile = {
  name: `workers/${UNBROKEN}/worker.md`,
  change: "changed",
  added: 1234,
  removed: 987,
  hunks: [
    {
      header: `@@ -10049,2 +10049,2 @@ ${UNBROKEN}`,
      lines: [
        { kind: "removed", before: 10_049, text: UNBROKEN },
        { kind: "added", after: 10_049, text: `${UNBROKEN} ${UNBROKEN}` },
      ],
    },
  ],
};

const STATES: readonly BenchState[] = [
  {
    name: "one file",
    draw: (surface) => (
      <ChangeFiles label={`One file, on the ${surface}`} files={[WORKER]} />
    ),
  },
  {
    name: "a new file, a renamed one and one that is not text",
    draw: (surface) => (
      <ChangeFiles label={`Other files, on the ${surface}`} files={OTHERS} />
    ),
  },
  {
    name: "long names and lines",
    draw: (surface) => (
      <ChangeFiles label={`Long lines, on the ${surface}`} files={[LONG]} />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "change", title: "Change", states: STATES, on: ["card"] },
];
