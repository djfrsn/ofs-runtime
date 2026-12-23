/** Made-up answers for a task that has just begun, goes on after a gate, or has acceptance criteria. Every name is made up. */
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import { COMPLETE, DONE_VISITS, made, planGate, task, visit } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";

/** A runner has taken it, and no stage has begun. */
const STARTING = task("t-start1", {
  status: "running",
  createdAt: minutesAgo(0),
  statusSince: minutesAgo(0),
  position: { scopes: [], phase: "stage", stage: "plan" },
  visits: {},
  cost: madeUpCost(null),
  durationMs: 0,
});

/** It goes on after a gate was answered. */
const RESUMED = task("t-on1", {
  status: "running",
  stage: "implement",
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 1 },
  stageVisits: [
    DONE_VISITS[0] ?? visit("plan", 61, 55),
    visit("implement", 1, undefined, { turns: 1 }),
  ],
  answeredGates: [
    { ...planGate, openedAt: minutesAgo(13), answeredAt: minutesAgo(1) },
  ],
  turnInProgress: {
    kind: "stage",
    sessionKey: "implement-worker",
    attempt: 1,
    stage: "implement",
    worker: "implement-worker",
    model: "sonnet",
    startedAt: minutesAgo(1),
    runtimeAlive: true,
  },
});

/**
 * A task whose criteria an answer changed: the third was removed at the gate and a fourth added,
 * so the ids in force are not 1 to 3.
 */
const WITH_CRITERIA: TaskDetailView = {
  ...COMPLETE,
  id: "t-crit1",
  criteria: [
    { id: "AC1", text: "The index is built at night, not on a save." },
    { id: "AC2", text: "The old index answers until the new one is whole." },
    { id: "AC4", text: "A night without changes builds nothing." },
  ],
  criteriaHistory: [
    {
      id: "AC1",
      text: "The index is built at night, not on a save.",
      removed: false,
      steps: [{ what: "added", at: minutesAgo(62) }],
    },
    {
      id: "AC2",
      text: "The old index answers until the new one is whole.",
      removed: false,
      steps: [
        { what: "added", at: minutesAgo(62) },
        { what: "changed", at: minutesAgo(30), gate: "ship" },
      ],
    },
    {
      id: "AC3",
      text: "The build takes under a minute.",
      removed: true,
      steps: [
        { what: "added", at: minutesAgo(62) },
        { what: "removed", at: minutesAgo(30), gate: "ship" },
      ],
    },
    {
      id: "AC4",
      text: "A night without changes builds nothing.",
      removed: false,
      steps: [{ what: "added", at: minutesAgo(30), gate: "ship" }],
    },
  ],
};

export const EARLY_STATES = {
  criteria: made(WITH_CRITERIA),
  starting: made(STARTING),
  resumed: made(RESUMED),
} as const;
