/**
 * This repository's own factory with the early checks as it ships them (`wait`): the branch is
 * pushed and a draft pull request opened before the review, and the task waits for the review
 * and for the forge's checks (docs/delivery.md). A local bare repository is the remote, a fake
 * `gh` the forge, the scripted agent plays the turns and the test moves the clock. What
 * `early.mjs` decides by itself is in `test/factory/early.test.ts`; with the early checks off the
 * factory runs in `own-factory.test.ts`.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { Json, TurnRequest } from "../../src/model/types.js";
import { readConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { lastReview } from "../../src/ui/server/api/evidence.js";
import { FAILED_JOB, FAILED_LINE, red } from "../factory/early-forge.js";
import { commitAt, requires } from "../factory/mend-forge.js";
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
  openPr,
  type GhReply,
} from "../helpers/fake-gh.js";
import {
  FACTORY,
  factoryCopy,
  landingGh,
  OWN_CRITERIA,
  ownFactoryRules,
} from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  present,
  useTemp,
} from "./helpers.js";

const temp = useTemp();
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
/** The scripts the factory's command stages run, as the task's worktree holds them. */
const SEED = {
  ...Object.fromEntries(
    ["land/early.mjs", "land/queue.mjs", "poll/main.mjs"].map((path) => [
      `factory/${path}`,
      readFileSync(join(dirname(FACTORY), "factory", path), "utf8"),
    ]),
  ),
  "src/exec/keep.ts": "export const keep = 1;\n",
};

/** What the review says on a visit, and what the forge then says of the commit it judged. */
interface Round {
  verdict?: "changes_requested";
  forge: (commit: string) => GhReply[];
}

const GREEN: Round["forge"] = (commit) => [commitAt(commit, [{}])];
const RUNNING: Round["forge"] = (commit) => [
  commitAt(commit, [{ running: true }]),
];
const FINDING = "the greeting is not polite";

/** The reviewer's reply of a round: an approval, or one finding that blocks. */
const reviewOf = (round: Round) =>
  round.verdict === undefined
    ? reply.done({
        verdict: "approved",
        criteria: [{ id: "AC1", met: true, evidence: "scripted" }],
        findings: [],
      })
    : reply.done({
        verdict: round.verdict,
        criteria: [{ id: "AC1", met: false, evidence: "scripted" }],
        findings: [
          {
            severity: "high",
            file: "src/exec/keep.ts",
            line: 1,
            description: FINDING,
            blocks: "criterion",
          },
        ],
      });

/** What the world looked like when a turn of the review started. */
interface Seen {
  /** The commit under review, and the one the remote's branch is at. */
  commit: string;
  pushed: string;
  creates: string[][];
}

async function setup(rounds: Round[], seed: Record<string, string> = SEED) {
  const home = temp("home");
  const factory = factoryCopy(
    temp("factory"),
    join(temp("checks"), "log"),
    "wait",
  );
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    seed,
    "ofs-runtime",
  );
  const main = git(remote, "rev-parse", "main");
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(42, PR_URL, true),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);
  /** The forge from now on, with the pull request open as a draft. */
  const forge = (replies: GhReply[]) =>
    gh.script(
      landingGh([
        openPr(42, PR_URL, true),
        editsPr(PR_URL),
        requires(),
        ...replies,
      ]),
    );
  const seen: Seen[] = [];
  const review = (turn: TurnRequest) => {
    const round = present(rounds[(turn.meta.visit ?? 1) - 1], "a round");
    const commit = git(turn.cwd, "rev-parse", "HEAD");
    const branch = git(turn.cwd, "rev-parse", "--abbrev-ref", "HEAD");
    seen.push({
      commit,
      pushed: git(remote, "rev-parse", `refs/heads/${branch}`),
      creates: gh
        .calls()
        .map((c) => c.args)
        .filter((args) => args[1] === "create"),
    });
    forge(round.forge(commit));
    return reviewOf(round);
  };
  const rules: FakeRule[] = [
    { kind: "stage", stage: "review", reply: review },
    {
      kind: "stage",
      stage: "early_checks",
      reply: reply.done({
        title: "Add greet()",
        summary: "Adds greet().",
        approach: "A draft: the review has not ended.",
        keyFunctions: [],
      }),
    },
    ...ownFactoryRules(PR_URL, (visit) => ({
      [`src/exec/greet${visit}.ts`]: "export const greet = () => 'hi';\n",
    })),
  ];
  const drivers = fakeDrivers(rules);
  // The script reads the machine's clock, so the runtime's is that one, moved.
  const clock = { ahead: 0 };
  const now = () => Date.now() + clock.ahead;
  const env = personEnv({ ...gh.env, OFS_HOME: home });
  /** One process: runs the task (a new one without `id`) until it stops. */
  const run = async (id?: string) => {
    const runtime = openRuntime({ env, driverFactory: drivers.factory, now });
    try {
      const prepared = await runtime.prepare(
        present(readConfig(env).factories[0], "registered factory"),
      );
      const taskId =
        id ??
        prepared.executor.createTask("Add greet().", { criteria: OWN_CRITERIA })
          .id;
      const ended = await prepared.executor.run(taskId);
      return { id: taskId, status: ended.status, why: ended.failureReason };
    } finally {
      await runtime.close();
    }
  };
  const events = (id: string): OfsEvent[] => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, id);
    } finally {
      store.close();
    }
  };
  const opts = {
    home,
    cwd: checkout,
    env: gh.env,
    driverFactory: drivers.factory,
  };
  return {
    run,
    events,
    forge,
    seen,
    clock,
    remote,
    main,
    gh,
    /** The prompt of the implementer's visit. */
    prompt: (visit: number) =>
      drivers
        .calls()
        .find((c) => c.meta.stage === "implement" && c.meta.visit === visit)
        ?.prompt,
    turnsOf: (stage: string) =>
      drivers.calls().filter((c) => c.meta.stage === stage).length,
    cli: (args: string[]) => cli(args, opts),
    answer: async (choice: string) => {
      const gates = await cli(["gates"], opts);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), choice, "--no-run"],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
    },
  };
}

const stagesOf = (events: readonly OfsEvent[]) =>
  events.flatMap((e) => (e.type === "stage.started" ? [e.stage ?? ""] : []));

/** The outputs each visit of `early_result` ended with. */
const results = (events: readonly OfsEvent[]): Json[] =>
  events.flatMap((e) =>
    e.type === "output.accepted" && e.stage === "early_result"
      ? [e.payload.outputs]
      : [],
  );

const ROUND = [
  "implement",
  "early_checks",
  "early_started",
  "review",
  "early_result",
];

describe("factory/ with the early checks", () => {
  it("opens a draft before the review, and sends an approved change back when the checks failed", async () => {
    const s = await setup([{ forge: red }, { forge: GREEN }]);
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const events = s.events(task.id);
    expect(stagesOf(events)).toEqual([...ROUND, ...ROUND, "deliver", "ship"]);

    // Before each review the reviewed commit was on the remote, in one draft pull request.
    expect(s.seen).toHaveLength(2);
    for (const at of s.seen) {
      expect(at.pushed).toBe(at.commit);
      expect(at.creates).toHaveLength(1);
      expect(at.creates[0]).toContain("--draft");
    }
    expect(s.seen[0]?.commit).not.toBe(s.seen[1]?.commit);

    // The implementer was told which job failed and what it printed.
    expect(s.prompt(2)).toContain(FAILED_JOB);
    expect(s.prompt(2)).toContain(FAILED_LINE);
    expect(results(events)).toMatchObject([
      {
        result: "implement",
        review: { verdict: "approved", findings: [] },
        checks: "red",
      },
      { result: "deliver", checks: "green" },
    ]);

    // The control room still takes the review, with its answers, for the task's last review.
    expect(lastReview(events)).toMatchObject({
      view: { stage: "review", visit: 2, verdict: "approved" },
      answers: [{ id: "AC1", met: true }],
    });

    // Only the task's branch reached the remote.
    expect(git(s.remote, "rev-parse", "main")).toBe(s.main);
    expect(
      refsOf(s.remote).filter((ref) => !ref.startsWith("refs/heads/main ")),
    ).toEqual([expect.stringContaining(`refs/heads/ofs/${task.id} `)]);
  });

  it("gives the implementer the review's findings and the failed checks in one round", async () => {
    const s = await setup([
      { verdict: "changes_requested", forge: red },
      { forge: GREEN },
    ]);
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    expect(s.turnsOf("implement")).toBe(2);
    for (const text of [FINDING, FAILED_JOB, FAILED_LINE])
      expect(s.prompt(2)).toContain(text);
  });

  it("waits for checks that still run, and goes on when they end green", async () => {
    const s = await setup([{ forge: RUNNING }]);
    const waiting = await s.run();
    expect(waiting.status, waiting.why).toBe("waiting_retry");
    const commit = present(s.seen[0], "a review").commit;
    expect(
      s
        .events(waiting.id)
        .flatMap((e) =>
          e.type === "command.retry_scheduled" ? [e.payload.note] : [],
        ),
    ).toEqual([
      `early checks: the required checks of ${commit.slice(0, 12)} have not ended`,
    ]);
    s.forge(GREEN(commit));
    s.clock.ahead += 60_000;
    const done = await s.run(waiting.id);
    expect(done.status, done.why).toBe("waiting_gate");
    expect(stagesOf(s.events(done.id))).toEqual([...ROUND, "deliver", "ship"]);
  });

  it("goes on with the verdict alone when the limit has passed, and records it", async () => {
    const s = await setup([{ forge: RUNNING }]);
    // The visit starts more than the limit before the script looks.
    s.clock.ahead = -2 * 3_600_000;
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const events = s.events(task.id);
    expect(stagesOf(events)).toEqual([...ROUND, "deliver", "ship"]);
    expect(results(events)).toMatchObject([
      {
        result: "deliver",
        checks: "unused",
        reason: expect.stringContaining("the checks were not waited for"),
      },
    ]);
  });
});

describe("what else the early checks touch in factory/", () => {
  // A task that was open when the script came to main has a worktree without it.
  it.each([
    [undefined, "deliver"],
    ["changes_requested", "implement"],
  ] as const)(
    "lets the review decide in a worktree without the script: %s",
    async (verdict, result) => {
      const older = Object.fromEntries(
        Object.entries(SEED).filter(([path]) => !path.endsWith("early.mjs")),
      );
      const round: Round = { forge: GREEN };
      if (verdict !== undefined) round.verdict = verdict;
      const s = await setup([round, { forge: GREEN }], older);
      const task = await s.run();
      expect(task.status, task.why).toBe("waiting_gate");
      expect(results(s.events(task.id))[0]).toMatchObject({
        result,
        review: {
          verdict: verdict ?? "approved",
          findings: verdict === undefined ? [] : [{ description: FINDING }],
        },
        checks: "unused",
        reason: expect.stringContaining("no factory/land/early.mjs"),
      });
    },
  );

  it("shows the review's findings at the gate of the visit limit", async () => {
    const refused: Round = { verdict: "changes_requested", forge: GREEN };
    const s = await setup(Array.from({ length: 6 }, () => refused));
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const opened = s
      .events(task.id)
      .flatMap((e) => (e.type === "gate.opened" ? [e.payload] : []));
    expect(opened).toMatchObject([
      { gate: "visit-limit", visitLimit: { to: "implement" } },
    ]);
    expect(JSON.stringify(opened)).toContain(FINDING);
  });

  // docs/delivery.md says so: the early delivery follows `implement` with no review in between.
  it("refuses a task that is told to start at implement", async () => {
    const s = await setup([]);
    const run = await s.cli(["run", "Add greet().", "--stage", "implement"]);
    expect(run.code).not.toBe(0);
    expect(run.out + run.err).toMatch(
      /reaches the delivering stage early_checks/,
    );
  });

  // The early delivery publishes the reworked commit before `deliver` comes to it, so a stage that
  // kept its words would deliver those of the version before (D-early-checks-4).
  it("has the description written again after a rework", async () => {
    const s = await setup([{ forge: GREEN }, { forge: GREEN }]);
    const task = await s.run();
    await s.answer("rework");
    const again = await s.run(task.id);
    expect(again.status, again.why).toBe("waiting_gate");
    expect(s.turnsOf("deliver")).toBe(2);
  });
});
