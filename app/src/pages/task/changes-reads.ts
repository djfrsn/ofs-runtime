/**
 * The commits the runtime made for a task (`GET /api/task/<id>/commits`), and what they say of the
 * files the task changed. The log holds the paths of a commit, at most fifty of them, and how many
 * there were. A commit from before its size was recorded has none, and one may have no title.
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
  title: text,
  size: z
    .object({ added: z.number(), removed: z.number() })
    .nullish()
    .catch(undefined),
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

interface NamedFile {
  readonly repository: string;
  readonly path: string;
}

interface NamedFiles {
  readonly files: readonly NamedFile[];
  /** Some commit changed more files than its event lists: there are more than these. */
  readonly more: boolean;
}

/** The files the commits name, each once, in the order they were first changed. */
export function filesOf(commits: readonly CommitData[]): NamedFiles {
  const files = new Map<string, NamedFile>();
  for (const { repository, paths } of commits)
    for (const path of paths)
      files.set(`${repository} ${path}`, { repository, path });
  return {
    files: [...files.values()],
    more: commits.some((one) => one.pathCount > one.paths.length),
  };
}

/** How many files that is, as it is read: `12`, or `50+` where there are more than were listed. */
export const countText = (files: NamedFiles) =>
  `${files.files.length}${files.more ? "+" : ""}`;

/** The repository's name without the forge it is looked for on: `owner/name`. */
const plainName = (repository: string) => repository.replace(/^github:/, "");

/**
 * The repository of the task, as its log names it, whose pull request is at `url`: the one the
 * address names, else the one a commit of the task is in.
 */
export const repositoryAt = (commits: readonly CommitData[], url: string) =>
  (
    commits.find(({ repository }) =>
      url.toLowerCase().includes(`/${plainName(repository).toLowerCase()}/`),
    ) ?? commits.at(-1)
  )?.repository;
