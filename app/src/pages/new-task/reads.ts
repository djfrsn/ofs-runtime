/**
 * What New task reads: the repositories of its factory and their usual branch, from the answer the
 * frame already has (`/api/overview`); every branch there is, which the server asks the remote for; and from the factory's own file whether a request needs criteria.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  type Ask,
  type OverviewAnswer,
  overviewAnswer,
} from "../../data/reads.ts";
import { fileQuery } from "../definition/reads.ts";

const Factories = z.object({
  factories: z.array(
    z.object({
      id: z.string(),
      // Absent where the server does not know, or is of a version that does not say.
      repositories: z.array(z.string()).optional(),
      defaultBranch: z.string().optional(),
    }),
  ),
});

/** The repositories of `factory`; none where the server names none, or does not list the factory. */
export const repositoriesQuery = (ask: Ask, factory: string) =>
  queryOptions({
    ...overviewAnswer(ask),
    select: (answer: OverviewAnswer): readonly string[] =>
      Factories.parse(answer).factories.find(({ id }) => id === factory)
        ?.repositories ?? [],
  });

/** The branch a task of `factory` starts from when none is chosen; undefined where nobody says it. */
export const usualBranchQuery = (ask: Ask, factory: string) =>
  queryOptions({
    ...overviewAnswer(ask),
    select: (answer: OverviewAnswer) =>
      Factories.parse(answer).factories.find(({ id }) => id === factory)
        ?.defaultBranch,
  });

const Branches = z.object({
  branches: z.array(z.string()),
  unasked: z.boolean().optional(),
});

export const branchesKey = (factory: string) => ["branches", factory];

/** The branches of `factory`, once it is known to have a repository. No event tells of a branch. */
export const branchesQuery = (ask: Ask, factory: string, ready: boolean) =>
  queryOptions({
    queryKey: branchesKey(factory),
    enabled: ready,
    staleTime: 0,
    queryFn: async () => {
      const path = `/api/factory/${encodeURIComponent(factory)}/branches`;
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Branches.parse(await reply.json());
    },
  });

/** How far a line is set in. */
const depth = (line: string) => line.search(/\S/);

/** What stands at `key` in some lines of YAML: the rest of its line, and the lines set in under it. */
function at(lines: readonly string[], key: string): readonly string[] {
  const [first] = lines;
  if (first === undefined) return [];
  const from = lines.findIndex(
    (line) =>
      depth(line) === depth(first) && line.trimStart().startsWith(`${key}:`),
  );
  const line = lines[from];
  if (line === undefined) return [];
  const under = lines.slice(from + 1);
  const end = under.findIndex((one) => depth(one) <= depth(line));
  const rest = line.slice(line.indexOf(":") + 1).trim();
  return [
    ...(rest === "" ? [] : [rest]),
    ...(end < 0 ? under : under.slice(0, end)),
  ];
}

/**
 * Whether a `factory.yaml` says `x-ofs.request.criteria: required`, in lines of its own or in
 * braces. The server serves the file and not this rule; it refuses a request without criteria
 * itself, so a way of writing it that is not seen here costs a refusal that says why.
 */
export function requiresCriteria(yaml: string): boolean {
  const lines = yaml
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|\s)#.*$/, "").trimEnd())
    .filter((line) => line !== "" && line !== "---");
  const said = at(lines, "x-ofs");
  if (said[0]?.startsWith("{") === true)
    return /\brequest:\s*\{[^}]*\bcriteria:\s*["']?required\b/.test(
      said.join(" "),
    );
  const request = at(said, "request");
  return request[0]?.startsWith("{") === true
    ? /\bcriteria:\s*["']?required\b/.test(request.join(" "))
    : /^["']?required["']?$/.test(at(request, "criteria").join(" "));
}

/** Whether `factory` refuses a request without criteria, by its own file. */
export const criteriaRequiredQuery = (ask: Ask, factory: string) =>
  queryOptions({
    ...fileQuery(ask, factory, "factory.yaml"),
    select: ({ text }) => requiresCriteria(text),
  });
