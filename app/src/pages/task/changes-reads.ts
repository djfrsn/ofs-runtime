/**
 * The commits the runtime made for a task (`GET /api/task/<id>/commits`), and what they say of the
 * files the task changed. The log holds the paths of a commit, at most fifty of them, and how many
 * there were; it holds no subject and no count of lines.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { readOr, text, under } from "./depth-reads.ts";

const Commit = z.object({
  repository: z.string(),
  commit: z.string(),
  stage: text,
  visit: z.number().optional().catch(undefined),
  at: text,
  paths: z.array(z.string()),
  pathCount: z.number(),
  url: text,
});

const Commits = z.object({ commits: z.array(Commit) });

export type CommitData = z.infer<typeof Commit>;

/** The task's commits, oldest first; null from a server that has no such read. */
export const commitsQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["task", task, "commits"],
    queryFn: async () =>
      (await readOr(ask, under(task, "commits"), Commits))?.commits ?? null,
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

interface NamedFiles {
  readonly paths: readonly string[];
  /** Some commit changed more files than its event lists: there are more than these. */
  readonly more: boolean;
}

/** The files the commits name, each once, in the order they were first changed. */
export function filesOf(commits: readonly CommitData[]): NamedFiles {
  return {
    paths: [...new Set(commits.flatMap((one) => one.paths))],
    more: commits.some((one) => one.pathCount > one.paths.length),
  };
}

/** How many files that is, as it is read: `12`, or `50+` where there are more than were listed. */
export const countText = (files: NamedFiles) =>
  `${files.paths.length}${files.more ? "+" : ""}`;
