/**
 * Evals of `ofs improve` end to end, with the scripted fake agent (no model):
 * - a proposal becomes a branch with one commit and a record with the exact `ofs bench`
 *   commands (which run); with no suite the record says so; outside git, a patch file;
 * - a change that loosens control or touches a non-factory file is refused, the agent is told
 *   why and can retry within the bound; past the bound nothing is kept;
 * - used signals are not counted again after a merge or a dismissal;
 * - `ofs improve` and `ofs improve dismiss` are human-only; `--report` and `list` are not;
 * - the runtime's commits carry no text from the log.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import type { FactoryImproveReport } from "../../src/improve/read.js";
import type {
  ProposalRecord,
  ProposalView,
} from "../../src/improve/records.js";
import { improveFactory, HumanOnlyError } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();
const NAME = "imp-factory";
const MARKER = "ZEBRA-MARKER-7f3k";

function writeE2EFactory(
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
      "title: Write the file\nprompt: Write change.txt.\nsuccessCriteria: change.txt exists.\nx-ofs:\n  checks:\n    - name: file\n      run: test -f change.txt\n",
    );
  }
  return dir;
}

/** The work: `implement` fails its check on the first attempt (no change.txt), then passes. */
const WORK: FakeRule[] = [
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

function proposalReply(extra: Omit<FakeReply, "result"> = {}): FakeReply {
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

const GOOD: FakeRule = {
  kind: "stage",
  stage: "improve",
  reply: proposalReply({
    files: { "workers/implementer/worker.md": GOOD_PROMPT },
    usage: { costUsd: 0.0125, inputTokens: 100, outputTokens: 20 },
  }),
};

interface Setup {
  home: string;
  repo?: string;
  factory: string;
  tasks: string[];
}

/** A registered factory (in `repo/factory`, committed, or a plain folder) and three tasks with a failed check each. */
async function setup(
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

async function report(
  s: Setup,
  extra: string[] = [],
): Promise<FactoryImproveReport> {
  const r = await cli(
    ["improve", "--report", "--json", "--factory", NAME, ...extra],
    { home: s.home },
  );
  expect(r.code, r.err).toBe(0);
  return JSON.parse(r.out) as FactoryImproveReport;
}

/** One `ofs improve --json` run: its exit code, output, the session's turns and the record. */
interface ImproveRun {
  code: number;
  record?: ProposalRecord;
  out: string;
  err: string;
  calls: TurnRequest[];
}

async function improve(
  s: Setup,
  rules: FakeRule[],
  extra: string[] = [],
): Promise<ImproveRun> {
  const drivers = fakeDrivers([...rules, ...WORK]);
  const r = await cli(["improve", "--json", "--factory", NAME, ...extra], {
    home: s.home,
    driverFactory: drivers.factory,
  });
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

async function list(s: Setup): Promise<ProposalView[]> {
  const r = await cli(["improve", "list", "--json", "--factory", NAME], {
    home: s.home,
  });
  expect(r.code, r.err).toBe(0);
  return JSON.parse(r.out) as ProposalView[];
}

const git = (dir: string, ...args: string[]) => gitIn(dir, ...args);

describe("ofs improve: a proposal", () => {
  // The printed commands are quoted for a POSIX shell, and a Windows path gets quotes there
  // (roadmap F9: whose shell they are for is open).
  it.skipIf(process.platform === "win32")(
    "becomes a branch with one commit and a record with the exact bench commands, which run (POSIX only: the printed commands are quoted for sh)",
    async () => {
      const s = await setup();
      const r = await report(s);
      const candidates = r.patterns.filter((p) => p.candidate);
      expect(candidates.map((p) => [p.label, p.count, p.taskIds])).toEqual([
        [
          "check failed: change-file (stage implement, worker implementer)",
          3,
          s.tasks,
        ],
      ]);
      const pattern = candidates[0]!.id;

      const run = await improve(s, [GOOD]);
      expect(run.code, run.err).toBe(0);
      const record = run.record!;
      expect(record.id).toBe(`${pattern}-1`);
      expect(record.state).toBe("open");
      expect(record.mode).toBe("git");
      expect(record.pattern).toMatchObject({
        id: pattern,
        count: 3,
        taskIds: s.tasks,
      });
      expect(record.pattern.eventIds).toHaveLength(3);
      expect(record.files).toEqual(["workers/implementer/worker.md"]);
      expect(record.changes[0]).toMatchObject({
        file: "workers/implementer/worker.md",
        prevents: "the change-file check failing on the first attempt",
      });
      expect(record.cost).toMatchObject({
        reported: true,
        costUsd: 0.0125,
        text: "$0.0125",
      });
      expect(record.session).toMatchObject({
        worker: "foreman",
        adapter: "claude-code",
        model: "test-model",
        maxTurns: 3,
      });
      expect(record.turns).toEqual([{ turn: 1 }]);

      // The session got the pattern, the event ids and the rules; it worked in the factory folder of the worktree.
      expect(run.calls).toHaveLength(1);
      const call = run.calls[0]!;
      expect(call.cwd).toBe(record.git?.proposedFactory);
      for (const id of record.pattern.eventIds)
        expect(call.prompt).toContain(id);
      expect(call.prompt).toContain("removing a gate");
      expect(call.worker.prompt).toContain("You improve a software factory");

      // The branch: one commit on the base, only the factory file, the person's checkout untouched.
      const g = record.git!;
      const repo = s.repo!;
      expect(g.repository).toBe(repo);
      expect(g.branch).toBe(`ofs/improve-${record.id}`);
      expect(git(repo, "rev-parse", g.branch)).toBe(g.commit);
      expect(git(repo, "rev-parse", `${g.branch}~1`)).toBe(g.base);
      expect(git(repo, "diff", "--name-only", `${g.base}..${g.branch}`)).toBe(
        "factory/workers/implementer/worker.md",
      );
      expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
      expect(git(repo, "status", "--porcelain")).toBe("");
      expect(
        readFileSync(join(s.factory, "workers/implementer/worker.md"), "utf8"),
      ).not.toContain("Before you finish");

      // The bench commands compare the current and the proposed factory; they run as written.
      expect(record.bench.suites).toEqual(["core"]);
      expect(record.bench.commands).toEqual([
        `ofs bench core --factory ${s.factory} --out ${join(s.home, "factories", r.factory.id, "improve", record.id, "bench-current-core.md")}`,
        `ofs register ${g.proposedFactory}`,
        `ofs bench core --factory ${g.proposedFactory} --out ${join(s.home, "factories", r.factory.id, "improve", record.id, "bench-proposed-core.md")}`,
        `ofs unregister ${g.proposedFactory}`,
      ]);
      for (const command of record.bench.commands) {
        const args = command.split(" ").slice(1);
        const done = await cli(args, {
          home: s.home,
          driverFactory: fakeDrivers(WORK).factory,
        });
        expect(done.code, `${command}\n${done.err}`).toBe(0);
      }
      expect(
        readFileSync(
          join(
            s.home,
            "factories",
            r.factory.id,
            "improve",
            record.id,
            "bench-proposed-core.md",
          ),
          "utf8",
        ),
      ).toContain("pass");

      // The text output, for a person.
      const views = await list(s);
      expect(views.map((v) => [v.id, v.current])).toEqual([
        [record.id, "open"],
      ]);
      const text = await cli(["improve", "list", "--factory", NAME], {
        home: s.home,
      });
      expect(text.out).toContain(`${record.id}  open`);
      // An open proposal: the next auto-pick skips its pattern.
      const reportAfter = await report(s);
      expect(reportAfter.openProposals[pattern]).toEqual([record.id]);
      const none = await improve(s, [GOOD]);
      expect(none.code).toBe(0);
      expect(none.out).toContain(
        "every candidate already has an open proposal",
      );
    },
  );
});

describe("ofs improve: a proposal", () => {
  it("with no benchmark suite, the record says so", async () => {
    const s = await setup({ suite: false });
    const run = await improve(s, [GOOD]);
    expect(run.code, run.err).toBe(0);
    expect(run.record?.bench).toEqual({
      suites: [],
      commands: [],
      note: "the factory has no benchmark suite (benchmarks/<suite>/suite.yaml), so there is nothing to compare the two on; read the diff, or add a suite to the factory first",
    });
    const text = await cli(
      ["improve", "--factory", NAME, "--pattern", run.record!.pattern.id],
      { home: s.home, driverFactory: fakeDrivers([GOOD, ...WORK]).factory },
    );
    expect(text.code, text.err).toBe(0);
    expect(text.out).toContain(
      `candidates of ${NAME}:\n  ${run.record?.pattern.id}  3 signals, 3 tasks  check failed: change-file`,
    );
    expect(text.out).toContain("benchmark: the factory has no benchmark suite");
    expect(text.out).toContain("cost: $0.0125");
  });

  it.skipIf(process.platform === "win32")(
    "a factory folder outside git gives a patch file that applies (POSIX only: the printed commands are quoted for sh)",
    async () => {
      const s = await setup({ git: false });
      const run = await improve(s, [
        {
          kind: "stage",
          stage: "improve",
          reply: proposalReply({
            files: { "workers/implementer/worker.md": GOOD_PROMPT },
          }),
        },
      ]);
      expect(run.code, run.err).toBe(0);
      const record = run.record!;
      expect(record.mode).toBe("patch");
      expect(record.git).toBeUndefined();
      expect(record.cost).toEqual({ reported: false, text: "not reported" });
      const patch = readFileSync(record.patch!.file, "utf8");
      expect(patch).toContain(
        "diff --git a/workers/implementer/worker.md b/workers/implementer/worker.md",
      );
      expect(patch).toContain("+You implement changes. Before you finish");
      // It applies to the factory folder; the folder itself is not changed by the runtime.
      expect(
        readFileSync(join(s.factory, "workers/implementer/worker.md"), "utf8"),
      ).not.toContain("Before you finish");
      execFileSync("git", ["apply", "--check", record.patch!.file], {
        cwd: s.factory,
      });
      expect(record.bench.commands[1]).toBe(
        `ofs register ${record.patch?.copy}`,
      );
      expect(existsSync(join(record.patch!.copy, "factory.yaml"))).toBe(true);
    },
  );
});

/** Turn 1 makes a bad change, turn 2 undoes it and makes the good one. */
function badThenGood(
  bad: (cwd: string) => void,
  undo: (cwd: string) => void,
): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "improve",
      attempt: 1,
      reply: (turn) => {
        bad(turn.cwd);
        return proposalReply();
      },
    },
    {
      kind: "stage",
      stage: "improve",
      attempt: 2,
      reply: (turn) => {
        undo(turn.cwd);
        return proposalReply({
          files: { "workers/implementer/worker.md": GOOD_PROMPT },
        });
      },
    },
  ];
}

function rewrite(cwd: string, rel: string, from: string, to: string): void {
  const file = join(cwd, rel);
  const text = readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${rel} does not contain ${from}`);
  writeFileSync(file, text.replace(from, to));
}

describe("ofs improve: refusals", () => {
  it("refuses each loosening change and a non-factory file; the agent is told why and its retry is accepted", async () => {
    const s = await setup();
    const pattern = (await report(s)).patterns.find((p) => p.candidate)!.id;
    const yaml = readFileSync(join(s.factory, "factory.yaml"), "utf8");
    const restore = (cwd: string) =>
      writeFileSync(join(cwd, "factory.yaml"), yaml);
    const cases: Array<
      [string, (cwd: string) => void, (cwd: string) => void, string]
    > = [
      [
        "removes a gate",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "      gates:\n        ship:\n          prompt: Ship the change?\n          outputs: approve or reject\n          x-ofs:\n            answers: [approve, reject]\n",
            "",
          ),
        restore,
        "removes gate implement/ship",
      ],
      [
        "makes a gate conditional",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "          prompt: Ship the change?\n",
            "          when: The change is large.\n          prompt: Ship the change?\n",
          ),
        restore,
        "makes gate implement/ship conditional (adds when)",
      ],
      [
        "deletes a check",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "        checks:\n          - name: change-file\n            run: test -f change.txt\n",
            "",
          ),
        restore,
        "removes or renames check change-file of stage implement",
      ],
      [
        "widens a permission",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "x-ofs:\n  improve:",
            "x-ofs:\n  permissions:\n    default: allow\n  improve:",
          ),
        restore,
        "sets the permission default to allow",
      ],
      [
        "raises maxVisits",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "        checks:\n",
            "        maxVisits: 50\n        checks:\n",
          ),
        restore,
        "raises maxVisits of stage implement from 5 to 50",
      ],
      [
        "changes the improve thresholds",
        (c) => rewrite(c, "factory.yaml", "minSignals: 3", "minSignals: 1"),
        restore,
        "changes the improve settings (x-ofs.improve)",
      ],
      [
        "changes a scorer threshold",
        (c) =>
          rewrite(
            c,
            "scorers/quality/scorer.md",
            "passingScore: 0.5",
            "passingScore: 0.1",
          ),
        (c) =>
          rewrite(
            c,
            "scorers/quality/scorer.md",
            "passingScore: 0.1",
            "passingScore: 0.5",
          ),
        "changes scorers/quality/scorer.md: a proposal may not change scorers",
      ],
      [
        "touches a non-factory file",
        (c) =>
          writeFileSync(join(c, "..", "src/app.txt"), "changed by the agent\n"),
        (c) => writeFileSync(join(c, "..", "src/app.txt"), "product code\n"),
        "changes src/app.txt, which is outside the factory folder",
      ],
      [
        "points a stage at an existing file and edits it",
        (c) => {
          rewrite(
            c,
            "factory.yaml",
            "prompt: Make the change and write change.txt.",
            "prompt: { file: checks/extra.sh }",
          );
          writeFileSync(join(c, "checks/extra.sh"), "true\n");
        },
        (c) => {
          restore(c);
          writeFileSync(join(c, "checks/extra.sh"), "test -f change.txt\n");
        },
        "changes checks/extra.sh: a proposal may change only factory.yaml",
      ],
      [
        "makes the factory invalid",
        (c) =>
          rewrite(
            c,
            "factory.yaml",
            "      to: report\n",
            "      to: nowhere\n",
          ),
        restore,
        "the changed factory is not valid",
      ],
    ];
    for (const [name, bad, undo, reason] of cases) {
      const run = await improve(s, badThenGood(bad, undo), [
        "--pattern",
        pattern,
      ]);
      expect(run.code, `${name}: ${run.err}`).toBe(0);
      const record = run.record!;
      expect(record.state, name).toBe("open");
      expect(
        record.turns[0]?.refused?.map((r) => r.message).join("\n"),
        name,
      ).toContain(reason);
      expect(record.turns[1], name).toEqual({ turn: 2 });
      // The agent was told why, in the same session.
      expect(
        run.calls.map((c) => c.meta.attempt),
        name,
      ).toEqual([1, 2]);
      expect(run.calls[1]?.prompt, name).toContain(
        "The runtime refused your change:",
      );
      expect(run.calls[1]?.prompt, name).toContain(reason);
      expect(run.calls[1]?.sessionKey, name).toBe(run.calls[0]?.sessionKey);
      // Only the good change is on the branch.
      const g = record.git!;
      expect(
        git(s.repo!, "diff", "--name-only", `${g.base}..${g.branch}`),
        name,
      ).toBe("factory/workers/implementer/worker.md");
    }
  });

  it("past the bound nothing is kept: no branch, no worktree, and the signals still count", async () => {
    const s = await setup({ maxTurns: 2 });
    const bad: FakeRule = {
      kind: "stage",
      stage: "improve",
      reply: (turn) => {
        // The first turn narrows the answers; the second leaves them narrowed.
        if (turn.meta.attempt === 1)
          rewrite(
            turn.cwd,
            "factory.yaml",
            "answers: [approve, reject]",
            "answers: [approve]",
          );
        return proposalReply();
      },
    };
    const run = await improve(s, [bad]);
    expect(run.code).toBe(1);
    const record = run.record!;
    expect(record.state).toBe("refused");
    expect(record.turns.map((t) => t.turn)).toEqual([1, 2]);
    expect(record.turns[1]?.refused?.[0]?.message).toContain(
      "changes the allowed answers of gate implement/ship",
    );
    expect(run.calls).toHaveLength(2);
    expect(git(s.repo!, "branch", "--list", "ofs/improve-*")).toBe("");
    expect(existsSync(record.git!.worktree)).toBe(false);
    expect(git(s.repo!, "worktree", "list").split("\n")).toHaveLength(1);
    expect((await list(s)).map((v) => v.current)).toEqual(["refused"]);
    const again = await report(s);
    expect(again.excluded.used).toBe(0);
    expect(again.patterns.filter((p) => p.candidate)).toHaveLength(1);
    const text = await cli(
      ["improve", "--factory", NAME, "--pattern", record.pattern.id],
      { home: s.home, driverFactory: fakeDrivers([bad, ...WORK]).factory },
    );
    expect(text.code).toBe(1);
    expect(text.out).toContain("was refused after 2 turns; nothing was kept");
  });
});

describe("ofs improve: a new prompt file", () => {
  it("may be added and named by the blueprint", async () => {
    const s = await setup();
    const rule: FakeRule = {
      kind: "stage",
      stage: "improve",
      reply: (turn) => {
        rewrite(
          turn.cwd,
          "factory.yaml",
          "prompt: Make the change and write change.txt.",
          "prompt: { file: stages/implement.md }",
        );
        return proposalReply({
          files: {
            "stages/implement.md":
              "Make the change, write change.txt, and check it exists.\n",
          },
        });
      },
    };
    const run = await improve(s, [rule]);
    expect(run.code, run.err).toBe(0);
    expect(run.record?.state).toBe("open");
    expect(run.record?.files).toEqual(["factory.yaml", "stages/implement.md"]);
  });
});

describe("ofs improve: used signals", () => {
  it("are not counted again after a merge", async () => {
    const s = await setup();
    const record = (await improve(s, [GOOD])).record!;
    const repo = s.repo!;
    const before = await report(s);
    expect(before.excluded.used).toBe(0);
    expect(before.openProposals[record.pattern.id]).toEqual([record.id]);
    git(repo, "merge", "-q", "--ff-only", record.git!.branch);
    expect((await list(s)).map((v) => v.current)).toEqual(["merged"]);
    const after = await report(s);
    expect(after.excluded.used).toBe(3);
    expect(after.openProposals[record.pattern.id]).toBeUndefined();
    expect(after.patterns.some((p) => p.candidate)).toBe(false);
    expect(
      (
        await cli(["improve", "dismiss", record.id, "--factory", NAME], {
          home: s.home,
        })
      ).err,
    ).toContain(`proposal ${record.id} is merged, not open`);
  });

  it("are not counted again after a dismissal", async () => {
    const s = await setup();
    const record = (await improve(s, [GOOD])).record!;
    const dismissed = await cli(
      [
        "improve",
        "dismiss",
        record.id,
        "--reason",
        "not now",
        "--factory",
        NAME,
      ],
      { home: s.home },
    );
    expect(dismissed.code, dismissed.err).toBe(0);
    expect(dismissed.out).toContain(
      `dismissed proposal ${record.id}; its 3 signals are not counted again`,
    );
    const views = await list(s);
    expect(views.map((v) => [v.current, v.dismissed?.reason])).toEqual([
      ["dismissed", "not now"],
    ]);
    expect((await report(s)).excluded.used).toBe(3);
    // Dismissing twice, or an unknown id, is a usage error.
    expect(
      (
        await cli(["improve", "dismiss", record.id, "--factory", NAME], {
          home: s.home,
        })
      ).code,
    ).toBe(2);
    expect(
      (
        await cli(["improve", "dismiss", "p-00000000-9", "--factory", NAME], {
          home: s.home,
        })
      ).code,
    ).toBe(2);
    expect(
      (
        await cli(["improve", "dismiss", "nonsense", "--factory", NAME], {
          home: s.home,
        })
      ).code,
    ).toBe(2);
  });
});

describe("ofs improve: who may run it", () => {
  it("improve and dismiss refuse inside an agent session, a coding agent, or without a terminal; --report and list do not", async () => {
    const s = await setup();
    const record = (await improve(s, [GOOD])).record!;
    const drivers = fakeDrivers([GOOD, ...WORK]);
    for (const env of [
      { OFS_AGENT_SESSION: "1" },
      { CLAUDECODE: "1" },
      { CODEX_THREAD_ID: "x" },
    ]) {
      const name = Object.keys(env)[0]!;
      const refused = await cli(
        ["improve", "--factory", NAME, "--pattern", record.pattern.id],
        { home: s.home, env, driverFactory: drivers.factory },
      );
      expect(refused.code, name).toBe(2);
      expect(refused.err).toContain("refusing to propose a factory change");
      expect(refused.err).toContain(`(${name} is set)`);
      const dismiss = await cli(
        ["improve", "dismiss", record.id, "--factory", NAME],
        { home: s.home, env },
      );
      expect(dismiss.code, name).toBe(2);
      expect(dismiss.err).toContain("refusing to dismiss a factory proposal");
      // Reading is fine.
      expect(
        (
          await cli(["improve", "--report", "--factory", NAME], {
            home: s.home,
            env,
          })
        ).code,
        name,
      ).toBe(0);
      expect(
        (
          await cli(["improve", "list", "--factory", NAME], {
            home: s.home,
            env,
          })
        ).code,
        name,
      ).toBe(0);
    }
    expect(drivers.calls()).toHaveLength(0);
    // Not an interactive terminal: refused, unless the documented override is set.
    const scripted = await cli(
      ["improve", "dismiss", record.id, "--factory", NAME],
      { home: s.home, interactive: false },
    );
    expect(scripted.code).toBe(2);
    expect(scripted.err).toContain(
      "standard input is not an interactive terminal (in a script of your own, set OFS_HUMAN_NON_INTERACTIVE=1)",
    );
    expect(
      (
        await cli(["improve", "--factory", NAME], {
          home: s.home,
          interactive: false,
          driverFactory: drivers.factory,
        })
      ).code,
    ).toBe(2);
    expect(
      (
        await cli(["improve", "dismiss", record.id, "--factory", NAME], {
          home: s.home,
          interactive: false,
          env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
        })
      ).code,
    ).toBe(0);
    // The API refuses too, not only the CLI.
    const rt = openRuntime({
      env: personEnv({ OFS_HOME: s.home, OFS_AGENT_SESSION: "1" }),
    });
    try {
      expect(() => improveFactory(rt, { factory: NAME })).toThrow(
        HumanOnlyError,
      );
    } finally {
      await rt.close();
    }
  });

  it("--report and list create nothing: a factory with no tasks yet gets no state folder", async () => {
    const home = temp("home");
    const repo = temp("repo");
    gitIn(repo, "init", "-q", "-b", "main");
    const factory = writeE2EFactory(join(repo, "factory"));
    expect((await cli(["register", factory], { home })).code).toBe(0);
    const before = readdirSync(home).toSorted();
    const r = await cli(["improve", "--report", "--factory", NAME], {
      home,
      env: { OFS_AGENT_SESSION: "1" },
    });
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("signals: 0 counted");
    expect(r.out).toContain("candidates: none");
    expect(
      (await cli(["improve", "list", "--factory", NAME], { home })).out,
    ).toBe(`no proposals for ${NAME}\n`);
    expect(readdirSync(home).toSorted()).toEqual(before);
    expect(existsSync(join(home, "factories"))).toBe(false);
  });
});

describe("ofs improve: log text stays local", () => {
  it("no text from the log is in the commits the runtime made", async () => {
    const s = await setup();
    // A gate answer and a cancel reason with the marker; the requests and an agent reply have it already.
    const waiting = await cli(["inbox"], { home: s.home });
    const gate = gateIdFrom(waiting.out);
    expect(
      (
        await cli(
          ["answer", gate, "reject", "--text", `no: ${MARKER}`, "--no-run"],
          { home: s.home },
        )
      ).code,
    ).toBe(0);
    const task = s.tasks[2]!;
    expect(
      (
        await cli(["cancel", task, "--reason", `cancelled ${MARKER}`], {
          home: s.home,
        })
      ).code,
    ).toBe(0);
    const r = await report(s, ["--task", task]);
    const pattern = r.patterns.find((p) => p.key.kind === "check-failed")!.id;
    const run = await improve(
      s,
      [GOOD],
      ["--task", task, "--pattern", pattern],
    );
    expect(run.code, run.err).toBe(0);
    const record = run.record!;
    // The marker is in the log (so the test means something), and it reached the agent's prompt.
    const log = await cli(["log", task, "--json"], { home: s.home });
    expect(log.out).toContain(MARKER);
    const all = await improve(
      s,
      [GOOD],
      [
        "--task",
        task,
        "--pattern",
        r.patterns.find((p) => p.key.kind === "cancelled")!.id,
      ],
    );
    expect(all.calls[0]?.prompt).toContain(`cancelled ${MARKER}`);
    // ... and nowhere in the branches' commits: message, author, tree, diff.
    const repo = s.repo!;
    for (const rec of [record, all.record!]) {
      const g = rec.git!;
      const shown = git(
        repo,
        "log",
        "-p",
        "--format=%H%n%an <%ae>%n%B",
        `${g.base}..${g.branch}`,
      );
      expect(shown).toContain(`ofs improve: proposal ${rec.id}`);
      expect(shown).not.toContain(MARKER);
      expect(g.branch).not.toContain(MARKER);
      const message = git(repo, "log", "-1", "--format=%B", g.branch);
      // Ids and counts only.
      expect(message.replace(/\b(p|t|e)-[0-9a-z-]+/g, "ID")).toMatch(
        /^ofs improve: proposal ID \(pattern ID\)\n\nSignals: \d+ from \d+ tasks\nTasks: [ID, ]+\nEvents: [ID, ]+$/,
      );
    }
  });
});
