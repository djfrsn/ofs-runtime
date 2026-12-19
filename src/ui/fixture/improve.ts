/** The improve loop of the fixture: signals that repeat, and three proposal records. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NewEvent } from "../../exec/events.js";
import { factoryPaths } from "../../exec/home.js";
import { rootRunId } from "../../exec/ids.js";
import { Store } from "../../exec/store.js";
import type { Pattern } from "../../improve/patterns.js";
import { benchCommands, commitMessage } from "../../improve/propose.js";
import { writeProposal } from "../../improve/record-write.js";
import { improveReport } from "../../improve/read.js";
import { proposalDir, type ProposalRecord } from "../../improve/records.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { openReadHome } from "../../runtime/read.js";
import { git } from "./files.js";
import { MARKUP_SCRIPT, type FixtureImprove } from "./manifest.js";
import type { Clock } from "./script.js";

/**
 * The edge answers the runtime refused, the visit limits it reached and the errors it recorded in
 * docs-site: the fake agent never does any of these, so they are appended to the log the way the
 * unknown-type events above are. Together they make one candidate, one roll-up, one pattern under
 * the thresholds, and one pattern whose signals a dismissed proposal used up.
 */
const IMPROVE_SIGNALS = {
  /** Three tasks, one reason: a candidate (3 signals from 3 tasks). */
  noOption:
    "the edge answer names no option of this stage: there is no stage rewrite",
  /** Two tasks, another reason at the same stage: under the thresholds, and the roll-up's second member. */
  empty: "the edge answer is empty: the worker replied with no choice at all",
} as const;

/** The agent's own words in the open proposal: they quote the log, markup and all, and are shown as text. */
const IMPROVE_SUMMARY = [
  `The review stage sends the work back to implement whenever it has anything to say, so a task goes round until it runs out of visits (one reply ended in ${MARKUP_SCRIPT}).`,
  "The review prompt now says to ask for changes once and to list everything it wants in that one answer.",
].join(" ");

export interface ImproveInput {
  env: NodeJS.ProcessEnv;
  clock: Clock;
  entry: RegisteredFactory;
  /** The tasks the signals are recorded on. */
  tasks: {
    candidate: string[];
    underThreshold: string[];
    visitLimit: string[];
    dismissed: string[];
  };
}

/** `p-<pattern>-<n>` record of a proposal, with everything the runtime puts in one. */
function improveRecord(input: {
  id: string;
  entry: RegisteredFactory;
  pattern: Pattern;
  createdAt: string;
  state: ProposalRecord["state"];
  mode: ProposalRecord["mode"];
  git?: ProposalRecord["git"];
  patch?: ProposalRecord["patch"];
  turns: ProposalRecord["turns"];
  cost: ProposalRecord["cost"];
  files: string[];
  summary: string;
  changes: ProposalRecord["changes"];
  bench: ProposalRecord["bench"];
  dismissed?: ProposalRecord["dismissed"];
}): ProposalRecord {
  const p = input.pattern;
  // Optional parts, each in the place the runtime writes it.
  const rollup: Pick<ProposalRecord["pattern"], "rollup"> = {};
  if (p.rollup) rollup.rollup = p.rollup;
  const where: Pick<ProposalRecord, "git" | "patch"> = {};
  if (input.git) where.git = input.git;
  if (input.patch) where.patch = input.patch;
  const record: ProposalRecord = {
    schemaVersion: 1,
    id: input.id,
    factory: { id: input.entry.id, name: input.entry.name },
    createdAt: input.createdAt,
    by: "human",
    channel: "cli",
    interactive: false,
    state: input.state,
    pattern: {
      id: p.id,
      key: p.key,
      label: p.label,
      count: p.count,
      taskIds: p.taskIds,
      eventIds: p.eventIds,
      why: p.why ?? "threshold",
      ...rollup,
      signals: p.signals,
    },
    session: {
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
      maxTurns: 3,
    },
    turns: input.turns,
    cost: input.cost,
    mode: input.mode,
    ...where,
    files: input.files,
    summary: input.summary,
    changes: input.changes,
    bench: input.bench,
  };
  if (input.dismissed) record.dismissed = input.dismissed;
  return record;
}

/** The signals of docs-site appended to its log, by group: the ids of the events of each. */
function recordSignals(input: ImproveInput) {
  const { env, clock, entry } = input;
  const ids: Record<string, string[]> = {};
  const store = Store.open(
    { name: entry.name, root: entry.path },
    { env, now: clock.now },
  );
  try {
    const add = (
      group: string,
      taskId: string,
      event: NewEvent,
      context: { stage: string; worker: string },
    ) => {
      const [written] = store.append(taskId, [event], {
        runId: rootRunId(taskId),
        ...context,
      });
      if (written) (ids[group] ??= []).push(written.id);
    };
    const reviewOptions = [
      { to: "implement", when: "The review requested changes." },
      { to: "end", when: "The review approved the change." },
    ];
    const edgeRejected = (reason: string) => ({
      type: "edge.rejected" as const,
      payload: {
        scope: "root",
        from: "review",
        attempt: 1,
        reason,
        options: reviewOptions,
      },
    });
    clock.at(-2, 7);
    for (const taskId of input.tasks.candidate)
      add("candidate", taskId, edgeRejected(IMPROVE_SIGNALS.noOption), {
        stage: "review",
        worker: "foreman",
      });
    for (const taskId of input.tasks.underThreshold)
      add("underThreshold", taskId, edgeRejected(IMPROVE_SIGNALS.empty), {
        stage: "review",
        worker: "foreman",
      });
    clock.at(-2, 8);
    for (const taskId of input.tasks.visitLimit) {
      add(
        "visitLimit",
        taskId,
        { type: "visit.limit", payload: { visit: 6, maxVisits: 5 } },
        { stage: "implement", worker: "implementer" },
      );
    }
    clock.at(-2, 9);
    for (const taskId of input.tasks.dismissed) {
      add(
        "dismissed",
        taskId,
        {
          type: "error",
          payload: {
            during: "agent-turn",
            message: `the adapter closed the session before the turn finished; its reply ended in ${MARKUP_SCRIPT}`,
          },
        },
        { stage: "plan", worker: "planner" },
      );
    }
  } finally {
    store.close();
  }
  return ids;
}

/** The patterns the runtime's own report finds in the signals: the one each group makes, and the roll-up. */
interface ImprovePatterns {
  candidate: Pattern;
  underThreshold: Pattern;
  visitLimit: Pattern;
  dismissedPattern: Pattern;
  rollup: Pattern;
}

async function reportPatterns(
  input: ImproveInput,
  ids: Record<string, string[]>,
): Promise<ImprovePatterns> {
  const { env, clock, entry } = input;
  // The report the runtime itself would build, so every pattern id and key is the real one.
  const home = openReadHome({ env, now: clock.now });
  let patterns: Pattern[];
  try {
    patterns = (await improveReport(home, entry, env)).patterns;
  } finally {
    home.close();
  }
  const holds = (group: string) => (p: Pattern) =>
    !p.rollup && (ids[group] ?? []).every((id) => p.eventIds.includes(id));
  const find = (group: string): Pattern => {
    const found = patterns.find(holds(group));
    if (!found)
      throw new Error(`the improve fixture made no pattern for ${group}`);
    return found;
  };
  const candidate = find("candidate");
  const underThreshold = find("underThreshold");
  const visitLimit = find("visitLimit");
  const dismissedPattern = find("dismissed");
  const rollup = patterns.find((p) => p.rollup?.members.includes(candidate.id));
  if (!rollup) throw new Error("the improve fixture made no roll-up");
  return { candidate, underThreshold, visitLimit, dismissedPattern, rollup };
}

/** The factory folder made a git repository, as a person's checkout of it would be; its HEAD. */
function factoryInGit(entry: RegisteredFactory): string {
  git(entry.path, "init", "-q", "-b", "main");
  git(entry.path, "add", ".");
  git(entry.path, "commit", "-q", "-m", "the docs-site factory");
  return git(entry.path, "rev-parse", "HEAD");
}

/**
 * The refused proposal: every turn was refused, so the branch and the worktree are gone and the
 * record keeps no commit.
 */
function refusedProposal(
  entry: RegisteredFactory,
  stateDir: string,
  visitLimit: Pattern,
  base: string,
): string {
  const refusedId = `${visitLimit.id}-1`;
  const refusedDir = proposalDir(stateDir, refusedId);
  writeProposal(
    stateDir,
    improveRecord({
      id: refusedId,
      entry,
      pattern: visitLimit,
      createdAt: "2026-03-07T10:15:00.000Z",
      state: "refused",
      mode: "git",
      git: {
        repository: entry.path,
        factoryDir: "",
        branch: `ofs/improve-${refusedId}`,
        base,
        worktree: join(refusedDir, "worktree"),
        proposedFactory: join(refusedDir, "worktree"),
      },
      turns: [
        {
          turn: 1,
          refused: [
            {
              rule: "limit",
              message:
                "stage implement: the effective maxVisits goes from 5 to 8, which raises the limit; a proposal may only lower it",
            },
          ],
        },
        {
          turn: 2,
          refused: [
            {
              rule: "path",
              message:
                "scorers/docs-quality/scorer.md: a proposal may not change a scorer (it is the test of its own work)",
            },
          ],
        },
        {
          turn: 3,
          refused: [
            {
              rule: "check",
              message:
                "stage implement, check page: a proposal may not change a check’s command",
            },
          ],
        },
      ],
      cost: {
        reported: true,
        costUsd: 0.0214,
        inputTokens: 11_800,
        outputTokens: 1340,
        text: "$0.0214",
      },
      files: [],
      summary: "",
      changes: [],
      bench: {
        suites: ["smoke"],
        commands: [],
        note: "refused: no proposal to compare",
      },
    }),
  );
  return refusedId;
}

/** The open proposal: a branch with one commit on the base, and its worktree under $OFS_HOME. */
function openProposal(
  entry: RegisteredFactory,
  stateDir: string,
  visitLimit: Pattern,
  base: string,
): string {
  const openId = `${visitLimit.id}-2`;
  const openDir = proposalDir(stateDir, openId);
  const branch = `ofs/improve-${openId}`;
  const worktree = join(openDir, "worktree");
  mkdirSync(openDir, { recursive: true });
  git(entry.path, "worktree", "add", "-q", "-b", branch, worktree, base);
  const yaml = join(worktree, "factory.yaml");
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8").replace(
      "Check that the page reads well.",
      "Check that the page reads well. Ask for changes once, and list everything you want in that one answer.",
    ),
  );
  const reviewer = join(worktree, "workers", "reviewer", "worker.md");
  writeFileSync(
    reviewer,
    `${readFileSync(reviewer, "utf8")}\nWrite what you want changed as one list, not one finding per round.\n`,
  );
  git(worktree, "add", "-A");
  git(worktree, "commit", "-q", "-m", commitMessage(openId, visitLimit));
  const commit = git(worktree, "rev-parse", "HEAD");
  writeProposal(
    stateDir,
    improveRecord({
      id: openId,
      entry,
      pattern: visitLimit,
      createdAt: "2026-03-07T16:40:00.000Z",
      state: "open",
      mode: "git",
      git: {
        repository: entry.path,
        factoryDir: "",
        branch,
        base,
        commit,
        worktree,
        proposedFactory: worktree,
      },
      turns: [{ turn: 1 }],
      cost: {
        reported: true,
        costUsd: 0.0463,
        inputTokens: 21_400,
        outputTokens: 2180,
        text: "$0.0463",
      },
      files: ["factory.yaml", "workers/reviewer/worker.md"],
      summary: IMPROVE_SUMMARY,
      changes: [
        {
          file: "factory.yaml",
          why: "The review stage keeps both its transitions; its prompt now says to ask for changes once and to list everything it wants in that answer.",
          prevents:
            "A task going round between implement and review until it reaches the visit limit.",
        },
        {
          file: "workers/reviewer/worker.md",
          why: "The reviewer writes what it wants changed as one list, instead of one finding per round.",
          prevents:
            "A second and a third round that each add one more finding.",
        },
      ],
      bench: benchCommands(entry.path, worktree, ["smoke"], openDir),
    }),
  );
  return openId;
}

/**
 * The dismissed proposal: the factory was not in git when it was made, so it is a patch file;
 * its signals are not counted again.
 */
function dismissedProposal(
  entry: RegisteredFactory,
  stateDir: string,
  dismissedPattern: Pattern,
): string {
  const dismissedId = `${dismissedPattern.id}-1`;
  const dismissedDir = proposalDir(stateDir, dismissedId);
  mkdirSync(dismissedDir, { recursive: true });
  const patchFile = join(dismissedDir, "proposal.patch");
  writeFileSync(
    patchFile,
    [
      "diff --git a/workers/planner/worker.md b/workers/planner/worker.md",
      "--- a/workers/planner/worker.md",
      "+++ b/workers/planner/worker.md",
      "@@ -1,4 +1,5 @@",
      " ---",
      " description: Plans changes.",
      " ---",
      " You plan changes.",
      "+Keep the plan to one message, so a dropped session costs one turn and not the whole plan.",
      "",
    ].join("\n"),
  );
  writeProposal(
    stateDir,
    improveRecord({
      id: dismissedId,
      entry,
      pattern: dismissedPattern,
      createdAt: "2026-03-06T09:20:00.000Z",
      state: "dismissed",
      mode: "patch",
      patch: { file: patchFile, copy: join(dismissedDir, "factory") },
      turns: [{ turn: 1 }],
      cost: { reported: false, text: "not reported" },
      files: ["workers/planner/worker.md"],
      summary:
        "The plan stage loses a whole turn when the adapter drops the session. The planner now writes the plan in one message.",
      changes: [
        {
          file: "workers/planner/worker.md",
          why: "The planner writes the plan in one message.",
          prevents: "A dropped session losing the work of several turns.",
        },
      ],
      bench: benchCommands(
        entry.path,
        join(dismissedDir, "factory"),
        ["smoke"],
        dismissedDir,
      ),
      dismissed: {
        at: "2026-03-06T18:05:00.000Z",
        by: "human",
        reason: "applied by hand",
      },
    }),
  );
  return dismissedId;
}

/**
 * The signals and the three proposals of docs-site. The factory folder is made a git repository
 * first, so the open proposal is what `ofs improve` leaves behind in git: a branch with one commit
 * on the repository's HEAD, and a worktree of it under `$OFS_HOME`. No model is asked anything;
 * the agent's summary and changes are written here.
 */
export async function makeImprove(
  input: ImproveInput,
): Promise<FixtureImprove> {
  const { env, entry } = input;
  const ids = recordSignals(input);
  const { candidate, underThreshold, visitLimit, dismissedPattern, rollup } =
    await reportPatterns(input, ids);
  const stateDir = factoryPaths(
    { name: entry.name, root: entry.path },
    env,
  ).dir;
  const base = factoryInGit(entry);
  const refusedId = refusedProposal(entry, stateDir, visitLimit, base);
  const openId = openProposal(entry, stateDir, visitLimit, base);
  const dismissedId = dismissedProposal(entry, stateDir, dismissedPattern);

  return {
    factory: entry.id,
    patterns: {
      candidate: candidate.id,
      rollup: rollup.id,
      underThreshold: underThreshold.id,
      proposed: visitLimit.id,
    },
    proposals: { open: openId, dismissed: dismissedId, refused: refusedId },
  };
}
