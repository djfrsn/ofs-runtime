/** `ofs score last <n> <scorer>` (docs/measure.md, "Scoring several at once"). No model. */
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { createScoreCommand } from "../../src/cli/commands/score.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import type {
  WorkspaceProvider,
  WorkspaceRequest,
} from "../../src/exec/workspace.js";
import { validateFactory } from "../../src/load/index.js";
import type { MeasureDeps } from "../../src/measure/index.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { useTempHome } from "../exec/helpers.js";
import {
  BENCH_FACTORY,
  defined,
  FIXTURE_KEY,
  useFixtureRepo,
} from "./helpers.js";

const QUALITY = fileURLToPath(
  new URL("../../factory/scorers/quality", import.meta.url),
);
const COST = 0.02;

const home = useTempHome();
const repo = useFixtureRepo();

/** The bench factory with the scorer `quality` beside its own. */
async function withQuality(): Promise<EffectiveFactory> {
  const dir = join(home.home, "bench-factory");
  cpSync(BENCH_FACTORY, dir, { recursive: true });
  cpSync(QUALITY, join(dir, "scorers", "quality"), { recursive: true });
  return defined((await validateFactory(dir)).effective, "valid factory");
}

/** Workspaces whose worktree is gone: the log names the commits, which the checkout holds. */
class CommittedWorkspaces implements WorkspaceProvider {
  readonly #base: string;
  readonly #head: string;

  constructor(base: string, head: string) {
    this.#base = base;
    this.#head = head;
  }

  async prepare({ paths, taskId }: WorkspaceRequest) {
    const cwd = taskWorkspacePath(paths, taskId);
    mkdirSync(cwd, { recursive: true });
    const branch = `ofs/${taskId}`;
    const repository = FIXTURE_KEY;
    const repos = [{ repository, dir: "gone", branch, baseCommit: this.#base }];
    return { cwd, git: false, baseCommit: null, repos };
  }

  async commit() {
    return [
      {
        repository: FIXTURE_KEY,
        dir: "gone",
        commit: this.#head,
        paths: ["change.txt"],
        pathCount: 1,
        added: 1,
        removed: 0,
      },
    ];
  }
}

/** Runs `n` tasks to their end; `changed: false` leaves each at the commit it began at. */
async function finish(
  factory: EffectiveFactory,
  n: number,
  { changed = true } = {},
): Promise<string[]> {
  const shas = [...new Set(Object.values(repo.shas))];
  const base = defined(shas[0], "first commit");
  const head = changed ? defined(shas[1], "second commit") : base;
  const store = Store.open(factory);
  const executor = new Executor({
    factory,
    store,
    driver: new FakeAgent(() => reply.done({ summary: "done" })),
    workspaces: new CommittedWorkspaces(base, head),
  });
  const ids: string[] = [];
  for (let at = 0; at < n; at += 1) {
    const { id } = executor.createTask(`Request ${at + 1}.`);
    await executor.run(id);
    expect(store.getTask(id)?.status).toBe("completed");
    ids.push(id);
  }
  store.close();
  return ids;
}

/** Runs `ofs score …`; the judge's call number `stopAt` throws, as an agent that ended does. */
async function score(
  factory: EffectiveFactory,
  argv: string[],
  stopAt = Number.POSITIVE_INFINITY,
) {
  const judged: string[] = [];
  const out = { code: 0, stdout: "", stderr: "", judged, before: "" };
  const deps: MeasureDeps = {
    async openFactory() {
      const store = Store.open(factory);
      return {
        factory,
        store,
        checkouts: { [FIXTURE_KEY]: repo.dir },
        createDriver: () =>
          new FakeAgent((turn) => {
            if (judged.length === 0) out.before = out.stdout + out.stderr;
            if (judged.length + 1 === stopAt) throw new Error("agent ended");
            judged.push(turn.taskId);
            return {
              result: { label: "meets the request", reason: "seen" },
              usage: { costUsd: COST },
            };
          }),
        close: async () => store.close(),
      };
    },
  };
  const program = new Command("ofs").exitOverride();
  createScoreCommand(deps).register(program, {
    io: {
      stdout: (text) => void (out.stdout += text),
      stderr: (text) => void (out.stderr += text),
    },
    setExitCode: (code) => void (out.code = code),
    options: {},
  });
  await program.parseAsync(["score", ...argv], { from: "user" });
  return out;
}

const LAST_TEN = ["last", "10", "quality"];

describe("ofs score last", () => {
  it("of 30 finished tasks scores the last ten, and says the number of calls and that no cost is known before the first", async () => {
    const factory = await withQuality();
    const ids = await finish(factory, 30);
    const { code, stderr, stdout, judged, before } = await score(
      factory,
      LAST_TEN,
    );
    expect([code, stderr]).toEqual([0, ""]);
    expect(before).toBe(
      "quality: 10 judge calls for 10 finished tasks (more when an answer has to be asked for again)\nWhat a call costs is not known yet: no judge call yet\n",
    );
    expect(judged).toEqual(ids.slice(-10).toReversed());
    expect(stdout.match(/quality on task: graded/g)).toHaveLength(10);
    expect(stdout).toContain(
      "10 tasks graded, cost $0.2000, $0.0200 on average over 10 judge calls, 0 of 20 labels done",
    );
    expect(stdout).not.toContain("meets the request");

    // A score is no end: the same ten are the last ones, and none is judged twice.
    const again = await score(factory, LAST_TEN);
    expect(again.judged).toEqual([]);
    expect(again.stdout).toContain(
      "quality: 0 judge calls for 10 finished tasks\n  scored already and not judged again: 10\nSo far: cost $0.2000, $0.0200 on average over 10 judge calls\n",
    );
  });

  it("stopped halfway, the same command scores the ones that are left", async () => {
    const factory = await withQuality();
    const newestFirst = (await finish(factory, 4)).toReversed();
    const stopped = await score(factory, ["last", "4", "quality"], 3);
    expect(stopped.code).toBe(1);
    expect(stopped.judged).toEqual(newestFirst.slice(0, 2));
    const rest = await score(factory, ["last", "4", "quality", "--json"]);
    expect(rest.judged).toEqual(newestFirst.slice(2));
    // With --json what is said first goes to stderr, and no grade is in what is printed.
    expect(rest.stderr).toContain("quality: 2 judge calls for 4 finished");
    expect(rest.stdout).not.toContain("meets the request");
    expect(JSON.parse(rest.stdout)).toMatchObject({
      slug: "quality",
      graded: 4,
      results: newestFirst
        .slice(2)
        .map((taskId) => ({ taskId, status: "scored", validated: false })),
    });
  });

  it("passes over tasks that changed nothing, and says when there are fewer than asked", async () => {
    const factory = await withQuality();
    const ids = await finish(factory, 2);
    await finish(factory, 3, { changed: false });
    const { judged, before } = await score(factory, LAST_TEN);
    expect(judged).toEqual(ids.toReversed());
    expect(before).toContain(
      "2 judge calls for 2 finished tasks (more when an answer has to be asked for again)\n  passed over, because they changed nothing or it cannot be read any more: 3\n  there are no more than 2 to score\n",
    );
  });

  it("refuses what is no number of tasks", async () => {
    const factory = await withQuality();
    for (const n of ["0", "1.5", "ten", "quality"]) {
      const { code, stderr, judged } = await score(factory, [
        "last",
        n,
        "quality",
      ]);
      expect([code, judged]).toEqual([2, []]);
      expect(stderr).toContain("ofs score last 10 quality");
    }
  });
});
