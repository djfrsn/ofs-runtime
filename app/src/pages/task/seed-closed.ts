/** Made-up answers for a task that went past two gates nobody was asked at. Every name is made up. */
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import type { ClosedGatesResponse } from "../../../../src/ui/server/api/closed-gates-types.ts";
import { DONE_VISITS, made, task, taskPath, visit } from "./seed.ts";

/** It completed, and neither of its gates opened: a command kept one closed, the worker the other. */
const PAST_GATES = task("t-past1", {
  status: "completed",
  statusSince: minutesAgo(4),
  finishedAt: minutesAgo(4),
  stage: "deliver",
  position: { scopes: [], phase: "stage", stage: "deliver" },
  visits: { plan: 1, implement: 1, "unit-tests": 1, review: 1, deliver: 1 },
  stageVisits: [
    ...DONE_VISITS,
    visit("review", 27, 12),
    visit("deliver", 8, 4, { turns: 1, cost: madeUpCost(0.05) }),
  ],
  answeredGates: [],
});

export const CLOSED_GATES: ClosedGatesResponse = {
  gates: [
    {
      gate: "approve-plan",
      stage: "plan",
      how: "model",
      reason: "a change to the documents alone, with no plan to approve",
      at: minutesAgo(55),
    },
    {
      gate: "ship",
      stage: "review",
      how: "openIf",
      command: "test -f needs-a-person",
      exitCode: 1,
      at: minutesAgo(12),
    },
  ],
};

const state = made(PAST_GATES);

export const CLOSED_STATES = {
  pastGates: {
    ...state,
    answers: new Map<string, object>([
      ...state.answers,
      [`${taskPath(PAST_GATES.id)}/closed-gates`, CLOSED_GATES],
    ]),
  },
} as const;
