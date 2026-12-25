/**
 * What each number of a factory's reviews means, as `reviews.ts` computes it. `ofs reviews --help`
 * prints these, `--json` and the control room's read send them along, and docs/cli.md repeats them
 * word for word (a test checks that). It imports nothing: the help of a command is built each time
 * `ofs` starts.
 */
export const REVIEW_DEFINITIONS = {
  reviews:
    "A review is one visit of a stage for which the log names a reviewer (review.assigned) and that gave a verdict; it counts by the time of its verdict. A visit skipped for low risk, or one that ended without a verdict, is none.",
  rounds:
    "The reviews of a task that count in the range, over the tasks with at least one: the mean, and the middle one. The first review of a task is the first it ever had, by any review stage; every other one is a later one.",
  approvedFirst: "Tasks whose first review counts in the range and approved.",
  reviewTime:
    "From the start of the review's stage to its end, everything between counted (a check, a wait at a gate its agent asked for, a stopped runner). A review whose end the log does not hold is left out.",
  taskTime:
    "The time of all reviews of a task together, for the reviewed tasks that finished (completed, failed or cancelled) in the range, reviews before the range included. A task with a review of unknown length is left out.",
  share:
    "That time divided by the time from the task's creation to its last end.",
  between:
    "From the end of a review that asked for changes to the start of the task's next review: what a round costs beside the review itself. It counts by the start of the next review, for the model and the tier of the one that asked.",
  slowest:
    "Of each time, the 90th percentile by nearest rank: nine in ten took no longer.",
  cost: "What the agent turns of a review reported, for a first review, a later one and all reviews of a finished task; mean and middle one of those that reported any. What the runtime estimated for turns that reported no cost stands apart, marked ~, and is never added. A turn with neither is not counted as zero.",
  sentBackByReviewer:
    "How often a task went back to a stage before the review after the review had asked for changes, and in how many tasks. It counts by the time the task went back, once for a review. One that a person's answer let go on instead is not counted.",
  sentBackAfterApproval:
    "The same after a review that had approved: by an answer at a gate that sent the work back, or by anything else (a delivery, a check, another stage's result). It counts for the model and the tier of the review that approved.",
  findings:
    "The findings of the reviews, by severity and by category, and how many of them blocked. The category is the finding's own, else what it blocked as, else “no category”. A finding of an older log that does not say whether it blocked is counted, and is in no number of blocking ones; where no other is known to have blocked, that number has no value.",
  foundLate:
    "Findings that blocked, in a later review of a task, and that no earlier review of the task listed with the same file, line and severity (all the log holds of a finding's identity). One that may be such a finding, because the log does not say whether it blocked or in which file it is, is left out; where no other was found late, the number has no value.",
  groups:
    "Every number is given for all reviews, for each reviewer (the adapter and the model its turns ran on, else the one assigned) and for each risk tier. A task reviewed by two models counts its reviews with the model that ran each.",
  highRisk:
    "The reviews at high risk: how many ran on an escalation of the reviewer's role, and how many had none to run on, because no entry of the role named one that could be used. Each counts by the time of its verdict, as every review does, whether or not its task has finished.",
  highRules:
    "The factory's rules for high risk that matched the changes of those reviews, by their number in the factory's list when the review started, each with the conditions that were met. The count is of tasks, each once for a rule however often it was reviewed; a task that two rules matched counts for both. “No rule” is the tasks at high risk that no rule made so: the risk was declared, a stage set it, or it is the factory's default.",
  limits:
    "These numbers cannot tell a wrong finding from a right one, nor see what a review missed: that needs the record of a check after the merge.",
} as const satisfies Record<string, string>;
