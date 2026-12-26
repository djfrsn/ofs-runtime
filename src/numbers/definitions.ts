/** What each number of the Metrics page means (docs/ui.md, "Numbers"). */
import { CRITERIA_DEFINITIONS } from "./criteria.js";
import { DECISION_DEFINITIONS } from "./decisions.js";
import { HAND_DEFINITIONS } from "./hands.js";
import { REVIEW_DEFINITIONS } from "./review-definitions.js";
import { WORKER_TURNS_DEFINITIONS } from "./worker-turns.js";

/**
 * One line per number, as `report.ts` and the files beside it compute it. The server sends these with the numbers, so
 * the page never words a definition of its own; docs/ui.md repeats them word for word (a test
 * checks that).
 */
export const NUMBER_DEFINITIONS = {
  range:
    "A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.",
  scope: "One registered factory, or every registered factory together.",
  split:
    "The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.",
  ...WORKER_TURNS_DEFINITIONS,
  completed:
    "Tasks whose last terminal event in the range set the status completed.",
  failed: "Tasks whose last terminal event in the range set the status failed.",
  failedResolved:
    "Failed tasks in the range that are resolved and were not retried or opened again since: a person marked them as finished by hand (ofs resolve), or the runtime found their work in its target branch. They are counted as failed as well: the factory did not finish them.",
  cancelled:
    "Tasks whose last terminal event in the range set the status cancelled.",
  costSum:
    "The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero, and a cost the runtime estimated is counted under “Estimated” instead, never here. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves.",
  costMedian:
    "The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even.",
  costEstimated:
    "The sum of usage.estimatedCostUsd over the agent turns whose adapter reported no cost and whose model has a price: what the runtime worked out from the turn's tokens, not a cost anybody reported. It is never part of the sum above, and a reported cost is never estimated over.",
  costTasksNotReported:
    "Completed tasks in the range with neither a reported nor an estimated cost, a task whose agent turns have neither and a task with no agent turn alike.",
  costTurnsNotReported:
    "Agent turns of the completed tasks in the range with neither a reported cost nor a price to estimate one from. A turn with an estimate is not one of these.",
  gateAnswers:
    "gate.answered events of the tasks in the range, without the answers an approval at an earlier gate gave (ofs answer --to), since nobody acted at those gates; the mean is that count divided by the tasks in the range.",
  gateAnswersPerson:
    "Gate answers recorded as typed by a person in an interactive terminal.",
  gateAnswersNonInteractive:
    "Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s.",
  ...CRITERIA_DEFINITIONS,
  ...DECISION_DEFINITIONS,
  kickbacks:
    "edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back to be done again, to a stage the task entered no later than the gate's own or after an answer its gate declares as a rework. An answer that takes the next step once more is not one.",
  retries:
    "task.retried events: a person made a failed or cancelled task runnable again.",
  cancels: "task.cancelled events: a person stopped a task.",
  clean:
    "Of every task that ended in the range (completed, failed or cancelled; a task that checks the merged change of another one, ofs qa check, is not among them), the share that completed without needing a person: no act that only exists when something went wrong (an answer to a gate opened at a limit, a retry, a finished task opened again, a resolution by a person, or work done on the task from outside the factory): a failed or cancelled task counts against it.",
  ...HAND_DEFINITIONS,
  ttcMedian:
    "The middle time from task.created to the completing event, less any time between the end of a round and the task being opened again, over the completed tasks in the range.",
  ttcP90:
    "The time from task.created to the completing event at the 90th percentile by nearest rank: the value at position ceil(0.9 × n) of the sorted times.",
  rework:
    "Rework is how often a task was sent back: the times it entered a stage it had been in before and had first entered earlier than the stage it left, or entered the stage it had just left once more. From review back to implement and on to review again is one. A retry, a rejected output, a failed check and another run of a waiting command are not counted by themselves: only entering a stage is.",
  reworkStages:
    "Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2.",
  rejectedOutputs:
    "output.rejected events: a stage result the runtime sent back, because it did not match the output schema or because a check failed.",
  failedChecks: "check.ran events with passed false, by check name.",
  highRisk: REVIEW_DEFINITIONS.highRisk,
  highRules: REVIEW_DEFINITIONS.highRules,
  denials:
    "permission.decided events with the decision denied, by the class of the request: the first simple command of the line (wrappers and assignments skipped, a shell keyword as “shell <keyword>”), or, when the request named no command, the tool and whether its target was inside or outside the task’s workspace. No group holds a path of this machine; each row holds the reasons for the refusals and up to three of the requests as they were asked.",
} as const satisfies Record<string, string>;
