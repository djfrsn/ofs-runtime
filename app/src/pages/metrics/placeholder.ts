/** Numbers with nothing in them: laid out and not shown while the real ones load. */
import type { GroupData, NumbersData } from "./reads.ts";

const NONE = { value: null, tasks: [] };
const NO_MEAN = { count: NONE, mean: null };

export const NO_GROUP: GroupData = {
  key: "",
  tasks: 0,
  completed: NONE,
  failed: NONE,
  failedResolved: NONE,
  cancelled: NONE,
  cost: {
    sum: NONE,
    median: NONE,
    estimated: NONE,
    tasksNotReported: NONE,
    turnsNotReported: NONE,
  },
  interventions: {
    gateAnswers: NO_MEAN,
    gateAnswersPerson: NO_MEAN,
    gateAnswersNonInteractive: NO_MEAN,
    kickbacks: NO_MEAN,
    retries: NO_MEAN,
    cancels: NO_MEAN,
  },
  clean: { share: NONE, of: 0 },
  timeToCompletion: { median: NONE, p90: NONE },
  rework: { stages: [], rejectedOutputs: NONE, failedChecks: [] },
};

export const PLACEHOLDER: NumbersData = {
  now: "",
  range: { kind: "", label: "", from: "", to: "" },
  split: "none",
  tasks: 1,
  finishedEver: 1,
  total: NO_GROUP,
  groups: [],
  denials: [],
  definitions: {},
  previous: { from: "", to: "", tasks: 0, total: NO_GROUP, denials: [] },
};
