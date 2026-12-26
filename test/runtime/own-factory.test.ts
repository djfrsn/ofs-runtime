// @module-tag protection
/**
 * This repository's own factory (`factory/`) end to end with the scripted agent, a fake `gh` and
 * a local bare repository as the remote: implement, review, deliver, the `ship` gate, end. No
 * test reaches the network, the real GitHub CLI or this machine's own `$OFS_HOME`.
 *
 * The factory is copied and its commands are changed in the copy: the checkpoint and delivery gate
 * become cheap commands, and the setup, which installs dependencies, runs nothing. The checkpoint does what an agent of this repository could do to steer the
 * `ship` gate (docs/execution.md, `OFS_TASK_BASE`): it commits the work itself and moves
 * `refs/remotes/origin/HEAD` in the task's worktree to that commit, so a gate that read
 * `git merge-base HEAD origin/HEAD` would see an empty diff and never open. The gate reads
 * `OFS_TASK_BASE` instead — the base the runtime's own log holds — and opens.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PULL_REQUEST_OUTPUT } from "../../src/deliver/outputs.js";
import { reply } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  refsOf,
  setupGh,
} from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  noPrThen,
  NO_OPEN_PR,
  type GhCall,
} from "../helpers/fake-gh.js";
import { readConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  factoryCopy,
  LANDING_SEED,
  landingGh,
  OWN_CRITERIA,
  ownCriteriaFile,
  ownFactoryRules,
} from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const REPOSITORY = "gigabrain-os/ofs-runtime";

/** What the seed repository holds: enough of the real layout for the gate's path list. */
const SEED = {
  "README.md": "# ofs-runtime\n",
  ...LANDING_SEED,
  "docs/dogfood.md": "# Dogfood record\n",
  "src/exec/keep.ts": "export const keep = 1;\n",
};

/** One line the stand-in check wrote: what the runtime gave it. */
const CheckRunLine = z.object({
  task: z.string(),
  stage: z.string(),
  /** `OFS_TASK_BASE`, or null when the command was given no base. */
  base: z.string().nullable(),
  cwd: z.string(),
});
type CheckRun = z.infer<typeof CheckRunLine>;

/** The outputs a stage of this factory ends with, as far as this test reads them. */
const StageOutputs = z.looseObject({
  [PULL_REQUEST_OUTPUT]: z.string().optional(),
  note: z.string().optional(),
});

/** The stages of one approved round, up to its delivery, and those after it that ask. */
const ROUND = ["implement", "review", "pages_changed", "deliver"];
const ASKS = ["full_checks", "ship"];

/** The change of a task that touches code, and one that touches the documents only. */
const CODE = (visit: number) => ({
  [`src/exec/greet${visit}.ts`]: "export const greet = () => 'hi';\n",
});
const DOCS_ONLY = (visit: number) => ({
  [`docs/note${visit}.md`]: "# a note\n",
});

async function setup(options: {
  files: (visit: number) => Record<string, string>;
  gh: Parameters<typeof setupGh>[2];
  kickbacks?: number;
}) {
  const home = temp("home");
  const log = join(temp("checks"), "checks.jsonl");
  writeFileSync(log, "");
  const factory = factoryCopy(temp("factory"), log);
  const remoteDir = temp("remote");
  const { remote, checkout } = makeDeliveryRepos(
    remoteDir,
    temp("checkout"),
    SEED,
    "ofs-runtime",
  );
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `${REPOSITORY}=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, landingGh(options.gh));
  const script = ownFactoryRules(PR_URL, options.files);
  for (let visit = 1; visit <= (options.kickbacks ?? 0); visit++) {
    script.unshift({
      kind: "stage",
      stage: "review",
      visit,
      reply: reply.done({
        verdict: "changes_requested",
        criteria: [{ id: "AC1", met: false, evidence: "scripted" }],
        findings: [
          {
            severity: "high",
            file: "docs/note1.md",
            line: 1,
            description: "needs correction",
            blocks: "criterion",
          },
        ],
      }),
    });
  }
  const drivers = fakeDrivers(script);
  const criteria = ownCriteriaFile(temp("criteria"));
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  return {
    /** Starts a task; this factory refuses a request without acceptance criteria. */
    run: (request: string) =>
      cli(["run", request, "--criteria", criteria], opts),
    home,
    factory,
    remote,
    checkout,
    gh,
    drivers,
    checks: (): CheckRun[] =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => parseJson(CheckRunLine, line)),
    opts,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** The events of the task, from the factory's own store. */
function logOf(s: Setup, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: "ofs-runtime", root: s.factory },
    { env: { OFS_HOME: s.home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

/** The stages the task entered, in order. */
function stagesOf(events: readonly OfsEvent[]): string[] {
  return events
    .filter((e) => e.type === "stage.started")
    .map((e) => e.stage ?? "");
}

/** The `gh pr` subcommands the fake was asked for, in order. */
function prCalls(calls: readonly GhCall[]): string[] {
  return calls
    .filter((c) => c.args[0] === "pr")
    .map((c) => `${c.args[0]} ${c.args[1] ?? ""}`);
}

/** How each opening of the `ship` gate was decided, and whether it opened. */
function gateDecisions(
  events: readonly OfsEvent[],
): { how: string; open: boolean }[] {
  return events.flatMap((e) =>
    e.type === "gate.evaluated" && e.payload.gate === "ship"
      ? [{ how: e.payload.how, open: e.payload.open }]
      : [],
  );
}

/** The outputs each visit of `stage` ended with (`output.accepted`), in order. */
function outputsOf(
  events: readonly OfsEvent[],
  stage: string,
): z.infer<typeof StageOutputs>[] {
  return events.flatMap((e) =>
    e.type === "output.accepted" && e.stage === stage
      ? [StageOutputs.parse(e.payload.outputs)]
      : [],
  );
}

/** The base the task's log holds (`workspace.prepared`). */
function baseOf(events: readonly OfsEvent[]): string | null {
  const prepared = present(
    events.find((e) => e.type === "workspace.prepared"),
    "workspace.prepared",
  );
  return prepared.type === "workspace.prepared"
    ? prepared.payload.baseCommit
    : null;
}

/**
 * Every command of the task was given the base its log holds, although the task moved
 * `refs/remotes/origin/HEAD` to its own commit in its worktree: the formula the gate used before
 * this change reads that ref, and `git merge-base HEAD origin/HEAD` is now HEAD itself, so it
 * would have had an empty diff to decide on.
 */
function expectBaseCameFromTheLog(s: Setup, events: readonly OfsEvent[]): void {
  const base = baseOf(events);
  // A commit, not "no base": the check is given the one the log holds and nothing else.
  expect(base).toMatch(/^[0-9a-f]{40}$/);
  expect(s.checks().map((c) => c.base)).toEqual([base]);
  const worktree = present(s.checks()[0], "the check's run").cwd;
  const head = git(worktree, "rev-parse", "HEAD");
  expect(git(worktree, "rev-parse", "refs/remotes/origin/HEAD")).toBe(head);
  expect(head).not.toBe(base);
  expect(git(worktree, "merge-base", "HEAD", "refs/remotes/origin/HEAD")).toBe(
    head,
  );
}

describe.concurrent("a task of factory/", () => {
  it("AC1: implements, reviews and delivers without a run of the forge, waits at the ship gate, and a rework round updates the same pull request", async () => {
    const s = await setup({
      files: CODE,
      gh: [...noPrThen(42, PR_URL), createsPr(PR_URL), editsPr(PR_URL)],
    });
    const before = refsOf(s.remote);
    const run = await s.run("Add greet().");
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const branch = `ofs/${taskId}`;
    expect(run.out).toMatch(saysOf(taskId, "waits at a gate"));
    expect(run.out).toContain(
      "question: Read the note, the review and the pull request",
    );

    // implement, review, deliver, ship — and the gate is open, so the task is not finished.
    const first = logOf(s, taskId);
    expect(stagesOf(first)).toEqual([...ROUND, ...ASKS]);

    expectBaseCameFromTheLog(s, first);

    // The gate opened on the runtime's own command, not on a model's answer.
    expect(gateDecisions(first)).toEqual([{ how: "openIf", open: true }]);

    // The pull request was opened once, and only the task's branch reached the remote.
    expect(prCalls(s.gh.calls())).toEqual(["pr list", "pr create"]);
    const added = refsOf(s.remote).filter((ref) => !before.includes(ref));
    expect(added).toEqual([
      `refs/heads/${branch} ${git(s.checkout, "rev-parse", `refs/heads/${branch}`)}`,
    ]);

    // The `deliver` stage ends with the pull request, and the note of `ship` names it.
    expect(
      outputsOf(first, "deliver").map((o) => o[PULL_REQUEST_OUTPUT]),
    ).toEqual([PR_URL]);
    expect(present(outputsOf(first, "ship")[0], "the note").note).toContain(
      PR_URL,
    );

    // `rework` sends the task back to `implement`; the next approved review delivers again, and
    // the delivery finds the pull request that is open and updates it.
    const reworked = await cli(["answer", gateIdFrom(run.out), "rework"], {
      ...s.opts,
      cwd: s.home,
    });
    expect(reworked.err).toBe("");
    const again = logOf(s, taskId);
    expect(stagesOf(again)).toEqual([...ROUND, ...ASKS, ...ROUND, ...ASKS]);
    expect(prCalls(s.gh.calls())).toEqual([
      "pr list",
      "pr create",
      "pr list",
      "pr edit",
    ]);
    expect(
      again.flatMap((e) =>
        e.type === "deliver.pull_request" ? [e.payload.action] : [],
      ),
    ).toEqual(["opened", "updated"]);
    expect(again.some((e) => e.type === "deliver.failed")).toBe(false);

    // The second gate opened the same way; `ship` ends the task.
    expect(gateDecisions(again)).toEqual([
      { how: "openIf", open: true },
      { how: "openIf", open: true },
    ]);
    const shipped = await cli(["answer", gateIdFrom(reworked.out), "ship"], {
      ...s.opts,
      cwd: s.home,
    });
    expect(shipped.err).toBe("");
    expect(shipped.out).toMatch(saysOf(taskId, "completed"));
    // One pull request for the whole task, two deliveries of it.
    expect(prCalls(s.gh.calls()).filter((c) => c === "pr create")).toHaveLength(
      1,
    );
  });

  it("delivers a change of the documents alone and does not open the gate", async () => {
    const s = await setup({
      files: DOCS_ONLY,
      gh: [NO_OPEN_PR, createsPr(PR_URL)],
    });
    const run = await s.run("Write a note.");
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const events = logOf(s, taskId);
    // The gate was evaluated and did not open, so no gate was opened and nobody was asked.
    expect(gateDecisions(events)).toEqual([{ how: "openIf", open: false }]);
    expect(events.some((e) => e.type === "gate.opened")).toBe(false);
    expect(stagesOf(events).at(-1)).toBe("land"); // delivered, and landed, all the same
    expect(prCalls(s.gh.calls())).toEqual(["pr list", "pr create", "pr view"]);
    expect(
      events.flatMap((e) =>
        e.type === "deliver.pull_request" ? [e.payload.url] : [],
      ),
    ).toEqual([PR_URL]);
  });
});

describe.concurrent("factory verification", () => {
  it("runs the gate only on the approved candidate after two kickbacks", async () => {
    const s = await setup({
      files: DOCS_ONLY,
      kickbacks: 2,
      gh: [NO_OPEN_PR, createsPr(PR_URL)],
    });
    const run = await s.run("Revise a note.");
    const events = logOf(s, taskIdFrom(run.out));
    expect(
      events.filter((e) => e.type === "check.ran").map((e) => e.stage),
    ).toEqual(["implement", "implement", "implement", "deliver"]);
    expect(prCalls(s.gh.calls())).toEqual(["pr list", "pr create", "pr view"]);
  });

  it("a failed delivery check returns to implementation, reviews again and only pushes the repair", async () => {
    const s = await setup({
      files: (visit) => (visit === 1 ? { broken: "bad" } : { broken: "fixed" }),
      gh: [NO_OPEN_PR, createsPr(PR_URL)],
    });
    const run = await s.run("Fix it.");
    const events = logOf(s, taskIdFrom(run.out));
    expect(stagesOf(events)).toEqual([...ROUND, ...ROUND, ...ASKS]);
    expect(
      s.drivers
        .calls()
        .find((c) => c.meta.stage === "implement" && c.meta.visit === 2)
        ?.prompt,
    ).toContain("broken candidate");
    expect(
      events.flatMap<boolean | string>((e) =>
        e.type === "check.ran"
          ? [e.payload.passed]
          : e.type === "deliver.pushed"
            ? ["push"]
            : [],
      ),
    ).toEqual([true, false, true, true, "push"]);
    expect(prCalls(s.gh.calls())).toEqual(["pr list", "pr create"]);
  });

  it("rejects a zero exit that changed the candidate and verifies the repair on its own commit", async () => {
    const s = await setup({
      files: () => ({ dirty: "test" }),
      gh: [NO_OPEN_PR, createsPr(PR_URL)],
    });
    const run = await s.run("Check for generated changes.");
    const events = logOf(s, taskIdFrom(run.out));
    const results = events.flatMap((e) =>
      e.type === "check.ran" && e.stage === "deliver" ? [e.payload] : [],
    );
    const pushed = events.flatMap((e) =>
      e.type === "deliver.pushed" ? [e.payload.commit] : [],
    );
    expect(pushed).toHaveLength(1);
    expect(results).toMatchObject([
      { passed: false, exitCode: 0 },
      { passed: true, exitCode: 0, checkedCommit: pushed[0] },
    ]);
    expect(results[0]?.checkedCommit).not.toBe(pushed[0]);
    expect(
      s.drivers
        .calls()
        .find((c) => c.meta.stage === "implement" && c.meta.visit === 2)
        ?.prompt,
    ).toContain("changed the delivery candidate");
  });

  it("on resume, a dirty worktree goes through repair and fresh review without logging a phantom pass", async () => {
    const s = await setup({
      files: DOCS_ONLY,
      gh: [NO_OPEN_PR, createsPr(PR_URL)],
    });
    const env = { ...process.env, ...s.gh.env, OFS_HOME: s.home };
    const runtime = openRuntime({ env, driverFactory: s.drivers.factory });
    let id: string;
    try {
      const prepared = await runtime.prepare(
        present(readConfig(env).factories[0], "registered factory"),
      );
      const task = prepared.executor.createTask("Write a note.", {
        criteria: OWN_CRITERIA,
      });
      id = task.id;
      prepared.onStep(({ step }) => {
        if (
          step === "turn" &&
          s.drivers.calls().at(-1)?.meta.stage === "deliver"
        )
          throw new Error("interrupted before verification");
      });
      await expect(prepared.executor.run(id)).rejects.toThrow(
        "interrupted before verification",
      );
    } finally {
      await runtime.close();
    }
    expect(prCalls(s.gh.calls())).toEqual([]);
    const dir = present(s.checks()[0], "first implementation").cwd;
    writeFileSync(join(dir, "docs/unreviewed.md"), "# More work\n");
    const resumed = await cli(["resume", id], s.opts);
    expect(resumed.code, resumed.err).toBe(0);
    const events = logOf(s, id);
    expect(
      events.filter((e) => e.type === "stage.started" && e.stage === "review"),
    ).toHaveLength(2);
    expect(
      events.flatMap((e) =>
        e.type === "check.ran" && e.stage === "deliver"
          ? [e.payload.visit]
          : [],
      ),
    ).toEqual([2]);
    expect(
      events.some(
        (e) =>
          e.type === "output.rejected" &&
          e.payload.reason.includes("Check did not run"),
      ),
    ).toBe(true);
    expect(prCalls(s.gh.calls())).toEqual(["pr list", "pr create", "pr view"]);
  });

  it("names what the delivery needs in ofs doctor, and no more than the example does", async () => {
    const s = await setup({
      files: CODE,
      gh: [{ match: ["auth", "status"], stdout: "Logged in to github.com\n" }],
    });
    const doctor = await cli(["doctor", "--no-sessions"], s.opts);
    expect(doctor.out).toMatch(/delivery: .*signed in/);
    // Nothing of the stack extension and no identity: this factory has neither.
    expect(doctor.out).not.toContain("gh-stack");
    expect(doctor.out).not.toContain("identity");
    expect(doctor.code, doctor.out + doctor.err).toBe(0);
  });
});
