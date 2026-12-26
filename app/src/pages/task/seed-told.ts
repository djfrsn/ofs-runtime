/** What the workers of made-up tasks left: a summary, complaints, and attempts that failed. */
import type { VisitAttemptView } from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { TaskDetailView } from "./seed-types.ts";

export const TOLD: Pick<TaskDetailView, "summary" | "complaints"> = {
  summary: {
    stage: "review",
    at: minutesAgo(12),
    text: "The search index is now built **once a night** by `jobs/index.ts`. A save only marks its entry as changed.\n\n- The old index answers until the new one is whole.\n- A build that fails keeps the old index and says so in the log.\n\nThe review asked for one fix to the swap, which was made.",
  },
  complaints: [
    {
      id: "c-1",
      stage: "implement",
      what: "A test of the index fails about 1 time in 4",
      how: "It reads the clock of the machine. Running it again passed, so every run was made twice.",
      cost: "9 minutes",
    },
    {
      id: "c-2",
      stage: "implement",
      what: "The guide names a file that moved",
      how: "`docs/search.md` points to `src/search.ts`, which is `src/search/index.ts` now.",
      cost: "6 minutes",
    },
  ],
};

const TESTS = { name: "unit-tests", command: "npm test -- test/index" };

/** The second was cut by a limit, so no check ran after it. */
export const THREE_ATTEMPTS: VisitAttemptView[] = [
  {
    attempt: 1,
    startedAt: minutesAgo(31),
    endedAt: minutesAgo(27),
    outcome: "check-failed",
    check: {
      ...TESTS,
      exitCode: 1,
      timedOut: false,
      event: "e-fail1-check1",
    },
  },
  {
    attempt: 2,
    startedAt: minutesAgo(27),
    endedAt: minutesAgo(22),
    outcome: "cut",
    cut: {
      limit: "stall",
      limitSeconds: 120,
      lastActivity: "running npm test -- test/index",
    },
  },
  {
    attempt: 3,
    startedAt: minutesAgo(22),
    endedAt: minutesAgo(9),
    outcome: "check-failed",
    check: {
      ...TESTS,
      exitCode: 1,
      timedOut: false,
      event: "e-fail1-check3",
    },
  },
];
