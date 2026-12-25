/**
 * The pull request of a delivery, through the `gh` command line tool: the runtime looks for an
 * open pull request of the task's branch first and creates one only when there is none, so a
 * stage visited again, a retried task and a process restarted after a crash never open a second
 * one (docs/delivery.md).
 *
 * `gh` runs in the task's worktree and is given no `--repo`: it resolves the repository from the
 * same remote the push used. The description is handed over in a file (`--body-file`), so no
 * text an agent wrote is ever part of a command line.
 */
import { z } from "zod";
import type { NewEvent, OfsEvent } from "../exec/events.js";
import { mayHaveLanded } from "../exec/intervention-landing.js";
import { mergeNoticed, type MergedAs } from "../exec/intervention-noticed.js";
import { lastingFix } from "./lasting.js";
import { tail, withoutCredentials, type ProgramResult } from "./programs.js";
import { taskDelivery } from "./state.js";
import type { DeliveryTarget, RunTool, Step } from "./target.js";
import type { DeliverCause } from "./types.js";

/** A pull request of the task's branch that is already open. */
export interface OpenPullRequest {
  number: number;
  url: string;
  /** Whether it is a draft; the runtime reports it and never changes it. */
  draft: boolean;
  /** The branch it is open against, when `gh` said. */
  base?: string;
}

/** A pull request of the task's branch that has merged, as the forge gives it. */
export interface MergedPullRequest extends MergedAs {
  number: number;
}

/**
 * The event of the task's own pull request found merged, when no landing of the task can have
 * merged it. A pull request of the branch that the task did not deliver is not looked at.
 */
export function mergedByOthers(
  merged: readonly MergedPullRequest[],
  ask: { events: readonly OfsEvent[]; landing: ReadonlySet<string> },
): NewEvent[] {
  const own = taskDelivery(ask.events)?.number;
  const found = merged.find((pr) => pr.number === own);
  if (found === undefined || mayHaveLanded(ask.events, ask.landing)) return [];
  return [mergeNoticed("delivery", found)];
}

/** What `gh pr list --json …` answers. Anything else it prints is ignored. */
const PrList = z.array(
  z.looseObject({
    number: z.number(),
    url: z.string(),
    isDraft: z.boolean().optional(),
    baseRefName: z.string().optional(),
    state: z.string().optional(),
    mergeCommit: z.looseObject({ oid: z.string() }).nullish(),
    mergedBy: z.looseObject({ login: z.string() }).nullish(),
  }),
);

/** How many pull requests of the branch are read, newest first. */
const LIST_LIMIT = 30;

/** How `gh` failed, read from its own message: a reader sees the cause, not a stack of text. */
function ghCause(output: string): DeliverCause {
  // A right the token does not have: to sign in again gives the same one.
  if (/not accessible by/i.test(output)) return "repository-unreachable";
  if (
    /not logged in|authentication|gh auth login|HTTP 401|bad credentials|token/i.test(
      output,
    )
  )
    return "not-signed-in";
  if (
    /HTTP 404|HTTP 403|could not resolve to a repository|none of the git remotes|no git remotes|not a git repository|does not appear to be a git repository|could not determine/i.test(
      output,
    )
  )
    return "repository-unreachable";
  return "gh-failed";
}

/** A failed `gh` command as a step's problem, with what a person does about it. */
function ghProblem<T extends object>(
  what: string,
  result: ProgramResult,
  host: string | undefined,
): Step<T> {
  const output = `${result.stdout}\n${result.stderr}`;
  const cause = ghCause(output);
  const fix = lastingFix(result);
  const hostArg = host === undefined ? "" : ` --hostname ${host}`;
  const advice =
    cause === "not-signed-in"
      ? `; sign gh in for the runtime's environment: gh auth login${hostArg}`
      : fix !== undefined
        ? `; ${fix}`
        : cause === "repository-unreachable"
          ? "; check that the remote of the task's checkout is a repository this sign-in can reach"
          : "";
  return {
    problem: {
      cause,
      reason: `${what} failed: ${tail(output)}${advice}`,
      lasts: fix !== undefined,
    },
  };
}

/**
 * The repository `gh` works on, named outright when the remote is a forge's: without it `gh`
 * chooses one from the checkout's git configuration, which an agent can write.
 */
export function repoArgs(target: DeliveryTarget): string[] {
  return target.repo === undefined ? [] : ["--repo", target.repo];
}

/**
 * The open pull request of the task's branch, or none, and those of the branch that have merged:
 * one call for both.
 */
export async function findPullRequest(
  gh: string,
  target: DeliveryTarget,
  run: RunTool,
): Promise<Step<{ found?: OpenPullRequest; merged: MergedPullRequest[] }>> {
  const result = await run(
    gh,
    [
      "pr",
      "list",
      ...repoArgs(target),
      "--head",
      target.branch,
      "--state",
      "all",
      "--limit",
      String(LIST_LIMIT),
      "--json",
      "number,url,isDraft,baseRefName,state,mergeCommit,mergedBy",
    ],
    target.dir,
  );
  if (result.code !== 0) return ghProblem("gh pr list", result, target.host);
  let parsed: z.output<typeof PrList>;
  try {
    parsed = PrList.parse(JSON.parse(result.stdout.trim() || "[]"));
  } catch {
    return {
      problem: {
        cause: "gh-failed",
        reason: `gh pr list did not answer with the pull requests of ${target.branch} as JSON: ${tail(result.stdout)}`,
      },
    };
  }
  const merged = parsed.flatMap((pr): MergedPullRequest[] => {
    if (pr.state !== "MERGED") return [];
    const one: MergedPullRequest = { number: pr.number };
    if (pr.mergeCommit) one.commit = pr.mergeCommit.oid;
    if (pr.mergedBy) one.mergedBy = pr.mergedBy.login;
    return [one];
  });
  const first = parsed.find((pr) => (pr.state ?? "OPEN") === "OPEN");
  if (first === undefined) return { merged };
  const found: OpenPullRequest = {
    number: first.number,
    // Every URL that reaches a record goes through this, whichever `gh` command it came
    // from: a pull request's URL is public, but nothing the runtime logs may carry a
    // credential (docs/delivery.md).
    url: withoutCredentials(first.url),
    draft: first.isDraft ?? false,
  };
  if (first.baseRefName !== undefined) found.base = first.baseRefName;
  return { found, merged };
}

/** The pull request number in a pull request URL (`…/pull/42`). */
function numberIn(url: string): number | undefined {
  const match = /\/pull\/(\d+)/.exec(url);
  const digits = match?.[1];
  return digits === undefined ? undefined : Number(digits);
}

/** A pull request the runtime opened or updated. */
export interface DeliveredPullRequest {
  number: number;
  url: string;
  action: "opened" | "updated";
  /**
   * The branch the pull request stays open against, when it is not the one this delivery asked
   * for: GitHub does not let the target branch of a pull request in a stack be changed
   * (decision 320).
   */
  keptBase?: string;
}

/** How GitHub says that a pull request in a stack keeps its target branch. */
const STACKED_BASE = /part of a stack/i;

/** Opens the pull request of the task's branch. */
export async function createPullRequest(input: {
  gh: string;
  target: DeliveryTarget;
  title: string;
  bodyFile: string;
  draft: boolean;
  run: RunTool;
}): Promise<Step<DeliveredPullRequest>> {
  const { gh, target, title, bodyFile, draft, run } = input;
  const result = await run(
    gh,
    [
      "pr",
      "create",
      ...repoArgs(target),
      "--head",
      target.branch,
      "--base",
      target.base,
      "--title",
      title,
      "--body-file",
      bodyFile,
      ...(draft ? ["--draft"] : []),
    ],
    target.dir,
  );
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.code !== 0) return ghProblem("gh pr create", result, target.host);
  const url = withoutCredentials(output)
    .split(/\s+/)
    .map((word) => word.trim())
    .findLast((word) => numberIn(word) !== undefined);
  const number = url === undefined ? undefined : numberIn(url);
  if (url === undefined || number === undefined) {
    return {
      problem: {
        cause: "gh-failed",
        reason: `gh pr create did not print the URL of the pull request it opened for ${target.branch}: ${tail(output)}`,
      },
    };
  }
  return { number, url, action: "opened" };
}

/**
 * Updates the title, the description and the target branch of the pull request that is already
 * open. The draft state is not touched: `x-ofs.deliver.draft` says how a pull request is opened.
 *
 * `--base` is given at every update, not only at creation: the target branch of a task on top of
 * another one changes when that task's own pull request is merged or closed, and the base the
 * runtime logs has to be the base the pull request has (decision 316).
 *
 * GitHub refuses the change of the target branch while the pull request is in a stack. The title
 * and the description are then updated without it, and the answer says which branch the pull
 * request stays on, so the log holds the base it has and not the one that was asked for
 * (decision 320).
 */
export async function editPullRequest(input: {
  gh: string;
  target: DeliveryTarget;
  found: OpenPullRequest;
  title: string;
  bodyFile: string;
  run: RunTool;
}): Promise<Step<DeliveredPullRequest>> {
  const { gh, target, found, title, bodyFile, run } = input;
  const edit = (base: string[]) =>
    run(
      gh,
      [
        "pr",
        "edit",
        ...repoArgs(target),
        String(found.number),
        ...base,
        "--title",
        title,
        "--body-file",
        bodyFile,
      ],
      target.dir,
    );
  const updated: DeliveredPullRequest = {
    number: found.number,
    url: found.url,
    action: "updated",
  };
  let result = await edit(["--base", target.base]);
  if (
    result.code !== 0 &&
    found.base !== undefined &&
    found.base !== target.base &&
    STACKED_BASE.test(`${result.stdout}\n${result.stderr}`)
  ) {
    result = await edit([]);
    updated.keptBase = found.base;
  }
  if (result.code !== 0) {
    return ghProblem(`gh pr edit ${found.number}`, result, target.host);
  }
  return updated;
}
