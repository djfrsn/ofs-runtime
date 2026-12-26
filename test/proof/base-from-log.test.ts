// @module-tag protection
/**
 * The base commit of a red/green proof comes from the task's log, never from the workspace
 * manifest an agent can write (decisions 235 to 237): a manifest rewritten or deleted
 * after the workspace was prepared is an error that names the task folder, in the same run and
 * in a later one, and a task resumed by a new process gets its base from the log.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { answerGate } from "../../src/exec/gates.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { reply } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  BASE_FILES,
  evidenceById,
  gitIn,
  harness,
  IMPLEMENTATION,
  makeRepo,
  ofType,
  proofFactory,
  proofRules,
  type Harness,
} from "./helpers.js";
import { useProofTemp } from "./helpers.js";

const t = useProofTemp();

const MANIFEST = ".ofs-workspace.json";

/** One red/green criterion: the test must fail on the base and pass on the head. */
const redGreen = (expected: string): JsonObject => ({
  criteria: [
    {
      id: "c1",
      text: `value.txt holds ${expected}`,
      proof: {
        type: "test",
        run: "sh tests/value.test.sh",
        files: ["tests/value.test.sh"],
        repository: "example-org/app",
      },
    },
  ],
});

/** A commit off `main` where value.txt holds 0: a base on which any value test is red. */
function decoyCommit(repo: string): string {
  gitIn(repo, "checkout", "-q", "-b", "decoy");
  writeFileSync(join(repo, "value.txt"), "0\n");
  gitIn(repo, "commit", "-q", "-am", "decoy");
  const sha = gitIn(repo, "rev-parse", "HEAD");
  gitIn(repo, "checkout", "-q", "main");
  return sha;
}

/** The manifest text with every base commit replaced by `base`. */
function rewritten(file: string, base: string): string {
  const manifest = z
    .looseObject({ repos: z.array(z.looseObject({ baseCommit: z.string() })) })
    .parse(JSON.parse(readFileSync(file, "utf8")));
  for (const r of manifest.repos) r.baseCommit = base;
  return JSON.stringify(manifest, null, 2);
}

interface Setup {
  h: Harness;
  repo: string;
  main: string;
  decoy: string;
}

/** A one-repository proof factory over a repository with a decoy commit. */
function setup(rules: (decoy: string) => FakeRule[]): Setup {
  const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
  const main = gitIn(repo, "rev-parse", "main");
  const decoy = decoyCommit(repo);
  const factory = proofFactory(t.dir("factory"));
  const h = harness(factory, { "example-org/app": repo }, rules(decoy));
  return { h, repo, main, decoy };
}

/** Removes the task's `workspace.prepared`, as a log written by an older version has none. */
function forgetRecord(h: Harness): void {
  const db = new DatabaseSync(h.store.paths.stateDb);
  db.exec("DROP TRIGGER events_no_delete");
  db.exec("DELETE FROM events WHERE type = 'workspace.prepared'");
  db.close();
}

/** The same factory and checkout, as a new process would open them. */
function reopen(s: Setup, rules: FakeRule[]): Harness {
  s.h.store.close();
  return harness(s.h.factory, { "example-org/app": s.repo }, rules);
}

/** Runs a new task up to its plan gate. */
async function toPlanGate(h: Harness) {
  const task = h.executor.createTask("Make value.txt hold 2.");
  const outcome = await h.executor.run(task.id);
  expect(outcome.status).toBe("waiting_gate");
  const gate = outcome.openGates[0];
  if (!gate) throw new Error("no open gate");
  return { taskId: task.id, gateId: gate.id };
}

function approve(h: Harness, gateId: string): void {
  answerGate(h.store, gateId, { choice: "approve", channel: "cli" }, "person");
}

describe("the base of a red/green proof comes from the log", () => {
  it("a manifest the agent rewrites during its turn does not move the base: the task fails and names the folder", async () => {
    // The real base holds 1, so a test of "value is 1" is green on it and must be refused. The
    // agent points the manifest at a decoy base where value is 0, which would make it red.
    const plan = redGreen("1");
    const s = setup((decoy) => [
      { kind: "stage", stage: "plan", reply: reply.done({ "x-proof": plan }) },
      {
        kind: "stage",
        stage: "implement",
        reply: (turn) => {
          // The agent writes one level above its worktree, where the manifest is.
          const file = join(turn.cwd, "..", MANIFEST);
          writeFileSync(file, rewritten(file, decoy));
          return reply.done(
            { summary: "done" },
            {
              files: {
                "tests/value.test.sh": 'test "$(cat value.txt)" = "1"\n',
              },
            },
          );
        },
      },
    ]);
    const { taskId, gateId } = await toPlanGate(s.h);
    approve(s.h, gateId);
    const outcome = await s.h.executor.run(taskId);
    const events = s.h.store.events(taskId);
    const evidence = ofType(events, "proof.evidence.collected");
    expect(evidence.map((e) => e.payload.baseCommit)).not.toContain(s.decoy);
    expect(evidenceById(events).get("c1")?.status).not.toBe("passed");
    expect(outcome.status).toBe("failed");
    const taskDir = taskWorkspacePath(s.h.store.paths, taskId);
    expect(outcome.failureReason).toContain(taskDir);
    expect(outcome.failureReason).toContain(
      "disagrees with the task's log: it gives base commit",
    );
    s.h.store.close();
  });

  it("a manifest rewritten while the task waits at a gate is refused by the next run, in a new process", async () => {
    const plan = redGreen("2");
    const s = setup(() => proofRules(plan));
    const { taskId, gateId } = await toPlanGate(s.h);
    const taskDir = taskWorkspacePath(s.h.store.paths, taskId);
    const file = join(taskDir, MANIFEST);
    writeFileSync(file, rewritten(file, s.decoy));
    const h2 = reopen(s, proofRules(plan));
    approve(h2, gateId);
    await expect(h2.executor.run(taskId)).rejects.toThrow(
      `the workspace manifest ${file} disagrees with the task's log`,
    );
    const evidence = ofType(
      h2.store.events(taskId),
      "proof.evidence.collected",
    );
    expect(evidence).toEqual([]);
    h2.store.close();
  });

  it("a manifest the agent deletes during its turn is an error, not a task without repositories", async () => {
    const plan = redGreen("2");
    const s = setup(() => [
      { kind: "stage", stage: "plan", reply: reply.done({ "x-proof": plan }) },
      {
        kind: "stage",
        stage: "implement",
        reply: (turn) => {
          rmSync(join(turn.cwd, "..", MANIFEST), { force: true });
          return reply.done({ summary: "done" }, { files: IMPLEMENTATION });
        },
      },
    ]);
    const { taskId, gateId } = await toPlanGate(s.h);
    approve(s.h, gateId);
    const outcome = await s.h.executor.run(taskId);
    const taskDir = taskWorkspacePath(s.h.store.paths, taskId);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain(
      `the workspace manifest ${join(taskDir, MANIFEST)} is missing`,
    );
    expect(
      ofType(s.h.store.events(taskId), "proof.evidence.collected"),
    ).toEqual([]);
    s.h.store.close();
  });

  it("a manifest deleted while the task waits is an error for the next run", async () => {
    const plan = redGreen("2");
    const s = setup(() => proofRules(plan));
    const { taskId, gateId } = await toPlanGate(s.h);
    const file = join(taskWorkspacePath(s.h.store.paths, taskId), MANIFEST);
    rmSync(file);
    const h2 = reopen(s, proofRules(plan));
    approve(h2, gateId);
    await expect(h2.executor.run(taskId)).rejects.toThrow(
      `the workspace manifest ${file} is missing`,
    );
    h2.store.close();
  });

  it("a task resumed by a new process proves against the base logged before the first turn", async () => {
    const plan = redGreen("2");
    const s = setup(() => proofRules(plan));
    const { taskId, gateId } = await toPlanGate(s.h);
    const h2 = reopen(s, proofRules(plan));
    approve(h2, gateId);
    const outcome = await h2.executor.run(taskId);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const events = h2.store.events(taskId);
    const prepared = ofType(events, "workspace.prepared");
    expect(prepared.map((e) => e.payload)).toEqual([
      {
        baseCommit: s.main,
        from: "prepare",
        repos: [
          {
            repository: "example-org/app",
            dir: "app",
            branch: `ofs/${taskId}`,
            baseCommit: s.main,
          },
        ],
        stepsIn: "app",
      },
    ]);
    const firstTurn = events.find((e) => e.type === "turn.started");
    expect(prepared[0]?.seq).toBeLessThan(firstTurn?.seq ?? 0);
    const implement = ofType(events, "stage.started").find(
      (e) => e.stage === "implement",
    );
    expect(implement?.payload.baseCommit).toBe(s.main);
    expect(evidenceById(events).get("c1")).toMatchObject({
      status: "passed",
      baseCommit: s.main,
    });
    h2.store.close();
  });
});

describe("tasks started before the base was logged", () => {
  it("one repository: the base of the first stage.started is logged and used", async () => {
    const plan = redGreen("2");
    const s = setup(() => proofRules(plan));
    const { taskId, gateId } = await toPlanGate(s.h);
    forgetRecord(s.h);
    const h2 = reopen(s, proofRules(plan));
    approve(h2, gateId);
    const outcome = await h2.executor.run(taskId);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const events = h2.store.events(taskId);
    expect(ofType(events, "workspace.prepared").map((e) => e.payload)).toEqual([
      expect.objectContaining({ baseCommit: s.main, from: "stage.started" }),
    ]);
    expect(evidenceById(events).get("c1")?.baseCommit).toBe(s.main);
    h2.store.close();
  });

  it("one repository whose manifest no longer matches the first stage.started: refused", async () => {
    const plan = redGreen("2");
    const s = setup(() => proofRules(plan));
    const { taskId, gateId } = await toPlanGate(s.h);
    forgetRecord(s.h);
    const file = join(taskWorkspacePath(s.h.store.paths, taskId), MANIFEST);
    writeFileSync(file, rewritten(file, s.decoy));
    const h2 = reopen(s, proofRules(plan));
    approve(h2, gateId);
    await expect(h2.executor.run(taskId)).rejects.toThrow(
      "but the first stage.started of the task's log holds",
    );
    h2.store.close();
  });

  it("several repositories: refused, since only the manifest holds their bases", async () => {
    const app = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const lib = makeRepo(join(t.dir("repo"), "lib"), BASE_FILES);
    const factory = proofFactory(t.dir("factory"), {
      repositories: [
        { owner: "example-org", name: "app" },
        { owner: "example-org", name: "lib" },
      ],
    });
    const plan = redGreen("2");
    const repos = { "example-org/app": app, "example-org/lib": lib };
    const h = harness(factory, repos, proofRules(plan));
    const { taskId, gateId } = await toPlanGate(h);
    forgetRecord(h);
    h.store.close();
    const h2 = harness(factory, repos, proofRules(plan));
    approve(h2, gateId);
    await expect(h2.executor.run(taskId)).rejects.toThrow(
      "did not log the base commits of its 2 repositories",
    );
    h2.store.close();
  });
});
