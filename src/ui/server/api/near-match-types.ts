/**
 * What the API says of a near match (docs/cli.md, "A near match"): in the detail of its task
 * (`GET /api/task/<id>`) and in the list of what waits on a person (`GET /api/inbox`), and in
 * short in the lists of tasks (`GET /api/tasks`, `GET /api/overview`).
 */
import type { ActorView, FactoryRefView, TaskStatus } from "../api-types.js";

interface NearMatchFileView {
  path: string;
  /** The task's repository the file is in, when it is not the commit's. */
  repo?: string;
  /** Set for a file only one of the two changes has: a binary one is then listed without lines. */
  only?: "task" | "target";
  /** How many lines only the task's work has, and the first of them, each with its `+` or `-`. */
  taskLines: number;
  onlyTask: string[];
  /** How many lines only the commit has, and the first of them. */
  targetLines: number;
  onlyTarget: string[];
}

/** A commit of the target that may hold a failed or cancelled task's work, not answered yet. */
export interface NearMatchView {
  repo: string;
  /** The target branch it is on; absent in a log from before it was recorded. */
  branch?: string;
  commit: string;
  title: string;
  committedAt: string;
  /** Of the `total` lines the task changed, how many the commit changes too. */
  matching: number;
  total: number;
  /** The files that differ, at most 20 of `filesTotal`. */
  files: NearMatchFileView[];
  filesTotal: number;
  /** When the runner found it. */
  at: string;
}

/** A near match in short: the commit, and how much of the task's work it holds. */
export type MatchView = Omit<
  NearMatchView,
  "title" | "committedAt" | "files" | "filesTotal"
>;

/** What the row of a task says of it, and its detail too. */
export interface NearMatchRow {
  /** The near match that waits for an answer; absent when none does. */
  looksFinished?: MatchView;
  /**
   * The one a person confirmed, which resolved the task. The task was then not finished by hand:
   * nobody said who did the work, only that it is there.
   */
  confirmed?: MatchView;
}

/** One line of what happened with the near matches of a task: a commit found, or a no to one. */
export interface NearMatchStepView {
  kind: "found" | "refused";
  at: string;
  repo: string;
  branch?: string;
  commit: string;
  matching: number;
  total: number;
  /** Who said no, and the words left with it; absent on `found`, which the runner writes. */
  by?: string;
  delegate?: string;
  for?: string;
  actor?: ActorView;
  note?: string;
}

/** What the page of one task says beside that. */
export interface NearMatchDetail {
  /** Every one that does not wait any more, oldest first; absent when there is none. */
  nearMatchSteps?: NearMatchStepView[];
}

/** A failed or cancelled task whose near match waits, as `GET /api/overview` lists it. */
export interface LooksFinishedView {
  factory: FactoryRefView;
  id: string;
  ticket?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  title: string;
  status: TaskStatus;
  match: MatchView;
}
