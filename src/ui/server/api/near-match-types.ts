/**
 * What the API says of a near match (docs/cli.md, "A near match"): in the detail of its task
 * (`GET /api/task/<id>`) and in the list of what waits on a person (`GET /api/inbox`).
 */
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
