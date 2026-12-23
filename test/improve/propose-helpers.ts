/**
 * What the evals of `ofs improve` share: a registered factory with a benchmark suite and three
 * tasks that each failed a check once, the scripted agent's work, and one `ofs improve` run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import type { FactoryImproveReport } from "../../src/improve/read.js";
import type { ProposalRecord } from "../../src/improve/records.js";
import { nodeCheck } from "../helpers/node-check.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  taskIdFrom,
  writeFactory,
  type useTemp,
} from "../runtime/helpers.js";

/** The benchmark's check, written for every machine's shell: `compare.test.ts` runs it everywhere. */
const FILE_EXISTS = nodeCheck("require('fs').existsSync('change.txt')");

export const NAME = "imp-factory";
export const MARKER = "ZEBRA-MARKER-7f3k";

export function writeE2EFactory(
  dir: string,
  options: { suite?: boolean; maxTurns?: number } = {},
): string {
  writeFactory(dir, {
    name: NAME,
    repositories: [],
    factoryExtra: `x-ofs:\n  improve:\n    minSignals: 3\n    minTasks: 2\n${options.maxTurns !== undefined ? `    maxTurns: ${options.maxTurns}\n` : ""}`,
  });
  const write = (rel: string, text: string) => {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write("checks/extra.sh", "test -f change.txt\n");
  write(
    "scorers/quality/scorer.md",
    "---\nname: Quality\nworkers: [implementer]\nlabels:\n  - {value: good, score: 1}\n  - {value: bad, score: 0}\npassingScore: 0.5\nx-improve: true\n---\nIs the change good?\n",
  );
  if (options.suite !== false) {
    write(
      "benchmarks/core/suite.yaml",
      "name: Core\nworker: implementer\ntasks: [write-file]\n",
    );
    write(
      "benchmarks/core/tasks/write-file.yaml",
      `title: Write the file\nprompt: Write change.txt.\nsuccessCriteria: change.txt exists.\nx-ofs:\n  checks:\n    - name: file\n      run: ${JSON.stringify(FILE_EXISTS)}\n`,
    );
  }
  return dir;
}

/** The work: `implement` fails its check on the first attempt (no change.txt), then passes. */
export const WORK: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    attempt: 1,
    reply: reply.done(
      { summary: "first try" },
      { text: `I worked on it. ${MARKER}` },
    ),
  },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "wrote change.txt" },
      { files: { "change.txt": "ready\n" } },
    ),
  },
  { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
  {
    kind: "stage",
    stage: "benchmark",
    reply: reply.done(
      { summary: "wrote it" },
      { files: { "change.txt": "ready\n" } },
    ),
  },
];

export const GOOD_PROMPT =
  "---\ndescription: Implements changes.\n---\nYou implement changes. Before you finish, write change.txt and check that it exists.\n";

export function proposalReply(
  extra: Omit<FakeReply, "result"> = {},
): FakeReply {
  return reply.done(
    {
      summary: "Tell the implementer to write change.txt before finishing.",
      changes: [
        {
          file: "workers/implementer/worker.md",
          why: "the prompt asks for the file",
          prevents: "the change-file check failing on the first attempt",
        },
      ],
    },
    extra,
  );
}

export const GOOD: FakeRule = {
  kind: "stage",
  stage: "improve",
  reply: proposalReply({
    files: { "workers/implementer/worker.md": GOOD_PROMPT },
    usage: { costUsd: 0.0125, inputTokens: 100, outputTokens: 20 },
  }),
};

export interface Setup {
  home: string;
  repo?: string;
  factory: string;
  tasks: string[];
}

/** A registered factory (in `repo/factory`, committed, or a plain folder) and three tasks with a failed check each. */
export async function setupIn(
  temp: ReturnType<typeof useTemp>,
  options: { git?: boolean; suite?: boolean; maxTurns?: number } = {},
): Promise<Setup> {
  const home = temp("home");
  let repo: string | undefined;
  let factory: string;
  if (options.git !== false) {
    const scenario = `improve-propose/${options.suite !== false}/${options.maxTurns ?? "default"}`;
    repo = copyGitFixture(temp("repo"), scenario, (seed) => {
      gitIn(seed, "init", "-q", "-b", "main");
      writeE2EFactory(join(seed, "factory"), options);
      mkdirSync(join(seed, "src"), { recursive: true });
      writeFileSync(join(seed, "src/app.txt"), "product code\n");
      gitIn(seed, "add", ".");
      gitIn(seed, "commit", "-q", "-m", "initial");
    });
    factory = join(repo, "factory");
  } else {
    factory = writeE2EFactory(temp("plain"), options);
  }
  expect((await cli(["register", factory], { home })).code).toBe(0);
  const tasks: string[] = [];
  for (const i of [1, 2, 3]) {
    const run = await cli(
      ["run", `request ${i} ${MARKER}`, "--factory", NAME],
      { home, driverFactory: fakeDrivers(WORK).factory },
    );
    expect(run.code, run.err).toBe(0);
    tasks.push(taskIdFrom(run.out));
  }
  const s: Setup = { home, factory, tasks };
  if (repo !== undefined) s.repo = repo;
  return s;
}

export async function report(
  s: Setup,
  extra: string[] = [],
): Promise<FactoryImproveReport> {
  const r = await cli(
    ["improve", "--report", "--json", "--factory", NAME, ...extra],
    { home: s.home },
  );
  expect(r.code, r.err).toBe(0);
  // SAFETY: `ofs improve --report --json` prints one report, and the command exited 0.
  return JSON.parse(r.out) as FactoryImproveReport;
}

/** One `ofs improve --json` run: its exit code, output, the session's turns and the record. */
export interface ImproveRun {
  code: number;
  record?: ProposalRecord;
  out: string;
  err: string;
  calls: TurnRequest[];
}

export async function improve(
  s: Setup,
  rules: FakeRule[],
  extra: string[] = [],
): Promise<ImproveRun> {
  const drivers = fakeDrivers([...rules, ...WORK]);
  const r = await cli(["improve", "--json", "--factory", NAME, ...extra], {
    home: s.home,
    driverFactory: drivers.factory,
  });
  // SAFETY: `ofs improve --json` prints `{ proposal }`, a record or null, and nothing else.
  const parsed =
    r.out.trim() !== ""
      ? (JSON.parse(r.out) as { proposal: ProposalRecord | null })
      : { proposal: null };
  const run: ImproveRun = {
    code: r.code,
    out: r.out,
    err: r.err,
    calls: drivers.calls().filter((c) => c.meta.stage === "improve"),
  };
  if (parsed.proposal) run.record = parsed.proposal;
  return run;
}
