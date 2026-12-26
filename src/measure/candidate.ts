import type { OfsEvent } from "../exec/events.js";
import { withoutGrades } from "../exec/given-grades.js";
import { landedOf } from "../exec/landed.js";
import { workEvents } from "../exec/rounds.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { ownChangeBase } from "../exec/task-base.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { syncedTarget } from "../deliver/state.js";
import type { EffectiveFactory, JsonObject } from "../model/types.js";
import { changedFiles } from "../proof/checkout.js";
import { matchesAny } from "../review/glob.js";
import { refId } from "../registry/git.js";
import { riskConfig } from "../review/risk.js";
import { doneBy } from "./evidence.js";
import { MeasureError } from "./scorers.js";
import type { TaskAuthor } from "./task-state-types.js";
import { gitOk } from "./trial-git.js";

/**
 * A benchmark task made from a finished task of the factory, whose change is on its target branch.
 * Everything in it is from the task's own log and from git: no forge is asked and no model.
 */

export interface CandidateInput {
  /** The factory's store, which holds the task. */
  store: Store;
  task: TaskRecord;
  factory: EffectiveFactory;
  /** `owner/name` -> local checkout path, from the machine config. */
  checkouts: Readonly<Record<string, string>>;
}

export interface Candidate {
  slug: string;
  /** What its file holds, but for the names, which are found once the exam's files are there. */
  data: JsonObject & { "x-ofs": JsonObject };
  /** The checkout that has the exam's files at `commit`. */
  checkout: string;
  commit: string;
  /** The files of the exam, seen from the repository. */
  exam: string[];
  /** What a person should know of how it was made. */
  notes: string[];
}

/** The forge of a repository whose factory names none. */
const DEFAULT_FORGE = "github.com";

/** The one repository the task worked in, as a starting commit names it. */
function repositoryOf(
  { factory, checkouts }: CandidateInput,
  events: readonly OfsEvent[],
) {
  const repos = workspaceRecord(events)?.repos ?? [];
  const [repo] = repos;
  if (repo === undefined || repos.length > 1)
    throw new MeasureError(
      `a benchmark task is made from a task that worked in one repository of the factory, and this one worked in ${repos.length}`,
    );
  const [forge, key = ""] = repo.repository.includes(":")
    ? repo.repository.split(":")
    : [undefined, repo.repository];
  const declared = factory.repositories.find(
    ({ owner, name }) => `${owner}/${name}` === key,
  )?.codeForge;
  const checkout = checkouts[repo.repository] ?? checkouts[key];
  if (checkout === undefined)
    throw new MeasureError(
      `repository ${key} is not mapped to a local checkout`,
    );
  return {
    named: `${forge ?? declared ?? factory.codeForges[0] ?? DEFAULT_FORGE}:${key}`,
    checkout,
    base: repo.baseCommit,
  };
}

/** Where the log has the commit from; a person's note of a merge names none. */
const WHENCE =
  "A benchmark task is made from the commit that landed the change. The log names it when the factory landed the change, when it noticed the merge, and when a person resolved a failed task with it; a note of a merge names none";

/** The commit that landed the change, of those the log names the newest that the checkout has. */
async function landedCommit(
  { store, task }: CandidateInput,
  checkout: string,
): Promise<string> {
  const landed = landedOf(store, task);
  if (landed === undefined)
    throw new MeasureError(
      `the log of task ${task.id} does not say that its change landed. ${WHENCE}`,
    );
  for (const commit of landed.commits)
    if (await gitOk(checkout, ["cat-file", "-e", `${commit}^{commit}`]))
      return commit;
  throw new MeasureError(
    landed.commits.length === 0
      ? `the log of task ${task.id} says that its change landed, but not in which commit. ${WHENCE}`
      : `the commit that landed task ${task.id} (${landed.commits[0]?.slice(0, 12) ?? ""}) is not in the local checkout (fetch it first)`,
  );
}

/** The last commit of the task's own branch. */
function lastCommit(events: readonly OfsEvent[]): string | undefined {
  const made = events.findLast((e) => e.type === "workspace.committed");
  return made?.type === "workspace.committed" ? made.payload.commit : undefined;
}

interface Commits {
  start: string;
  end: string;
  /** What could not be compared. */
  note?: string;
}

/**
 * From where to where the change that landed goes: from the commit before the landing's, or from
 * the task's own base when its commits were taken as they are. A landing that lacks files the task
 * changed is refused: the exam would be of half a change. Without the task's own last commit nobody
 * can tell, and a note says so.
 */
async function commitsOf(
  input: CandidateInput,
  events: readonly OfsEvent[],
  { checkout, base }: { checkout: string; base: string },
): Promise<Commits> {
  const end = await landedCommit(input, checkout);
  const head = lastCommit(events);
  const own =
    head !== undefined &&
    (await gitOk(checkout, ["cat-file", "-e", `${head}^{commit}`]))
      ? {
          start: await ownChangeBase(
            checkout,
            base,
            syncedTarget(events),
            head,
          ),
          end: head,
        }
      : undefined;
  if (own?.end === end) return own;
  const start = `${end}^1`;
  if (!(await gitOk(checkout, ["rev-parse", "--verify", "--quiet", start])))
    throw new MeasureError(
      `commit ${end.slice(0, 12)}, which landed the task, has no commit before it to start from`,
    );
  if (own === undefined)
    return {
      start,
      end,
      note: `the task's own last commit is not in its log or not in the local checkout, so nobody compared it with commit ${end.slice(0, 12)}: look whether that holds the whole change`,
    };
  const landed = new Set(
    (await changedFiles(checkout, start, end)).map(({ path }) => path),
  );
  const missing = (await changedFiles(checkout, own.start, own.end))
    .map(({ path }) => path)
    .filter((path) => !landed.has(path));
  if (missing.length > 0)
    throw new MeasureError(
      `commit ${end.slice(0, 12)} does not hold the whole change of task ${input.task.id}: ${missing.slice(0, 5).join(", ")} ${missing.length === 1 ? "is" : "are"} not in it. A change that landed in several commits cannot be made into a benchmark task`,
    );
  return { start, end };
}

interface Check {
  name: string;
  run: string;
  timeoutSeconds?: number;
}

/** The commands the task's checks ran, by the last run of each; those that then passed. */
function recordedChecks(events: readonly OfsEvent[]): Check[] {
  const last = new Map<string, { check: Check; passed: boolean }>();
  for (const e of events)
    if (e.type === "check.ran") {
      const { name, command: run, passed } = e.payload;
      last.set(run, { check: { name, run }, passed });
    }
  return [...last.values()].flatMap(({ check, passed }) =>
    passed ? [check] : [],
  );
}

/** The commands of the proof plan a person approved last that run a test of the exam. */
function provenBy(
  events: readonly OfsEvent[],
  exam: readonly string[],
): Check[] {
  const approved = events.findLast((e) => e.type === "proof.plan.approved");
  const digest =
    approved?.type === "proof.plan.approved"
      ? approved.payload.planDigest
      : undefined;
  const recorded = events.findLast(
    (e) => e.type === "proof.plan.recorded" && e.payload.planDigest === digest,
  );
  if (recorded?.type !== "proof.plan.recorded") return [];
  const checks = new Map<string, Check>();
  for (const { id, proof } of recorded.payload.plan.criteria) {
    if (proof?.type !== "test" || checks.has(proof.run)) continue;
    if (!proof.files.some((file) => exam.includes(file))) continue;
    const check: Check = { name: `exam-${id}`, run: proof.run };
    if (proof.timeoutSeconds !== undefined)
      check.timeoutSeconds = proof.timeoutSeconds;
    checks.set(proof.run, check);
  }
  return [...checks.values()];
}

/** A command that asks the runtime for something only a task's stage has. */
const NEEDS_A_STAGE = /\bOFS_\w+/;

interface ExamChecks {
  checks: Check[];
  /** The names of those that are the repository's other tests. */
  others: string[];
  notes: string[];
}

/** The commands of the exam and of the repository's other tests, each name once. */
function checksOf(
  events: readonly OfsEvent[],
  exam: readonly string[],
): ExamChecks {
  const notes: string[] = [];
  const recorded = recordedChecks(events).filter(({ name, run }) => {
    const asks = NEEDS_A_STAGE.exec(run)?.[0];
    if (asks !== undefined)
      notes.push(
        `check ${name} is left out: it reads ${asks}, which only a task has`,
      );
    return asks === undefined;
  });
  const proven = provenBy(events, exam);
  const first = proven.length > 0 ? proven : recorded;
  if (first.length === 0)
    throw new MeasureError(
      "the task's log names no command that ran its tests: neither an approved proof plan nor a check that passed",
    );
  if (proven.length === 0)
    notes.push(
      "no approved proof plan names the tests, so the exam is run by the task's own checks",
    );
  const other = recorded.filter(({ run }) => !first.some((c) => c.run === run));
  const used = new Set<string>();
  const own = ({ name, ...check }: Check): Check => {
    let free = name;
    for (let i = 2; used.has(free); i += 1) free = `${name}-${i}`;
    used.add(free);
    return { name: free, ...check };
  };
  const exams = first.map(own);
  const others = other.map(own);
  return {
    checks: [...exams, ...others],
    others: others.map(({ name }) => name),
    notes,
  };
}

/** Whether a person ended the work: then nobody can say which part of it was a model's. */
const byPerson = (events: readonly OfsEvent[], { resolved }: TaskRecord) =>
  resolved?.commit !== undefined &&
  events.some(
    (e) => e.type === "task.resolved" && e.payload.actor?.kind === "person",
  );

function authorOf(
  { factory, task }: CandidateInput,
  events: readonly OfsEvent[],
): TaskAuthor {
  const agent = byPerson(events, task)
    ? undefined
    : doneBy(factory, events, { kind: "task" });
  return agent === undefined ? { kind: "person" } : { kind: "model", ...agent };
}

const firstLine = (text: string): string =>
  (text.trim().split("\n")[0] ?? "").replace(/^#+\s*/, "").slice(0, 100);

/** The request as it was written, without what a scorer said of other tasks: only a log holds that. */
const requestOf = ({ request }: TaskRecord): string =>
  withoutGrades(request, () => true, "(the grade of a scorer, left out)");

/** The candidate; throws `MeasureError` when the task's record or git does not hold what it needs. */
export async function candidateOf(input: CandidateInput): Promise<Candidate> {
  const { store, task, factory } = input;
  const events = workEvents(store, task.id);
  const { named, checkout, base } = repositoryOf(input, events);
  const commits = await commitsOf(input, events, { checkout, base });
  const { testFiles } = riskConfig(factory);
  const exam = (await changedFiles(checkout, commits.start, commits.end))
    .filter(({ status, path }) => status !== "D" && matchesAny(path, testFiles))
    .map(({ path }) => path);
  if (exam.length === 0)
    throw new MeasureError(
      `no test landed with the change of task ${task.id}, so there is no exam (test files: ${testFiles.join(", ")})`,
    );
  const { checks, others, notes } = checksOf(events, exam);
  if (commits.note !== undefined) notes.push(commits.note);
  const request = requestOf(task);
  if (request !== task.request)
    notes.push(
      "the request held grades of a scorer, which are left out: look whether it still says what to do",
    );
  const created = events.find((e) => e.type === "task.created");
  const told = created?.type === "task.created" ? created.payload : undefined;
  const criteria = (told?.criteria ?? []).map(({ id, text }) =>
    id === undefined ? `- ${text}` : `- \`${id}\` ${text}`,
  );
  const xofs: JsonObject = {
    checks: checks.map((check) => ({ ...check })),
    examFiles: `exams/${task.id}`,
    origin: {
      task: task.id,
      change: [`${named}@${commits.end}`],
      author: { ...authorOf(input, events) },
    },
  };
  if (others.length > 0) xofs["otherTests"] = others;
  const start = await fullId(checkout, commits.start);
  return {
    slug: task.id,
    data: {
      title: told?.name ?? (firstLine(request) || task.id),
      prompt:
        criteria.length === 0
          ? request
          : `${request.trimEnd()}\n\n## Acceptance criteria\n\n${criteria.join("\n")}\n`,
      successCriteria:
        criteria.length === 0
          ? "The change does what the request asks for."
          : `${criteria.join("\n")}\n`,
      startingRepoRefs: [`${named}@${start}`],
      "x-ofs": xofs,
    },
    checkout,
    commit: commits.end,
    exam,
    notes,
  };
}

async function fullId(checkout: string, commit: string): Promise<string> {
  const id = await refId(checkout, commit);
  if (id === undefined)
    throw new MeasureError(`commit ${commit} cannot be read`);
  return id;
}
