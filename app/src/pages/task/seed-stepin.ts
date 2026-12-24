/** Made-up answers for tasks somebody stepped into from outside the factory. Every name is made up. */
import type { StepInView } from "../../../../src/ui/server/api/step-ins-types.ts";
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { COMPLETE, FAILED, made, RUNNING, task, visit } from "./seed.ts";

const SAM = {
  by: "human",
  actor: { kind: "person", name: "sam", via: "cli" },
} as const;

const BOT = {
  by: "delegate",
  delegate: "foreman-bot",
  actor: { kind: "delegate", name: "foreman-bot", via: "cli" },
} as const;

const RUNNER = {
  by: "runtime",
  actor: { kind: "runtime", name: "runtime", via: "runtime" },
} as const;

const REPO = "example-org/storefront";
const LANDED = "9c41e7a05b1d3f7788990011223344556677aabb";

/** Steps of a task that is worked on, and how many of them are no notes. */
const steps = (...steppedIn: StepInView[]) => {
  const stepIns = steppedIn.filter(({ kind }) => kind !== "note").length;
  return stepIns === 0 ? { steppedIn } : { steppedIn, stepIns };
};

const one = task("t-step1", {
  ...RUNNING,
  id: "t-step1",
  ...steps({
    kind: "rerun",
    at: minutesAgo(20),
    ...SAM,
    text: "npm test, lint and e2e all passed on the same commit, b81c0d4.",
  }),
});

const TAKEN: StepInView = {
  kind: "take",
  at: minutesAgo(8),
  ...SAM,
  commit: "9f2c1d7e55aa0b4433221100ffeeddccbbaa9988",
  repo: REPO,
  branch: "sam/search-index",
};

const PUSHED: StepInView = {
  kind: "push",
  at: minutesAgo(6),
  ...SAM,
  text: "7d2e4a1 Give the job a clock of its own\nc09b3f6 Swap the indexes in one step",
};

const HAND_AT = minutesAgo(2);

const several = task("t-hand1", {
  ...FAILED,
  id: "t-hand1",
  steppedIn: [TAKEN, PUSHED],
  stepIns: 3,
  resolved: {
    ...SAM,
    at: HAND_AT,
    commit: LANDED,
    repo: REPO,
    note: "Merged it into main after the last check passed.",
  },
  finishedByHand: { at: HAND_AT, commit: LANDED, repo: REPO },
});

const merged = task("t-hand2", {
  ...COMPLETE,
  id: "t-hand2",
  ...steps({
    kind: "merge",
    at: minutesAgo(3),
    ...SAM,
    text: "Merged pull request 128 while the queue was stuck.",
  }),
  finishedByHand: { at: minutesAgo(3) },
});

const delegate = task("t-step2", {
  ...RUNNING,
  id: "t-step2",
  ...steps(
    {
      kind: "config",
      at: minutesAgo(24),
      ...BOT,
      text: "Raised how many tasks work at once.",
    },
    {
      kind: "retry",
      at: minutesAgo(9),
      ...BOT,
      for: "sam",
      text: "The checks failed because the disk was full.",
    },
  ),
});

const cancelled = task("t-step3", {
  status: "cancelled",
  stage: "implement",
  statusSince: minutesAgo(20),
  finishedAt: minutesAgo(20),
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 1 },
  stageVisits: [visit("plan", 61, 55), visit("implement", 52, undefined)],
  durationMs: 42 * 60_000,
  cost: madeUpCost(0.8),
  ...steps({
    kind: "cancel",
    at: minutesAgo(20),
    ...BOT,
    for: "sam",
    text: "Another task does the same.",
  }),
});

const found = (id: string, signal: "named" | "no-change", note: string) =>
  task(id, {
    ...FAILED,
    id,
    resolved: { ...RUNNER, at: HAND_AT, commit: LANDED, repo: REPO, note },
    found: { branch: "main", signal },
  });

const note = task("t-step4", {
  ...COMPLETE,
  id: "t-step4",
  ...steps({
    kind: "note",
    at: minutesAgo(10),
    by: "human",
    actor: { kind: "person", name: "release-desk", via: "cli" },
    text: "Tried it on a copy of the shop too. The old index stays until the new one is whole, and the search finds what was saved that day.",
  }),
});

/** Long names and words, and text that would be markup were it not drawn as text. */
const long = task("t-step5", {
  ...FAILED,
  id: "t-step5",
  steppedIn: [
    {
      ...TAKEN,
      actor: { kind: "person", name: UNBROKEN, via: "cli" },
      branch: `sam/${UNBROKEN}`,
      repo: `example-org/${UNBROKEN}`,
      text: `<b>${LONG}</b> **${LONG}**`,
    },
    {
      kind: "note",
      at: minutesAgo(5),
      ...BOT,
      text: `${LONG}\n\n`.repeat(16),
      textCut: true,
    },
  ],
  stepIns: 1234,
});

export const STEP_IN_STATES = [
  ["step-in-one", { name: "Running: a person stepped in", ...made(one) }],
  [
    "step-in-delegate",
    { name: "Running: a delegate stepped in", ...made(delegate) },
  ],
  [
    "step-in-cancelled",
    { name: "Cancelled by a delegate", ...made(cancelled) },
  ],
  ["step-in-note", { name: "Completed, with a note", ...made(note) }],
  [
    "finished-by-hand",
    { name: "Failed, and finished by hand", ...made(several) },
  ],
  [
    "merged-by-hand",
    { name: "Completed, and merged by hand", ...made(merged) },
  ],
  [
    "found-named",
    {
      name: "Failed, and found by the name in a commit",
      ...made(
        found(
          "t-found1",
          "named",
          "its work is in main at 9c41e7a05b1d: the commit names the task",
        ),
      ),
    },
  ],
  [
    "found-no-change",
    {
      name: "Failed, and found by what its branch changes",
      ...made(
        found(
          "t-found2",
          "no-change",
          "its work is in main at 9c41e7a05b1d: merging the task's branch there changes nothing",
        ),
      ),
    },
  ],
  ["step-in-long", { name: "Stepped in: long text", ...made(long) }],
] as const;
