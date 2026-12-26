// Reads from the forge what a week of checking changes took: the runs of the workflow `ci` with
// their jobs, how many changes landed, and how many files the repository held. It changes nothing
// there. `gh` is given: `gh(args)` answers with what the program printed.
import { REPOSITORY } from "../poll/main.mjs";

const RUNS = `repos/${REPOSITORY}/actions/workflows/ci.yml/runs`;
const DAY = 24 * 60 * 60 * 1000;
const PAGE = 100;
const SECOND = 1000;
/** The forge lists no more than this many runs for one question, and does not say so. */
const LISTED = 1000;
/** How many runs one question asks the jobs of. */
const BATCH = 50;

/**
 * The jobs of many runs at once. All attempts: a job that ran again cost its minutes twice. The
 * forge lists a job that did not run again in both attempts, with the same times.
 */
const JOBS =
  "query($ids: [ID!]!) { nodes(ids: $ids) { ... on CheckSuite { " +
  `checkRuns(first: ${PAGE}, filterBy: { checkType: ALL }) { ` +
  "nodes { name conclusion startedAt completedAt } } } } }";
const LANDED = "query($asked: String!) { search(type: ISSUE, query: $asked) { issueCount } }";

/** A time as the forge reads one. */
const at = (time) => `${new Date(time).toISOString().slice(0, 19)}Z`;
/** What a job is called that only runs of other repositories have. */
const FOREIGN = "other";
/** A job's name without its shard: `linux-tests (1)` is one of the runners of `linux-tests`. */
const jobName = (name) => name.replace(/ \(.*\)$/, "");
const lines = (text) =>
  text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));

function systemOf(label) {
  if (/windows/i.test(label)) return "Windows";
  return /macos/i.test(label) ? "macOS" : "Linux";
}

/** The jobs of a check suite that ran and ended, each once; undefined when the forge has none. */
function jobsOf(suite) {
  const nodes = suite?.checkRuns?.nodes ?? [];
  if (nodes.length === 0) return undefined;
  const ran = nodes.filter(
    ({ conclusion, startedAt, completedAt }) =>
      conclusion && conclusion !== "SKIPPED" && startedAt && completedAt,
  );
  const once = new Map(ran.map((job) => [`${job.name}\n${job.startedAt}\n${job.completedAt}`, job]));
  return [...once.values()].map(({ name, startedAt, completedAt }) => ({
    name: jobName(name),
    ended: Date.parse(completedAt),
    // One that was cancelled before a runner took it can end before it starts.
    minutes: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)) / 60_000,
  }));
}

export function forge(gh) {
  /** The runs created in a span that have ended. One with more than the forge lists is halved. */
  async function runsIn(from, to) {
    const found = [];
    for (let page = 1; ; page += 1) {
      const path = `${RUNS}?per_page=${PAGE}&page=${page}&created=${at(from)}..${at(to)}`;
      const fields = "{id, status, conclusion, attempt: .run_attempt, created_at, " +
        "suite: .check_suite_node_id, from: .head_repository.full_name}";
      const listed = lines(await gh(["api", path, "--jq", `.workflow_runs[] | ${fields}`]));
      found.push(...listed);
      if (found.length >= LISTED) {
        const middle = from + Math.floor((to - from) / 2 / SECOND) * SECOND;
        if (middle === from)
          throw new Error(`${LISTED} runs or more from ${at(from)} to ${at(to)}: the forge lists no more`);
        return [...(await runsIn(from, middle)), ...(await runsIn(middle, to))];
      }
      if (listed.length < PAGE) return found.filter(({ status }) => status === "completed");
    }
  }

  async function runsOf(from, to) {
    const days = [];
    for (let start = from; start < to; start += DAY)
      days.push(runsIn(start, Math.min(start + DAY, to)));
    // Two spans share the second between them.
    const runs = new Map((await Promise.all(days)).flat().map((run) => [run.id, run]));
    return [...runs.values()];
  }

  /** The system of each job, by the names of the jobs of a run: the same names, the same workflow. */
  const systems = new Map();
  function systemsOf(id, jobs) {
    const names = [...new Set(jobs.map(({ name }) => name))].toSorted().join("\n");
    if (!systems.has(names)) {
      const path = `repos/${REPOSITORY}/actions/runs/${id}/jobs?per_page=${PAGE}`;
      const asked = gh(["api", path, "--jq", '.jobs[] | [.name, .labels[0] // ""]']);
      systems.set(
        names,
        asked.then(
          (text) => new Map(lines(text).map(([name, label]) => [jobName(name), systemOf(label)])),
        ),
      );
    }
    return systems.get(names);
  }

  /**
   * The runs with their jobs, as `weekOf` takes them. The names go into a task's request, and
   * whoever opens a pull request from a fork names the jobs of its run: a name that no run of this
   * repository's own branches has is `other`.
   */
  async function withJobs(runs) {
    const batches = [];
    for (let start = 0; start < runs.length; start += BATCH) batches.push(runs.slice(start, start + BATCH));
    const read = await Promise.all(
      batches.map(async (batch) => {
        const ids = batch.flatMap(({ suite }) => ["-f", `ids[]=${suite}`]);
        const answer = await gh(["api", "graphql", "-f", `query=${JOBS}`, ...ids, "--jq", ".data.nodes"]);
        return JSON.parse(answer).map(jobsOf);
      }),
    );
    const jobs = read.flat();
    const own = runs.flatMap((run, index) => (run.from === REPOSITORY ? (jobs[index] ?? []) : []));
    const names = new Set(own.map(({ name }) => name));
    return Promise.all(
      runs.map(async ({ id, conclusion, attempt, created_at }, index) => {
        const run = { conclusion, attempt, created: Date.parse(created_at) };
        const ran = jobs[index];
        if (ran === undefined) return run;
        const known = ran.length === 0 ? new Map() : await systemsOf(id, ran);
        return {
          ...run,
          jobs: ran.map((job) => ({
            ...job,
            name: names.has(job.name) ? job.name : FOREIGN,
            system: known.get(job.name) ?? "unknown",
          })),
        };
      }),
    );
  }

  /** How many pull requests were merged into main. */
  async function landedIn(from, to) {
    const asked = `repo:${REPOSITORY} is:pr is:merged base:main merged:${at(from)}..${at(to)}`;
    const answer = await gh([
      ...["api", "graphql", "-f", `query=${LANDED}`, "-f", `asked=${asked}`],
      ...["--jq", ".data.search.issueCount"],
    ]);
    return JSON.parse(answer);
  }

  /** How many source and test files main held at a time. */
  async function filesAt(time) {
    const newest = `repos/${REPOSITORY}/commits?sha=main&until=${at(time)}&per_page=1`;
    const commit = (await gh(["api", newest, "--jq", ".[0].sha"])).trim();
    const tree = `repos/${REPOSITORY}/git/trees/${commit}?recursive=1`;
    const paths = lines(await gh(["api", tree, "--jq", '.tree[] | select(.type == "blob") | .path | @json']));
    const code = paths.filter((path) => /\.(?:[cm]?[jt]s|tsx)$/.test(path));
    return {
      sourceFiles: code.filter((path) => /^(?:app\/)?src\//.test(path) && !/\.test\./.test(path)).length,
      testFiles: code.filter((path) => /\.test\.tsx?$/.test(path)).length,
    };
  }

  return {
    /** What `weekOf` measures, for the runs created from one time to another. */
    async read(from, to) {
      const [runs, landed, files] = await Promise.all([
        runsOf(from, to).then(withJobs),
        landedIn(from, to),
        filesAt(to),
      ]);
      return { from, to, runs, landed, ...files };
    },
    /**
     * When a commit was made, which is minutes before it is on main; undefined for one the forge
     * does not have, such as one a task was resolved with and nobody pushed.
     */
    async madeAt(commit) {
      const path = `repos/${REPOSITORY}/commits/${commit}`;
      try {
        return Date.parse((await gh(["api", path, "--jq", ".commit.committer.date"])).trim());
      } catch (error) {
        if (/No commit found for SHA/.test(error.stderr)) return undefined;
        throw error;
      }
    },
  };
}
