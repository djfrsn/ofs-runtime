/**
 * Made-up answers of a task's thread (`GET /api/task/<id>/thread`, not served yet), for the
 * workbench and the tests. Every name is made up.
 */
import type { ThreadResponse } from "../../../../src/ui/server/api/thread-types.ts";
import { minutesAgo } from "../../data/made-up.ts";

const WORKER = "lifecycle-worker";

/** A turn runs, and a message waits for its end. */
export const QUEUED: ThreadResponse = {
  reply: {
    worker: WORKER,
    stage: "implement",
    state: "running",
    turn: 4,
    attempt: 1,
    maxAttempts: 3,
    whileRunning: "wait",
  },
  messages: [
    {
      id: "m-1",
      text: "Keep the fix inside packages/preview; don't touch the editor's scroll code.",
      from: "release-desk",
      sentAt: minutesAgo(1),
      state: "queued",
      afterTurn: 4,
    },
  ],
};

/** The same task after the person took the message back. */
export const TAKEN_BACK: ThreadResponse = {
  ...QUEUED,
  messages: QUEUED.messages.map((one) => ({ ...one, state: "cancelled" })),
};

/** The worker ended its turn because it needs a decision. */
export const BLOCKED: ThreadResponse = {
  reply: {
    worker: WORKER,
    stage: "implement",
    state: "blocked",
    whileRunning: "wait",
  },
  messages: [],
  blocked: {
    worker: WORKER,
    stage: "implement",
    visit: 1,
    since: minutesAgo(6),
    reason:
      "The preview API needs a note's rendered HTML, but `markdown-core` only exposes the AST. I can add an HTML export to `markdown-core` (another repo in this factory) or render in `markdown-app`. Which do you want?",
    assumptions: [
      "The card shows the first 240 characters of the target note, rendered.",
      "Hover opens after 350 ms; focus opens it too, for keyboard users.",
      'Broken links show "Note not found" instead of a card.',
    ],
    suggestions: [
      "Add the HTML export to markdown-core",
      "Render in markdown-app",
    ],
    filesChanged: 3,
    files: ["src/preview/HoverCard.tsx"],
    checks: "not-run",
  },
};

/** The task completed; a reply would reopen it. */
export const ENDED: ThreadResponse = {
  reply: {
    worker: WORKER,
    stage: "implement",
    state: "completed",
    whileRunning: "wait",
  },
  messages: [],
  reopen: {
    stage: "implement",
    worker: WORKER,
    visit: 2,
    maxVisits: 4,
    runsAgain: [
      { name: "implement", kind: "stage", visit: 2 },
      { name: "security-check", kind: "stage" },
      { name: "review", kind: "stage" },
      { name: "ship", kind: "gate" },
    ],
    kept: {
      worktree: "workspaces/export-anchors",
      branch: "ofs/export-anchors",
      pullRequest: 132,
    },
  },
};

/** What the person wrote in the box, in the states that show a reply written. */
export const WRITTEN = {
  running:
    "Use ResizeObserver on the preview root instead of waiting for every image; lazy images never fire load.",
  ended: "Also keep anchors stable when two headings have the same text.",
} as const;
