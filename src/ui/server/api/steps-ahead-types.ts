/**
 * The answer of `GET /api/task/<id>/steps-ahead` (`steps-ahead.ts`): the stages a task goes through
 * from where it is when nothing goes wrong. Types only, so the control room's page can name them
 * without the server's code.
 */

export interface StepAheadView {
  /** A stage without nested ones. */
  stage: string;
  /** The stages it is nested in, outermost first; absent for one of the blueprint itself. */
  within?: string[];
}

/**
 * How the list ends. `end`: with the end of the task. `choice`: before a choice the blueprint does
 * not settle, after the stage `after` (absent for a choice before a first stage), between the ways
 * `between` (stages, or `end`). `person`: the task is at the limit of a stage's visits, and a person
 * decides where it goes. `ended`: the task has ended, so nothing is ahead. `unread`: the runtime
 * holds no blueprint of the task that it can read.
 */
export type StepsEndView =
  | { kind: "end" | "person" | "ended" | "unread" }
  | { kind: "choice"; after?: string; between: string[] };

export interface TaskStepsAheadResponse {
  /**
   * The stage the task is in or has just left; absent before the first, for an ended task, and
   * while the task is about to enter a stage, which is then the first of `steps`.
   */
  at?: string;
  /** In the order the task comes to them; the stage it is in is not among them. */
  steps: StepAheadView[];
  ends: StepsEndView;
}
