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
      header: "@@ -49,5 +49,8 @@ ## When you implement",
      lines: [
        { kind: "same", before: 49, after: 49, text: "## When you implement" },
        {
          kind: "removed",
          before: 50,
          text: "- Read what you need to understand the change.",
        },
        {
          kind: "added",
          after: 50,
          text: "- Read only the files the spec names, and their tests.",
        },
        {
          kind: "added",
          after: 51,
          text: "- To open any other file, say which and why in one line",
        },
        { kind: "added", after: 52, text: "  first." },
        { kind: "added", after: 53, text: "" },
        {
          kind: "same",
          before: 51,
          after: 54,
          text: "- Run the checks before you hand off.",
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
