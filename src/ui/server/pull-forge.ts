/**
 * One read of one pull request from its forge: a single `gh api graphql` query, which changes
 * nothing. `gh` is started without a shell and with a time limit, in the cleaned environment of
 * the commands the runtime runs, and acts as whoever this machine's `gh` is signed in as. What it
 * prints when it fails is read for the kind of failure and passed on to nobody.
 */
import { z } from "zod";
import {
  programPath,
  runProgram,
  TOOL_ENV,
  type ProgramResult,
} from "../../deliver/programs.js";
import { buildCommandEnv } from "../../exec/command-env.js";
import { withEnvFile } from "../../exec/home.js";
import type {
  PullChangesView,
  PullCheckView,
  PullFileView,
  PullReadFailure,
  PullReadingView,
  PullState,
} from "./api/pull-requests-types.js";
import type { UiContext } from "./context.js";
import { cleaner } from "./doctor-text.js";
import {
  CHECK_FIELDS,
  checkNode,
  checkViews,
  isOfPull,
  STEP_FIELDS,
  stepsById,
  stepSuites,
} from "./pull-checks.js";

/** How long one read may take before `gh` is ended. */
const TIMEOUT_MS = 15_000;

/** The most checks one answer of the forge holds. */
const MOST = 100;

/** The most changed files one answer of the forge holds. */
const MOST_FILES = 100;

const QUERY =
  "query($owner: String!, $name: String!, $number: Int!) { " +
  "repository(owner: $owner, name: $name) { pullRequest(number: $number) { " +
  "title body state isDraft headRefOid additions deletions changedFiles " +
  `files(first: ${MOST_FILES}) { nodes { path additions deletions changeType } } ` +
  "baseRef { refUpdateRule { requiredStatusCheckContexts } rules(first: 50) { nodes { " +
  "parameters { ... on RequiredStatusChecksParameters { requiredStatusChecks { context } } } } } } " +
  `commits(last: 1) { nodes { commit { oid ${STEP_FIELDS} ` +
  `statusCheckRollup { state contexts(first: ${MOST}) { ` +
  `totalCount nodes { ${CHECK_FIELDS} } } } } } } } } }`;

const baseRef = z.object({
  refUpdateRule: z
    .object({
      requiredStatusCheckContexts: z.array(z.string().nullable()).nullish(),
    })
    .nullish(),
  rules: z
    .object({
      nodes: z.array(
        z
          .object({
            parameters: z
              .object({
                requiredStatusChecks: z
                  .array(z.object({ context: z.string() }))
                  .optional(),
              })
              .nullish(),
          })
          .nullable(),
      ),
    })
    .nullish(),
});

const pullRequest = z.object({
  title: z.string(),
  body: z.string(),
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  isDraft: z.boolean(),
  headRefOid: z.string(),
  // An answer without them (another forge's, an older one's) says nothing of the change.
  additions: z.number().optional(),
  deletions: z.number().optional(),
  changedFiles: z.number().optional(),
  files: z
    .object({
      nodes: z.array(
        z
          .object({
            path: z.string(),
            additions: z.number(),
            deletions: z.number(),
            changeType: z.string().optional(),
          })
          .nullable(),
      ),
    })
    .nullish(),
  baseRef: baseRef.nullish(),
  commits: z.object({
    nodes: z
      .array(
        z.object({
          commit: z.object({
            oid: z.string(),
            checkSuites: stepSuites,
            statusCheckRollup: z
              .object({
                state: z.string(),
                contexts: z.object({
                  totalCount: z.number(),
                  nodes: z.array(checkNode),
                }),
              })
              .nullable(),
          }),
        }),
      )
      .length(1),
  }),
});

type PullRequest = z.output<typeof pullRequest>;

const answer = z.object({
  data: z
    .object({
      repository: z.object({ pullRequest: pullRequest.nullable() }).nullable(),
    })
    .nullish(),
  errors: z
    .array(
      z.object({
        path: z.array(z.union([z.string(), z.number()])).optional(),
      }),
    )
    .optional(),
});

/** What the forge said of a pull request, before the task's log is held against it. */
export type ForgeReading = Omit<PullReadingView, "standing" | "pushed"> & {
  /** What the forge has as the head of the branch; it may be newer than `commit`. */
  head: string;
  /** `checks` without those of the pull request's own runs. */
  landedChecks: PullCheckView[];
  /** Whether a check among those that were not read may still be under way. */
  unreadGoing: boolean;
};

export type ForgeAnswer = ForgeReading | { failed: PullReadFailure };

/** What `gh` prints of each kind of failure, the first that matches. */
const FAILURES: readonly [RegExp, PullReadFailure][] = [
  [/rate limit|HTTP 429/i, "rate-limited"],
  [
    /gh auth login|HTTP 401|bad credentials|authentication required/i,
    "signed-out",
  ],
  [
    /could not resolve to a|HTTP 40[34]|not accessible|forbidden|SAML/i,
    "not-readable",
  ],
  [
    /error connecting|dial tcp|no such host|connection (?:refused|reset)|network is|TLS handshake|i\/o timeout|HTTP 50[234]/i,
    "offline",
  ],
];

/** What became of a `gh` that gave no answer. */
export function failureOf({ code, stderr }: ProgramResult): PullReadFailure {
  if (code === null) return /\bspawn\b/.test(stderr) ? "no-gh" : "timeout";
  const found = FAILURES.find(([said]) => said.test(stderr));
  // `gh` ends with 4 when it needs a sign-in, whatever its words.
  return found?.[1] ?? (code === 4 ? "signed-out" : "unexpected");
}

const STATE = {
  MERGED: "merged",
  CLOSED: "closed",
  OPEN: "open",
} satisfies Record<PullRequest["state"], PullState>;

const stateOf = ({ state, isDraft }: PullRequest): PullState =>
  state === "OPEN" && isDraft ? "draft" : STATE[state];

/** The checks the target branch takes no merge without, by name: of its rules and its protection. */
function requiredOf(pull: PullRequest): Set<string> {
  const rules = pull.baseRef?.rules?.nodes ?? [];
  return new Set([
    ...(pull.baseRef?.refUpdateRule?.requiredStatusCheckContexts ?? []).filter(
      (name) => name !== null,
    ),
    ...rules.flatMap(
      (rule) =>
        rule?.parameters?.requiredStatusChecks?.map(({ context }) => context) ??
        [],
    ),
  ]);
}

/** What the forge calls a list of checks that has not ended. */
const GOING = new Set(["EXPECTED", "PENDING"]);

/** What the pull request changes, as a part of its reading; no part where the forge did not count it. */
interface Changed {
  changes?: PullChangesView;
}

/** What became of a file, by the forge's word for it; any other word says nothing. */
const CHANGE_TYPES = new Map<string, NonNullable<PullFileView["change"]>>([
  ["ADDED", "added"],
  ["DELETED", "removed"],
  ["RENAMED", "renamed"],
  ["COPIED", "added"],
  ["MODIFIED", "changed"],
  ["CHANGED", "changed"],
]);

function fileOf(
  file: { path: string; additions: number; deletions: number } & {
    changeType?: string | undefined;
  },
  clean: (text: string) => string,
): PullFileView {
  const view: PullFileView = {
    path: clean(file.path),
    added: file.additions,
    removed: file.deletions,
  };
  const change = CHANGE_TYPES.get(file.changeType ?? "");
  if (change !== undefined) view.change = change;
  return view;
}

function changedOf(
  pull: PullRequest,
  clean: (text: string) => string,
): Changed {
  const { additions, deletions, changedFiles } = pull;
  if (
    additions === undefined ||
    deletions === undefined ||
    changedFiles === undefined
  )
    return {};
  const list = (pull.files?.nodes ?? []).flatMap((file) =>
    file === null ? [] : [fileOf(file, clean)],
  );
  return {
    changes: {
      files: changedFiles,
      added: additions,
      removed: deletions,
      list,
    },
  };
}

function readingOf(
  pull: PullRequest,
  readAt: string,
  clean: (text: string) => string,
): ForgeReading {
  const [last] = pull.commits.nodes;
  const rollup = last?.commit.statusCheckRollup;
  const contexts = rollup?.contexts;
  const nodes = contexts?.nodes ?? [];
  const unread = Math.max(0, (contexts?.totalCount ?? 0) - nodes.length);
  // A required check may be among those that were not read, and a pull request that is over waits
  // for none: only then is one that is not listed one that has not reported.
  const missing = unread === 0 && pull.state === "OPEN";
  const required = requiredOf(pull);
  const steps = stepsById(last?.commit.checkSuites);
  const viewsOf = (some: typeof nodes) =>
    checkViews(some, required, steps)
      .filter(({ state }) => missing || state !== "expected")
      .map((check) => {
        check.name = clean(check.name);
        if (check.detail !== undefined) check.detail = clean(check.detail);
        return check;
      });
  return {
    ...changedOf(pull, clean),
    readAt,
    title: clean(pull.title),
    body: clean(pull.body),
    state: stateOf(pull),
    commit: last?.commit.oid ?? pull.headRefOid,
    head: pull.headRefOid,
    checks: viewsOf(nodes),
    landedChecks: viewsOf(nodes.filter((node) => !isOfPull(node))),
    unread,
    // The forge's own word for the whole list: it says no more of the ones that were read.
    unreadGoing: unread > 0 && GOING.has(rollup?.state ?? ""),
  };
}

/** The parts of the answer that say what the pull request changes. */
const OF_CHANGE = ["files", "additions", "deletions", "changedFiles"];

type ForgeError = NonNullable<z.output<typeof answer>["errors"]>[number];

const ofChange = ({ path = [] }: ForgeError) =>
  OF_CHANGE.some((part) => path.includes(part));

/**
 * An error beside the data leaves a hole in it. One about the target's rules only leaves unsaid
 * what is required, one about the steps at which step a check is, and one about the change only
 * what it changes (a forge may keep a large diff back); any other may hide a check, and then
 * nothing is said of the checks at all.
 */
const holed = (answered: z.output<typeof answer>) =>
  (answered.errors ?? []).some(
    (error) =>
      !error.path?.includes("baseRef") &&
      !error.path?.includes("checkSuites") &&
      !ofChange(error),
  );

function parsed(stdout: string): z.output<typeof answer> | undefined {
  try {
    return answer.safeParse(JSON.parse(stdout)).data;
  } catch {
    return undefined;
  }
}

/** `https://host/owner/name/pull/7`, as the runtime records it, and nothing else. */
const ADDRESS =
  /^https:\/\/(?<host>[a-z0-9][a-z0-9.-]*(?::\d{1,5})?)\/(?<owner>[\w.-]+)\/(?<name>[\w.-]+)\/pull\/(?<number>\d{1,9})\/?$/i;

/** Runs the query with `gh`; nothing where this machine has none. */
async function ask(
  ctx: UiContext,
  config: ReturnType<UiContext["home"]["config"]>,
  { host = "", owner = "", name = "", number = "" }: Record<string, string>,
): Promise<ProgramResult | undefined> {
  const parent = withEnvFile(ctx.home.env);
  const env = {
    ...buildCommandEnv({ parent, pass: config.commands.env.pass }),
    ...TOOL_ENV,
  };
  const gh = programPath("gh", env);
  if (gh === undefined) return undefined;
  return runProgram(
    gh,
    // A value after `-f` is text whatever it holds; the number, digits only, is typed by `-F`.
    [
      "api",
      "graphql",
      "--hostname",
      host,
      "-f",
      `query=${QUERY}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-F",
      `number=${number}`,
    ],
    { cwd: ctx.home.home, env, timeoutMs: TIMEOUT_MS },
  );
}

/** Asks the forge once. It never throws for what `gh` or the forge does. */
export async function readForge(
  ctx: UiContext,
  url: string,
): Promise<ForgeAnswer> {
  const { groups } = ADDRESS.exec(url) ?? {};
  if (groups === undefined) return { failed: "no-address" };
  let config: ReturnType<typeof ctx.home.config>;
  try {
    config = ctx.home.config();
  } catch {
    return { failed: "config" };
  }
  const readAt = ctx.nowIso();
  const result = await ask(ctx, config, groups);
  if (result === undefined) return { failed: "no-gh" };
  const answered = parsed(result.stdout);
  const pull = answered?.data?.repository?.pullRequest;
  if (answered === undefined || !pull || holed(answered))
    return {
      failed: result.code === 0 ? "unexpected" : failureOf(result),
    };
  // What people wrote is prose: this machine's folders and credentials are taken out of it, and
  // what merely looks like a path is left, since a description names routes and files.
  const clean = cleaner(ctx.home.home, config, ctx.home.env, { prose: true });
  const reading = readingOf(pull, readAt, clean);
  // A change the forge kept a part of back is not said in part.
  if (answered.errors?.some(ofChange)) delete reading.changes;
  return reading;
}
