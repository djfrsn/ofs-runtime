/**
 * What the tests of older proposals share: a registered factory with a benchmark suite and three
 * tasks that each failed a check once, the scripted agent's work, and a proposal as a version
 * before the stage `propose` left one: a record, and a branch or a patch with the change.
 */
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { benchCommands } from "../../src/improve/bench-commands.js";
import { improveReport, proposalFolder } from "../../src/improve/read.js";
import { writeProposal } from "../../src/improve/record-write.js";
import type { ProposalRecord } from "../../src/improve/records.js";
import { readConfig } from "../../src/registry/config.js";
import { openReadHome } from "../../src/runtime/read.js";
import { copyTemplate, settleTemplate } from "../helpers/home-copy.js";
import { nodeCheck } from "../helpers/node-check.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  personEnv,
  present,
  taskIdFrom,
  writeFactory,
  type useTemp,
} from "../runtime/helpers.js";

/** The benchmark's check. It runs once a trial, so only Windows, which has no `test`, starts Node for it. */
const FILE_EXISTS =
  process.platform === "win32"
    ? nodeCheck("require('fs').existsSync('change.txt')")
    : "test -f change.txt";

export const NAME = "imp-factory";
const MARKER = "ZEBRA-MARKER-7f3k";

export function writeE2EFactory(
  dir: string,
  options: { suite?: boolean; suiteTasks?: number } = {},
): string {
  writeFactory(dir, {
    name: NAME,
    repositories: [],
    factoryExtra: `x-ofs:\n  improve:\n    minSignals: 3\n    minTasks: 2\n`,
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
    const names = Array.from({ length: options.suiteTasks ?? 1 }, (_, i) =>
      i === 0 ? "write-file" : `write-file-${i + 1}`,
    );
    write(
      "benchmarks/core/suite.yaml",
      `name: Core\nworker: implementer\ntasks: [${names.join(", ")}]\n`,
    );
    for (const name of names)
      write(
        `benchmarks/core/tasks/${name}.yaml`,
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

const GOOD_PROMPT =
  "---\ndescription: Implements changes.\n---\nYou implement changes. Before you finish, write change.txt and check that it exists.\n";

export interface Setup {
  home: string;
  repo?: string;
  factory: string;
  tasks: string[];
}

interface SetupOptions {
  git?: boolean;
  suite?: boolean;
  suiteTasks?: number;
}

/** A setup that is copied and not used itself. */
interface Template {
  dir: string;
  setup: Setup;
}
const templates = new Map<string, Promise<Template>>();

const FOLDER = "setup";

async function makeTemplate(
  dir: string,
  options: SetupOptions,
): Promise<Template> {
  const under = (name: string) => {
    const path = join(dir, FOLDER, name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  const setup = await makeSetup(under, options);
  settleTemplate(dir, FOLDER);
  return { dir, setup };
}

/**
 * A registered factory (in `repo/factory`, committed, or a plain folder) and three tasks with a
 * failed check each. The tasks are run once for each kind of factory; a test gets a copy.
 */
export async function setupIn(
  temp: ReturnType<typeof useTemp>,
  options: SetupOptions = {},
): Promise<Setup> {
  const dir = temp("improve");
  const key = JSON.stringify(options);
  // Beside the test's folder, with a name as long, and not removed with it.
  const made =
    templates.get(key) ?? makeTemplate(mkdtempSync(dir.slice(0, -6)), options);
  templates.set(key, made);
  const template = await made;
  copyTemplate(template.dir, dir, FOLDER);
  const { home, repo, factory, tasks } = template.setup;
  const moved = (path: string) =>
    path.replace(basename(template.dir), basename(dir));
  const setup: Setup = {
    home: moved(home),
    factory: moved(factory),
    tasks: [...tasks],
  };
  if (repo !== undefined) setup.repo = moved(repo);
  return setup;
}

async function makeSetup(
  temp: (name: string) => string,
  options: SetupOptions,
): Promise<Setup> {
  const home = temp("home");
  let repo: string | undefined;
  let factory: string;
  if (options.git !== false) {
    const scenario = `improve-propose/${options.suite !== false}/${options.suiteTasks ?? 1}`;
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

const WORKER = "workers/implementer/worker.md";

/** The change of the proposal, on a branch of its own or as a patch beside the record. */
function changeOf(
  s: Setup,
  folder: string,
  id: string,
): Pick<ProposalRecord, "mode" | "git" | "patch"> {
  if (s.repo === undefined) {
    const patch = {
      file: join(folder, "proposal.patch"),
      copy: join(folder, "factory"),
    };
    mkdirSync(folder, { recursive: true });
    cpSync(s.factory, patch.copy, { recursive: true });
    writeFileSync(join(patch.copy, WORKER), GOOD_PROMPT);
    writeFileSync(
      patch.file,
      `diff --git a/${WORKER} b/${WORKER}\n--- a/${WORKER}\n+++ b/${WORKER}\n@@ -4 +4 @@\n-You implement changes.\n+You implement changes. Before you finish, write change.txt and check that it exists.\n`,
    );
    return { mode: "patch", patch };
  }
  const branch = `ofs/improve-${id}`;
  const worktree = join(folder, "worktree");
  const base = gitIn(s.repo, "rev-parse", "HEAD");
  mkdirSync(folder, { recursive: true });
  gitIn(s.repo, "worktree", "add", "-q", "-b", branch, worktree, base);
  const proposedFactory = join(worktree, "factory");
  writeFileSync(join(proposedFactory, WORKER), GOOD_PROMPT);
  gitIn(worktree, "commit", "-q", "-am", `Improve proposal ${id}`);
  return {
    mode: "git",
    git: {
      repository: s.repo,
      factoryDir: "factory",
      branch,
      base,
      commit: gitIn(worktree, "rev-parse", "HEAD"),
      worktree,
      proposedFactory,
    },
  };
}

/** An open proposal of an earlier version on the failed checks of the three tasks. */
export async function writeOldProposal(s: Setup): Promise<ProposalRecord> {
  const env = personEnv({ OFS_HOME: s.home });
  const entry = present(readConfig(env).factories[0], "the factory");
  const home = openReadHome({ env });
  try {
    const report = await improveReport(home, entry, env);
    const p = present(
      report.patterns.find((one) => one.candidate),
      "a candidate",
    );
    const id = `${p.id}-1`;
    const folder = proposalFolder(entry, env, id);
    const record: ProposalRecord = {
      schemaVersion: 1,
      id,
      factory: { id: entry.id, name: entry.name },
      createdAt: "2026-03-05T10:00:00.000Z",
      by: "human",
      channel: "cli",
      interactive: true,
      state: "open",
      pattern: {
        id: p.id,
        key: p.key,
        label: p.label,
        count: p.count,
        taskIds: p.taskIds,
        eventIds: p.eventIds,
        why: "threshold",
        signals: p.signals,
      },
      session: {
        worker: "foreman",
        adapter: "claude-code",
        model: "test-model",
        maxTurns: 3,
      },
      turns: [{ turn: 1 }],
      cost: { reported: true, costUsd: 0.0125, text: "$0.0125" },
      ...changeOf(s, folder, id),
      files: [WORKER],
      summary: "Tell the implementer to write change.txt before finishing.",
      changes: [
        {
          file: WORKER,
          why: "the prompt asks for the file",
          prevents: "the change-file check failing on the first attempt",
        },
      ],
      bench: benchCommands(id, ["core"]),
    };
    writeProposal(dirname(dirname(folder)), record);
    return record;
  } finally {
    home.close();
  }
}
