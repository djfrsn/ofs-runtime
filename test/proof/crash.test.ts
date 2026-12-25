/**
 * Crash-resume around evidence collection: a run killed after any committed step, or mid-turn,
 * resumes to the same log; a temporary checkout left behind by a killed collection is removed and
 * the collection runs again.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { normalizeEvents } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { drive, promptsWithoutScratch } from "../exec/helpers.js";
import {
  BASE_FILES,
  gitIn,
  makeRepo,
  ofType,
  proofFactory,
  proofRules,
  useProofTemp,
} from "./helpers.js";

const t = useProofTemp();

const PLAN: JsonObject = {
  criteria: [
    {
      id: "c1",
      text: "value is 2",
      proof: {
        type: "test",
        run: "sh tests/value.test.sh",
        files: ["tests/value.test.sh"],
      },
    },
    {
      id: "c2",
      text: "value file exists",
      proof: { type: "command", run: "test -f value.txt" },
    },
    {
      id: "c3",
      text: "reads well",
      proof: { type: "human", instructions: "Read it." },
    },
  ],
};

const NumberedEvent = z.looseObject({
  n: z.number(),
  payload: z.looseObject({}),
});

/**
 * Everything that must survive a crash: runner bookkeeping, error records, commit SHAs and
 * durations aside. `turn.started` is left out with them: a crash mid-turn leaves one without its
 * `turn.completed`, and the turn is asked again, which writes a second one.
 */
function comparable(events: OfsEvent[], store: Store): string {
  const survived = events.filter(
    (e) =>
      !e.type.startsWith("runner.") &&
      e.type !== "error" &&
      e.type !== "turn.started",
  );
  // A prompt is compared as its text, not by digest and size.
  const prompts = promptsWithoutScratch(survived, store);
  const kept = normalizeEvents(survived).map((e, at) => {
    const { n: _n, payload, ...rest } = NumberedEvent.parse(e);
    const prompt = prompts[at];
    return prompt === undefined
      ? { ...rest, payload }
      : { ...rest, payload: { ...payload, prompt } };
  });
  const shas = new Map<string, string>();
  return JSON.stringify(kept)
    .replace(/"durationMs":\d+/g, '"durationMs":0')
    .replace(/\b[0-9a-f]{40}\b/g, (sha) => {
      if (!shas.has(sha)) shas.set(sha, `SHA${shas.size + 1}`);
      return shas.get(sha) as string;
    });
}

async function scenario(crash: { afterStep?: number; afterTurn?: number }) {
  const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
  const factory = proofFactory(t.dir("factory"));
  let offset = 0;
  const open = () => Store.open(factory, { now: () => Date.now() + offset });
  let store = open();
  let steps = 0;
  let calls = 0;
  let crashed = false;
  const make = (crashing: boolean) => {
    const agent = new FakeAgent(scriptTable(proofRules(PLAN)), {
      sessions: store.sessions,
    });
    return new Executor({
      factory,
      store,
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
      driver: {
        runTurn: async (r) => {
          calls += 1;
          const call = calls;
          const result = await agent.runTurn(r);
          if (crashing && crash.afterTurn === call)
            throw new SimulatedCrash(`killed after turn ${call}`);
          return result;
        },
        close: () => agent.close(),
      },
      onStep: () => {
        steps += 1;
        if (crashing && crash.afterStep === steps)
          throw new SimulatedCrash(`killed after step ${steps}`);
      },
    });
  };
  const first = make(true);
  const task = first.createTask("Make value.txt hold 2.");
  const { outcome } = await drive(
    first,
    task.id,
    [{ gate: "approve-plan", choice: "approve", by: "person" }],
    () => {
      crashed = true;
      store.close();
      offset += 10 * 60_000;
      store = open();
      return make(false);
    },
  );
  const events = store.events(task.id);
  const result = {
    outcome,
    crashed,
    steps,
    calls,
    events,
    rebuilt: rebuildTaskState(events),
    stored: store.taskState(task.id),
    repo,
    store,
    taskId: task.id,
  };
  return result;
}

describe("crash-resume around evidence collection", () => {
  it("a crash after any committed step, or after any turn, resumes to the same log", async () => {
    const baseline = await scenario({});
    expect(baseline.outcome.status, baseline.outcome.failureReason).toBe(
      "completed",
    );
    const expected = comparable(baseline.events, baseline.store);
    expect(
      ofType(baseline.events, "proof.evidence.collected").map(
        (e) => e.payload.status,
      ),
    ).toEqual(["passed", "passed", "needs_human"]);
    baseline.store.close();

    for (let n = 1; n <= baseline.steps; n += 1) {
      const run = await scenario({ afterStep: n });
      expect(run.crashed, `crash after step ${n}`).toBe(true);
      expect(run.outcome.status, `crash after step ${n}`).toBe("completed");
      expect(
        comparable(run.events, run.store),
        `crash after step ${n}`,
      ).toEqual(expected);
      expect(run.rebuilt, `crash after step ${n}`).toEqual(run.stored);
      run.store.close();
    }
    for (let k = 1; k <= baseline.calls; k += 1) {
      const run = await scenario({ afterTurn: k });
      expect(run.crashed, `crash after turn ${k}`).toBe(true);
      expect(run.outcome.status, `crash after turn ${k}`).toBe("completed");
      expect(
        comparable(run.events, run.store),
        `crash after turn ${k}`,
      ).toEqual(expected);
      run.store.close();
    }
  }, 120_000);

  it("a crash after the runtime commit, before the step is stored, collects again on the final commit", async () => {
    const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const factory = proofFactory(t.dir("factory"));
    let offset = 0;
    const open = () => Store.open(factory, { now: () => Date.now() + offset });
    let store = open();
    let crashes = 0;
    const make = (crashing: boolean) => {
      const inner = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
      return new Executor({
        factory,
        store,
        driver: new FakeAgent(scriptTable(proofRules(PLAN)), {
          sessions: store.sessions,
        }),
        workspaces: {
          prepare: (r) => inner.prepare(r),
          commit: async (r) => {
            const made = await inner.commit(r);
            if (crashing && made.length > 0) {
              crashes += 1;
              throw new SimulatedCrash("killed after the runtime commit");
            }
            return made;
          },
        },
      });
    };
    const first = make(true);
    const task = first.createTask("Make value.txt hold 2.");
    const { outcome } = await drive(
      first,
      task.id,
      [{ gate: "approve-plan", choice: "approve", by: "person" }],
      () => {
        store.close();
        offset += 10 * 60_000;
        store = open();
        return make(false);
      },
    );
    expect(crashes).toBe(1);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const events = store.events(task.id);
    const collected = ofType(events, "proof.evidence.collected");
    // One event per criterion, all from the rerun, on the tip of the task's branch.
    expect(collected.map((e) => e.payload.criterion)).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
    const tip = gitIn(repo, "rev-parse", `ofs/${task.id}`);
    for (const e of collected.filter((x) => x.payload.type !== "human"))
      expect(e.payload.headCommit, e.payload.criterion).toBe(tip);
    // The commit was made by the killed run, so the log records none.
    expect(ofType(events, "workspace.committed")).toHaveLength(0);
    const worktrees = gitIn(repo, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree "));
    expect(worktrees).toHaveLength(2);
    store.close();
  });

  it("removes a checkout a killed collection left behind, then collects again", async () => {
    const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const factory = proofFactory(t.dir("factory"));
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(scriptTable(proofRules(PLAN)), {
        sessions: store.sessions,
      }),
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
    });
    const task = executor.createTask("Make value.txt hold 2.");
    // What a process killed in the middle of proving c1 leaves: a registered worktree at the
    // deterministic path, and one registered worktree whose folder is gone.
    const left = join(store.paths.dir, "proof", task.id, "c1", "head");
    gitIn(repo, "worktree", "add", "--detach", left, "HEAD");
    const gone = join(store.paths.dir, "proof", task.id, "c2", "head");
    gitIn(repo, "worktree", "add", "--detach", gone, "HEAD");
    gitIn(repo, "worktree", "remove", "--force", gone);
    const { outcome } = await drive(executor, task.id, [
      { gate: "approve-plan", choice: "approve" },
    ]);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const worktrees = gitIn(repo, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree "));
    expect(worktrees).toHaveLength(2);
    store.close();
  });
});
