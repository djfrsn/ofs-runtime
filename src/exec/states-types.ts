/**
 * How far a task is in the states of its factory, as `ofs show`, MCP and the control room's server
 * give it. Types only and no import, so the page can name them without the runtime behind them.
 */

/** What a mark says of a commit. */
export type MarkResult = "green" | "red";

/** A mark a task has: the newest of its name. */
export interface TaskMark {
  /** Its name, one of `x-ofs.states` of the factory when it was given. */
  mark: string;
  result: MarkResult;
  /** The full id of the commit it was said of. */
  commit: string;
  link?: string;
  reason?: string;
}

/** How a part stands. `open`: not come to yet. `not-needed`: the task's route leaves it out. */
export type PartStanding =
  | "green"
  | "running"
  | "waiting"
  | "failed"
  | "open"
  | "not-needed";

export interface StatePart {
  name: string;
  kind: "stage" | "mark";
  is: PartStanding;
  /** Of a mark that was given: the commit it was said of, and what was said with it. */
  commit?: string;
  link?: string;
  reason?: string;
}

export interface StateView {
  name: string;
  /** Every needed part is green, and every state before it is reached. */
  reached: boolean;
  /** How many of the needed parts are green. */
  green: number;
  /** How many parts are needed. */
  of: number;
  parts: StatePart[];
}

/** How far a task is in the states of its factory. */
export interface TaskStates {
  /** The last state reached; absent before the first. */
  reached?: string;
  /** In the factory's order; empty for a task created before its factory named any. */
  states: StateView[];
  /** The marks it has that are in none of its states. */
  marks?: TaskMark[];
}
