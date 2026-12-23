/** The shape of the made-up answers for the page of a task. */
import type {
  RepositoryView,
  TaskDetailView as ServerTask,
} from "../../../../src/ui/server/api-types.ts";

/**
 * A task as `ofs ui --next` answers for it: the task of the read server, with its workspace and
 * worktrees named by their paths from the runtime's home (`workspace` is `folder` and `present`,
 * and a repository has `folder` in place of `path`). The page reads none of the three.
 */
export type TaskDetailView = Omit<ServerTask, "workspace" | "repositories"> & {
  workspace: { folder: string; present: boolean };
  repositories: (Omit<RepositoryView, "path"> & { folder: string })[];
  /** The acceptance criteria in force, and what happened to each: the task read's two fields. */
  criteria?: { id: string; text: string }[];
  criteriaHistory?: {
    id: string;
    text: string;
    removed: boolean;
    steps: {
      what: "added" | "changed" | "removed";
      at?: string;
      gate?: string;
    }[];
  }[];
};

export interface TaskResponse {
  now: string;
  task: TaskDetailView;
}
