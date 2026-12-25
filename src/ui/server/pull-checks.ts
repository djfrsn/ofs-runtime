/**
 * The checks of a commit as the forge lists them, made into the rows a person reads: each check
 * once by its newest attempt, in a state of few words, the ones that matter most first.
 */
import { z } from "zod";
import type {
  PullCheckState,
  PullCheckView,
} from "./api/pull-requests-types.js";

const time = z.iso.datetime().nullish().catch(null);
const text = z.string().nullish();

const checkRun = z.object({
  kind: z.literal("CheckRun"),
  id: z.string(),
  name: z.string(),
  status: z.string(),
  conclusion: text,
  title: text,
  startedAt: time,
  completedAt: time,
  detailsUrl: text,
  isRequired: z.boolean().nullish(),
  checkSuite: z
    .object({
      app: z.object({ name: z.string() }).nullish(),
      workflowRun: z
        .object({ event: z.string(), workflow: z.object({ name: z.string() }) })
        .nullish(),
    })
    .nullish(),
});

const jobStep = z.object({
  name: z.string(),
  status: z.string(),
  conclusion: text,
});

/** Some check runs of a suite, each with its steps. */
const stepRuns = z
  .object({
    nodes: z.array(
      z
        .object({
          id: z.string(),
          steps: z
            .object({ nodes: z.array(jobStep.nullable()).nullish() })
            .nullish(),
        })
        .nullable(),
    ),
  })
  .nullish();

/** What the forge answers to `STEP_FIELDS`. */
export const stepSuites = z
  .object({
    nodes: z.array(z.object({ going: stepRuns, failed: stepRuns }).nullable()),
  })
  .nullish();

const statusContext = z.object({
  kind: z.literal("StatusContext"),
  context: z.string(),
  state: z.string(),
  description: text,
  targetUrl: text,
  createdAt: time,
  isRequired: z.boolean().nullish(),
});

/** A check run (a job of a workflow, a check of an app) or a status an outside service set. */
export const checkNode = z.discriminatedUnion("kind", [
  checkRun,
  statusContext,
]);

type CheckRun = z.output<typeof checkRun>;
type StatusContext = z.output<typeof statusContext>;
type CheckNode = z.output<typeof checkNode>;

/** The steps of the check runs that show one, by the id of the run. */
type Steps = ReadonlyMap<string, readonly (z.output<typeof jobStep> | null)[]>;

/** What the query asks of each check of pull request `$number`. */
export const CHECK_FIELDS =
  "kind: __typename ... on CheckRun { id name status conclusion title startedAt completedAt detailsUrl " +
  "isRequired(pullRequestNumber: $number) " +
  "checkSuite { app { name } workflowRun { event workflow { name } } } } " +
  "... on StatusContext { context state description targetUrl createdAt " +
  "isRequired(pullRequestNumber: $number) }";

const STEP_RUNS =
  "{ nodes { id steps(first: 60) { nodes { name status conclusion } } } }";

/**
 * What it asks of the commit for the step a check is at or failed at. The forge takes about 60 ms
 * for the steps of each run, so only those of the runs that show one are asked for; one beyond
 * these counts says the name of its workflow instead.
 */
export const STEP_FIELDS =
  "checkSuites(first: 10) { nodes { " +
  `going: checkRuns(first: 20, filterBy: { statuses: [IN_PROGRESS] }) ${STEP_RUNS} ` +
  "failed: checkRuns(first: 10, filterBy: { conclusions: " +
  `[ACTION_REQUIRED, FAILURE, STARTUP_FAILURE, TIMED_OUT] }) ${STEP_RUNS} } }`;

export const stepsById = (suites: z.output<typeof stepSuites>): Steps =>
  new Map(
    (suites?.nodes ?? [])
      .flatMap((suite) => [suite?.going, suite?.failed])
      .flatMap((runs) => runs?.nodes ?? [])
      .flatMap((run) =>
        run === null ? [] : [[run.id, run.steps?.nodes ?? []] as const],
      ),
  );

const RESULT: ReadonlyMap<string, PullCheckState> = new Map([
  ["SUCCESS", "passed"],
  ["NEUTRAL", "skipped"],
  ["SKIPPED", "skipped"],
  ["ACTION_REQUIRED", "failed"],
  ["ERROR", "failed"],
  ["FAILURE", "failed"],
  ["STARTUP_FAILURE", "failed"],
  ["TIMED_OUT", "failed"],
  // The states of a status that has no result yet.
  ["EXPECTED", "queued"],
  ["PENDING", "running"],
]);

/** The state of a result; one this version does not know is no verdict, and no pass. */
const resultOf = (result: string): PullCheckState =>
  RESULT.get(result) ?? "stopped";

function stateOf(run: CheckRun): PullCheckState {
  if (run.status === "COMPLETED") return resultOf(run.conclusion ?? "");
  return run.status === "IN_PROGRESS" ? "running" : "queued";
}

/** The states a check no longer leaves by itself. */
const ENDED: ReadonlySet<PullCheckState> = new Set([
  "failed",
  "stopped",
  "passed",
  "skipped",
]);

export const hasEnded = (check: PullCheckView) => ENDED.has(check.state);

/** The step a job is at, or the first that failed in one that did. */
function stepOf(
  run: CheckRun,
  state: PullCheckState,
  all: Steps,
): string | undefined {
  const steps = all.get(run.id) ?? [];
  if (state === "running")
    return steps.findLast((step) => step?.status === "IN_PROGRESS")?.name;
  if (state !== "failed") return undefined;
  return steps.find((step) => resultOf(step?.conclusion ?? "") === "failed")
    ?.name;
}

/** An address a page may link to: `https:`, and with no sign-in in it. */
function httpsAddress(address: string | null | undefined): string | undefined {
  const url = URL.parse(address ?? "");
  const plain =
    url?.protocol === "https:" && url.username === "" && url.password === "";
  return plain ? url.href : undefined;
}

/** The fields of `view` that have a value. */
function withValues(
  view: PullCheckView,
  values: Partial<
    Record<
      "detail" | "by" | "startedAt" | "endedAt" | "url",
      string | null | undefined
    >
  >,
): PullCheckView {
  for (const key of ["detail", "by", "startedAt", "endedAt", "url"] as const) {
    const value = values[key]?.trim() ?? "";
    if (value !== "") view[key] = value;
  }
  return view;
}

function viewOfRun(run: CheckRun, steps: Steps): PullCheckView {
  const state = stateOf(run);
  return withValues(
    { name: run.name, state, required: run.isRequired === true },
    {
      detail:
        stepOf(run, state, steps) ??
        (run.title || run.checkSuite?.workflowRun?.workflow.name),
      by: run.checkSuite?.app?.name,
      startedAt: state === "queued" ? undefined : run.startedAt,
      endedAt: run.status === "COMPLETED" ? run.completedAt : undefined,
      url: httpsAddress(run.detailsUrl),
    },
  );
}

const viewOfStatus = (status: StatusContext): PullCheckView =>
  withValues(
    {
      name: status.context,
      state: resultOf(status.state),
      required: status.isRequired === true,
    },
    // A status says when it was set, which is neither when its work began nor how long it took.
    { detail: status.description, url: httpsAddress(status.targetUrl) },
  );

/**
 * What tells two checks apart. A job run again is listed once per run, and two workflows may each
 * have a job of one name.
 */
function identityOf(node: CheckNode): string {
  if (node.kind === "StatusContext") return JSON.stringify([node.context]);
  const run = node.checkSuite?.workflowRun;
  return JSON.stringify([node.name, run?.workflow.name, run?.event]);
}

/** Whether a run of a pull request reported it, and not one of a push or an outside service. */
export const isOfPull = (node: CheckNode): boolean =>
  node.kind === "CheckRun" &&
  node.checkSuite?.workflowRun?.event === "pull_request";

/** When this attempt began. One that has not begun is newer than every one that has. */
function beganAt(node: CheckNode): number {
  const at = node.kind === "StatusContext" ? node.createdAt : node.startedAt;
  return at ? Date.parse(at) : Number.POSITIVE_INFINITY;
}

const ORDER: readonly PullCheckState[] = [
  "failed",
  "stopped",
  "running",
  "queued",
  "expected",
  "passed",
  "skipped",
];

const rank = (check: PullCheckView) =>
  (check.required ? 0 : ORDER.length) + ORDER.indexOf(check.state);

/**
 * The rows: each check by its newest attempt; `required` names the checks the target branch asks
 * for, and one of them that has not reported gets a row that says so.
 */
export function checkViews(
  nodes: readonly CheckNode[],
  required: ReadonlySet<string>,
  steps: Steps,
): PullCheckView[] {
  const newest = new Map<string, CheckNode>();
  for (const node of nodes) {
    const key = identityOf(node);
    const before = newest.get(key);
    if (before === undefined || beganAt(node) >= beganAt(before))
      newest.set(key, node);
  }
  const views = [...newest.values()].map((node) =>
    node.kind === "CheckRun" ? viewOfRun(node, steps) : viewOfStatus(node),
  );
  for (const view of views) if (required.has(view.name)) view.required = true;
  const there = new Set(views.map(({ name }) => name));
  for (const name of required)
    if (!there.has(name))
      views.push({ name, state: "expected", required: true });
  return views.toSorted(
    (a, b) =>
      rank(a) - rank(b) ||
      a.name.localeCompare(b.name, "en", { numeric: true }),
  );
}
