/**
 * One case of `ofs bench reviewers`, ready to review: its prompt, built as a review stage builds
 * it (`reviewPrompt`), the criteria the review must answer, and where the reviewer works.
 *
 * A case comes from the suite's `cases.yaml` (pinned SHAs in the fixture repository) or from
 * **plain files** in a directory, which is how a recorded review round is replayed:
 *
 * | File | What |
 * | --- | --- |
 * | `request.txt` | the task's request (required) |
 * | `change.diff` | the whole change, as `git diff` prints it (required) |
 * | `criteria.txt` | acceptance criteria, in the format of `ofs run --criteria` |
 * | `repair.diff` | what changed since the previous review |
 * | `earlier.json` | the earlier reviews of the change, oldest first: an array of review results (`verdict`, `findings`, `criteria`), or `{ "maxVisits": n, "reviews": [...] }` |
 *
 * | `checkout.txt` | a repository's path, then a commit of it: the reviewer works in a worktree of that commit |
 *
 * The case's id is the directory's name. Without `checkout.txt` the reviewer works in an empty
 * directory and sees the change in the prompt only.
 *
 * What a review of such a case should find is in the case's key. It is read from another
 * directory (`key.ts`) and never becomes part of the prompt.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { criteriaOf, parseCriteria } from "../../exec/criteria.js";
import type { TaskCriterion } from "../../exec/events.js";
import { SHARED_MACHINE_NOTE } from "../../exec/agent-tests.js";
import { stageProtocol } from "../../exec/prompts.js";
import { gitDiff, renderDiff, type RenderedDiff } from "../diff.js";
import type { LooseEvent, ReviewContext } from "../evidence.js";
import {
  criterionIds,
  reviewResultSchema,
  type ReviewRules,
} from "../judge.js";
import { reviewPrompt, type ReviewPromptInput } from "../prompt.js";
import type { ChangedFile } from "../risk.js";
import { earlierReviews, type ReviewStanding } from "../rounds.js";
import { defaultReviewRules } from "../rules.js";
import { loadCaseKey, refuseKeyInCase, type CaseKey } from "./key.js";
import type { BenchCase } from "./suite.js";

/** The result protocol of a benchmark review: the one a review stage's turn is given, with the default text on tests, because no factory is read here. */
export const benchProtocol = (rules: ReviewRules): string =>
  stageProtocol(
    { name: "review" },
    reviewResultSchema(rules),
    [],
    SHARED_MACHINE_NOTE,
  );

export interface PreparedCase {
  id: string;
  /** The planted bug of a suite case; absent for a clean case and for a replayed one. */
  bug?: BenchCase["bug"];
  /** True for a plain-files case: a recorded round, with no expected outcome but its key's. */
  replay: boolean;
  /** What a review of a plain-files case should find; only the scoring reads it. */
  key?: CaseKey;
  /** What its reviews are judged by. */
  rules: ReviewRules;
  prompt: string;
  /** The ids of the criteria the review must answer. */
  criteria: string[];
  /** The commit the reviewer works in; absent: an empty directory. */
  checkout?: string;
  /** The repository of `checkout` when it is not the fixture repository (a replayed round). */
  checkoutRepo?: string;
}

/** The earlier reviews a case carries, as a review stage's log would hold them. */
const Earlier = z.union([
  z.array(z.unknown()),
  z.object({
    maxVisits: z.number().int().min(1).optional(),
    reviews: z.array(z.unknown()),
  }),
]);

/** Where the review stands, from the review results a case lists (oldest first). */
function standingOf(earlier: unknown, where: string): ReviewStanding {
  const parsed = Earlier.safeParse(earlier);
  if (!parsed.success)
    throw new Error(
      `${where}: the earlier reviews must be an array of review results, or { maxVisits, reviews }`,
    );
  const reviews = Array.isArray(parsed.data)
    ? parsed.data
    : parsed.data.reviews;
  const events: LooseEvent[] = reviews.map((outputs, i) => ({
    type: "output.accepted",
    stage: "review",
    payload: { visit: i + 1, attempt: 1, outputs },
  }));
  const visit = reviews.length + 1;
  const read = earlierReviews(events, "review", visit);
  if (read.length !== reviews.length)
    throw new Error(
      `${where}: ${reviews.length - read.length} of the earlier reviews are not review results (verdict and findings)`,
    );
  const limit = Array.isArray(parsed.data) ? undefined : parsed.data.maxVisits;
  // Without a limit of its own a replayed review is never told it is the last one.
  return { visit, maxVisits: limit ?? visit + 1, earlier: read };
}

function contextOf(
  request: string,
  criteria: readonly TaskCriterion[],
): ReviewContext {
  return criteria.length > 0
    ? {
        criteriaSource: "request-criteria",
        criteria: [...criteria],
        request,
        proof: [],
        checks: [],
      }
    : {
        criteriaSource: "request",
        criteria: [{ text: request }],
        proof: [],
        checks: [],
      };
}

/** What a case's prompt is built from, whichever way the case was given. */
interface CaseParts {
  id: string;
  rules: ReviewRules;
  request: string;
  criteria: readonly TaskCriterion[];
  diff: RenderedDiff;
  repair?: RenderedDiff;
  earlier?: unknown;
}

function promptOf(parts: CaseParts) {
  const context = contextOf(parts.request, parts.criteria);
  const ask: ReviewPromptInput = {
    title: `case \`${parts.id}\``,
    context,
    diff: parts.diff,
    rules: parts.rules,
    protocol: benchProtocol(parts.rules),
  };
  if (parts.earlier !== undefined)
    ask.standing = standingOf(parts.earlier, `case ${parts.id}`);
  if (parts.repair !== undefined)
    ask.repair = {
      review: Math.max(1, ask.standing?.earlier.length ?? 1),
      diff: parts.repair,
    };
  return {
    rules: parts.rules,
    prompt: reviewPrompt(ask),
    criteria: criterionIds(context),
  };
}

/** A patch between two commits of the fixture repository, cut like a review stage's. */
async function repoDiff(
  repoDir: string,
  range: { base: string; head: string },
  maxBytes: number,
): Promise<RenderedDiff> {
  const diff = await gitDiff(repoDir, range.base, range.head);
  return renderDiff(
    { available: true, repos: [{ repository: null, ...range, ...diff }] },
    maxBytes,
  );
}

/** A case of the suite: the diff `before..after` of the fixture repository, no evidence. */
export async function prepareSuiteCase(
  repoDir: string,
  benchCase: BenchCase,
  maxDiffBytes: number,
  rules = defaultReviewRules(),
): Promise<PreparedCase> {
  const given = criteriaOf(benchCase.criteria ?? []);
  const parts: CaseParts = {
    id: benchCase.id,
    rules,
    request: benchCase.request,
    criteria: given.criteria ?? [],
    diff: await repoDiff(
      repoDir,
      { base: benchCase.before, head: benchCase.after },
      maxDiffBytes,
    ),
  };
  if (benchCase.earlier !== undefined) parts.earlier = benchCase.earlier;
  if (benchCase.repairFrom !== undefined)
    parts.repair = await repoDiff(
      repoDir,
      { base: benchCase.repairFrom, head: benchCase.after },
      maxDiffBytes,
    );
  const out: PreparedCase = {
    id: benchCase.id,
    replay: false,
    checkout: benchCase.after,
    ...promptOf(parts),
  };
  if (benchCase.bug !== undefined) out.bug = benchCase.bug;
  return out;
}

/** The files a patch changes with their added and removed lines, read from its text. */
function patchFiles(patch: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (const line of patch.split(/\r?\n/)) {
    const path = /^\+\+\+ (?:b\/)?(.+)$/.exec(line)?.[1];
    const current = files.at(-1);
    if (path !== undefined && path !== "/dev/null")
      files.push({ path, added: 0, removed: 0 });
    else if (current === undefined || line.startsWith("---")) continue;
    else if (line.startsWith("+")) current.added += 1;
    else if (line.startsWith("-")) current.removed += 1;
  }
  return files;
}

/** A patch given as text, cut like a review stage's diff. */
function textDiff(
  patch: string,
  label: string,
  maxBytes: number,
): RenderedDiff {
  return renderDiff(
    {
      available: true,
      repos: [
        {
          repository: null,
          base: `${label}-before`,
          head: `${label}-after`,
          text: patch,
          files: patchFiles(patch),
        },
      ],
    },
    maxBytes,
  );
}

/**
 * A case given as plain files in `dir` (the table above), with its key when `keysDir` has one.
 * Throws naming the file that is wrong.
 */
export function loadFileCase(
  dir: string,
  maxDiffBytes: number,
  keysDir?: string,
  rules = defaultReviewRules(),
): PreparedCase {
  const root = resolve(dir);
  const read = (name: string, required: boolean): string | undefined => {
    const file = join(root, name);
    if (existsSync(file)) return readFileSync(file, "utf8");
    if (required) throw new Error(`${file} does not exist`);
    return undefined;
  };
  const id = basename(root);
  refuseKeyInCase(root, id);
  const request = (read("request.txt", true) ?? "").trim();
  if (request === "") throw new Error(`${join(root, "request.txt")} is empty`);
  const parts: CaseParts = {
    id,
    rules,
    request,
    criteria: [],
    diff: textDiff(read("change.diff", true) ?? "", "change", maxDiffBytes),
  };
  const criteria = read("criteria.txt", false);
  if (criteria !== undefined) {
    const parsed = parseCriteria(criteria);
    if (parsed.criteria === undefined)
      throw new Error(`${join(root, "criteria.txt")} ${parsed.problem}`);
    parts.criteria = parsed.criteria;
  }
  const repair = read("repair.diff", false);
  if (repair !== undefined)
    parts.repair = textDiff(repair, "repair", maxDiffBytes);
  const earlier = read("earlier.json", false);
  if (earlier !== undefined) {
    try {
      parts.earlier = JSON.parse(earlier);
    } catch {
      throw new Error(`${join(root, "earlier.json")} is not JSON`);
    }
  }
  const prepared: PreparedCase = { id, replay: true, ...promptOf(parts) };
  const checkout = read("checkout.txt", false);
  if (checkout !== undefined)
    Object.assign(prepared, checkoutOf(root, checkout));
  if (keysDir === undefined) return prepared;
  const repo = prepared.checkoutRepo;
  const key = loadCaseKey(keysDir, id, {
    outside: repo === undefined ? [root] : [root, repo],
    criteria: prepared.criteria,
  });
  return key === undefined ? prepared : { ...prepared, key };
}

/** `checkout.txt`: a repository's path on the first line, a commit of it on the second. */
function checkoutOf(
  root: string,
  text: string,
): Pick<PreparedCase, "checkout" | "checkoutRepo"> {
  const [repo, commit] = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (repo === undefined || commit === undefined)
    throw new Error(
      `${join(root, "checkout.txt")} needs two lines: a repository's path, then a commit`,
    );
  return { checkout: commit, checkoutRepo: resolve(root, repo) };
}
