/** What `ofs meets --json` prints (docs/cli.md). */
import type { TaskStatus } from "../exec/store.js";
import type { FactoryRef } from "./records.js";

/** Another open task this one would conflict with once one of the two has landed. */
interface Meeting {
  task: string;
  files: string[];
}

/** A target branch, at the newest commit of it that the checkout knows. */
export interface TargetAt {
  branch: string;
  commit: string;
}

/** What is said of a task in one of its repositories. */
export interface MeetsPlace {
  repository: string;
  /** Absent when it could not be told. */
  target?: TargetAt;
  /**
   * Whether the task merges with its target now. `nothing`: it has changed nothing yet.
   * `unavailable`: it could not be compared, and `reason` says why.
   */
  state: "merges" | "conflicts" | "nothing" | "unavailable";
  reason?: string;
  /** Whether work that is not committed was counted. */
  uncommitted: boolean;
  /** The files in conflict with the target now. */
  conflicts: string[];
  /** Without a commit to land: the open tasks it would conflict with. */
  meets: Meeting[];
  /** Tasks it was not compared with, since neither of the two merges with the target now. */
  notCompared: string[];
  /** With a commit to land: the files in conflict once it has landed, beyond `conflicts`. */
  onceLanded: string[];
}

export interface MeetsTask {
  id: string;
  name?: string;
  ticket?: string;
  status: TaskStatus;
  repositories: MeetsPlace[];
}

/** What is said of the commit to land, for each target the tasks have. */
export interface MeetsLanding {
  repository: string;
  target: TargetAt;
  /** The commit the name stands for; absent when the repository has none of that name. */
  commit?: string;
  /** The files in which the commit itself conflicts with the target: then no task was compared. */
  conflicts: string[];
  /** Why the commit could not be compared at all. */
  reason?: string;
}

export interface MeetsReport {
  factory: FactoryRef;
  /** The branch or commit that was asked about, as it was named. */
  asked?: string;
  landing?: MeetsLanding[];
  tasks: MeetsTask[];
}
