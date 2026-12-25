/**
 * The description of the pull request the runtime opens, end to end with the scripted agent, a
 * fake `gh` and a local bare repository as the remote (decision 251, docs/delivery.md): the
 * sections and their order, the ticket line, the key functions checked against the delivered
 * commit, the test plan built from the runtime's log, and the review section when the factory
 * asks for one. Nothing here reaches the network or the real GitHub CLI.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  refsOf,
  setupGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import {
  cli,
  fakeDrivers,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
  saysOf,
} from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const FACTORY = "deliver-description";
const PR_URL = "https://github.com/example/demo-app/pull/5";
const TRACKER = {
  name: "Jira",
  url: "https://example.atlassian.net/browse/{key}",
};

/** What a delivering stage returns: the parts of the description an agent supplies. */
type Outputs = {
  title: string;
  summary: string;
  approach: string;
  keyFunctions: Array<{ path: string; name: string; why: string }>;
};

/** The outputs of a delivering stage, with one part replaced per test. */
function deliverOutputs(over: Partial<Outputs> = {}): Outputs {
  return {
    title: "Add the greeting",
    summary: "Adds greet() and its test.",
    approach: "Start at greet.js; nothing calls it yet.",
    keyFunctions: [
      { path: "greet.js", name: "greet", why: "returns the greeting" },
    ],
    ...over,
  };
}

/** implement writes `greet.js`, review approves it with one finding, deliver describes it. */
function rules(deliver: FakeRule[]): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "added a greeting" },
        { files: { "greet.js": "export const greet = () => 'hi';\n" } },
      ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: reply.done({
        verdict: "approved",
        criteria: [{ id: "request", met: true, evidence: "scripted" }],
        findings: [
          {
            file: "greet.js",
            line: 1,
            severity: "low",
            description: "a name of its own would read better",
            blocks: "none",
          },
        ],
      }),
    },
    ...deliver,
    { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
  ];
}

interface SetupOptions {
  deliver: FakeRule[];
  /** The factory names a tracker (the default) or none. */
  tracker?: boolean;
  /** The tag the factory names (`x-ofs.taskTag`); none by default. */
  taskTag?: string;
  /** The factory asks for the review section (the default). */
  reviewSection?: boolean;
}

async function setup(options: SetupOptions) {
  const home = temp("home");
  const spec: Parameters<typeof writeDeliverFactory>[1] = {
    name: FACTORY,
    reviewStage: true,
    deliverReview: options.reviewSection !== false,
  };
  if (options.tracker !== false) spec.tracker = TRACKER;
  if (options.taskTag !== undefined) spec.taskTag = options.taskTag;
  const factory = writeDeliverFactory(join(temp("factory"), FACTORY), spec);
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { "README.md": "# demo app\n" },
  );
  mapRoles(home);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, [NO_OPEN_PR, createsPr(PR_URL)]);
  const drivers = fakeDrivers(rules(options.deliver));
  return {
    registered,
    home,
    factory,
    remote,
    checkout,
    gh,
    opts: { home, cwd: checkout, driverFactory: drivers.factory, env: gh.env },
  };
}

/** Reads something from the factory's state store and closes it again. */
function store<T>(home: string, factory: string, read: (s: Store) => T): T {
  const opened = Store.open(
    { name: FACTORY, root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return read(opened);
  } finally {
    opened.close();
  }
}

function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  return store(home, factory, (s) => readTaskLog(s, taskId));
}

/** The prompt of the last turn of a stage, as the agent was given it. */
function promptOf(
  home: string,
  factory: string,
  taskId: string,
  stage: string,
): string {
  return store(home, factory, (s) => {
    const turn = readTaskLog(s, taskId)
      .filter((e) => e.type === "turn.completed" && e.stage === stage)
      .at(-1);
    const found = present(turn, `a turn of stage ${stage}`);
    return found.type === "turn.completed"
      ? s.readText(found.payload.prompt)
      : "";
  });
}

/** The description `gh` was given, from the body file of the last call that carries one. */
function bodyOf(gh: { calls: () => Array<{ args: string[] }> }): string {
  const call = gh
    .calls()
    .filter((c) => c.args.includes("--body-file"))
    .at(-1);
  const args = present(call, "a gh call with a body file").args;
  return readFileSync(
    present(args[args.indexOf("--body-file") + 1], "the body file"),
    "utf8",
  );
}

/** The headings of a description, in order. */
function headings(body: string): string[] {
  return [...body.matchAll(/^#+ .*$/gm)].map((m) => m[0]);
}

const DELIVERS: FakeRule[] = [
  { kind: "stage", stage: "deliver", reply: reply.done(deliverOutputs()) },
];

/** A task that ran to its end, and what `ofs run` said of it. */
interface Ran {
  s: Awaited<ReturnType<typeof setup>>;
  run: CliRun;
}

/** One such task, run when the first test asks for it, for tests that only read what it left. */
function ranOnce(options: SetupOptions): () => Promise<Ran> {
  let made: Promise<Ran> | undefined;
  const make = async () => {
    const s = await setup(options);
    return { s, run: await cli(["run", "Add a greeting."], s.opts) };
  };
  return async () => {
    made ??= make();
    const { s, run } = await made;
    expect(s.registered.code, s.registered.out + s.registered.err).toBe(0);
    return { s, run };
  };
}

/** A task without a ticket, in a factory that names a tracker and a tag of its own. */
const withoutTicket = ranOnce({ deliver: DELIVERS, taskTag: "acme-task" });

/**
 * Two answers the runtime does not take, each for a reason of its own, and then a good one: the
 * turn of the first changed files, and the second names a function that is not there.
 */
const refusedTwice = ranOnce({
  deliver: [
    {
      kind: "stage",
      stage: "deliver",
      attempt: 1,
      // An agent that "just fixes one thing" while writing the description, and commits it.
      reply: (turn) => {
        writeFileSync(join(turn.cwd, "sneak.js"), "export const x = 1;\n");
        git(turn.cwd, "add", ".");
        git(turn.cwd, "commit", "-q", "-m", "sneaked in");
        return reply.done(deliverOutputs());
      },
    },
    {
      kind: "stage",
      stage: "deliver",
      attempt: 2,
      reply: reply.done(
        deliverOutputs({
          keyFunctions: [
            { path: "greet.js", name: "farewell", why: "not in the file" },
          ],
        }),
      ),
    },
    ...DELIVERS,
  ],
});

describe("the description of a delivered pull request", BESIDE, () => {
  it("holds every section in order, with the ticket and the review", async () => {
    const s = await setup({ deliver: DELIVERS });
    const run = await cli(["run", "Add a greeting.", "--ticket", "OFS-13"], {
      ...s.opts,
    });
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    // The confirmation names the task's ticket key beside its id (decision 403).
    expect(run.out).toMatch(saysOf(taskId, "(ticket OFS-13) completed"));
    const body = bodyOf(s.gh);
    expect(headings(body)).toEqual([
      "## Summary",
      "## Approach",
      "### Key functions",
      "## Test plan",
      "## Review",
    ]);
    // The ticket line is the tracker's name and the key as a link, right after the summary.
    expect(body).toContain(
      "Jira: [OFS-13](https://example.atlassian.net/browse/OFS-13)",
    );
    // The branch pushed carries the key, so it is recognised on the forge (decision 404).
    const pushed = refsOf(s.remote).filter((r) =>
      r.startsWith("refs/heads/ofs/"),
    );
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toContain(`refs/heads/ofs/OFS-13-${taskId} `);
    // The key function was found in the delivered commit; the remote is a local path, so the
    // entry is its place as text and no link is built from a host nobody checked.
    expect(body).toContain("- greet.js:1 — greet: returns the greeting");
    // The test plan is the runtime's own record: this factory runs no check and has no proof plan.
    expect(body).toContain(
      "The runtime ran no check and proved no criterion on the delivered commit.",
    );
    // The review section is last and comes from the review stage's own result.
    expect(body).toContain("Verdict: approved, after 1 review(s).");
    expect(body).toContain("- low, greet.js:1: a name of its own would read");
    expect(body).toContain(`Written by the ofs runtime for task ${taskId}`);
    expect(body.endsWith(`\n\nofs-task: ${taskId}\n`)).toBe(true);
  });

  it("ends with the tag the factory names, and the task's id", async () => {
    const { s, run } = await withoutTicket();
    expect(run.err).toBe("");
    const body = bodyOf(s.gh);
    expect(body.endsWith(`\n\nacme-task: ${taskIdFrom(run.out)}\n`)).toBe(true);
    expect(body).not.toContain("ofs-task:");
  });

  it("shows a key with no tracker as text, and leaves the review out", async () => {
    const s = await setup({
      deliver: DELIVERS,
      tracker: false,
      reviewSection: false,
    });
    const run = await cli(["run", "Add a greeting.", "--ticket", "OFS-13"], {
      ...s.opts,
    });
    expect(run.err).toBe("");
    const body = bodyOf(s.gh);
    expect(body).toContain("Ticket: OFS-13");
    expect(body).not.toContain("](");
    expect(headings(body)).not.toContain("## Review");
  });

  it("has no ticket line for a task without a key", async () => {
    const { s, run } = await withoutTicket();
    expect(run.err).toBe("");
    expect(bodyOf(s.gh)).not.toContain("Jira:");
  });

  // The factory writes no instructions for the outputs: the runtime says what each one is for.
  it("is asked for by the runtime's own section of the stage's prompt", async () => {
    const { s, run } = await withoutTicket();
    const taskId = taskIdFrom(run.out);
    const prompt = promptOf(s.home, s.factory, taskId, "deliver");
    for (const part of [
      "**summary**",
      "**approach**",
      "**keyFunctions**",
      "a few short points",
      "no retelling of the diff file by file",
      "built by the runtime from its own log",
    ])
      expect(prompt).toContain(part);
  });
});

describe("a ticket key the pattern refuses", BESIDE, () => {
  it("is a usage error before the task exists", async () => {
    const s = await setup({ deliver: DELIVERS });
    const run = await cli(
      ["run", "Add a greeting.", "--ticket", "../secrets"],
      s.opts,
    );
    expect(run.code).toBe(2);
    expect(run.err).toContain("is not a ticket key");
    expect(run.err).toContain("at most 64 characters");
    // No task was created and nothing was pushed or opened.
    const tasks = await cli(["tasks", "--json"], s.opts);
    expect(tasks.out.trim()).toBe("[]");
    expect(s.gh.calls()).toEqual([]);
    expect(refsOf(s.remote).filter((r) => r.startsWith("refs/heads/"))).toEqual(
      refsOf(s.remote).filter((r) => r.startsWith("refs/heads/main ")),
    );
  });
});

describe("an output the runtime does not accept", BESIDE, () => {
  it("names a key function the delivered commit does not hold and asks again", async () => {
    const { s, run } = await refusedTwice();
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const events = logOf(s.home, s.factory, taskId);
    const failed = present(
      events.find((e) => e.type === "deliver.failed"),
      "deliver.failed",
    );
    expect(failed.type === "deliver.failed" && failed.payload).toMatchObject({
      cause: "bad-key-functions",
    });
    const reason =
      failed.type === "deliver.failed" ? failed.payload.reason : "";
    expect(reason).toContain('"farewell" in "greet.js"');
    expect(reason).toContain("whole word");
    // A later attempt was accepted, and only then was anything pushed.
    expect(events.filter((e) => e.type === "deliver.pushed")).toHaveLength(1);
    expect(bodyOf(s.gh)).toContain("- greet.js:1 — greet: returns");
  });

  it("rejects an approach over the limit and asks again", async () => {
    const s = await setup({
      deliver: [
        {
          kind: "stage",
          stage: "deliver",
          attempt: 1,
          reply: reply.done(deliverOutputs({ approach: "x".repeat(1501) })),
        },
        ...DELIVERS,
      ],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const rejected = logOf(s.home, s.factory, taskId).filter(
      (e) => e.type === "output.rejected",
    );
    expect(rejected).toHaveLength(1);
    expect(
      rejected[0]?.type === "output.rejected" && rejected[0].payload.reason,
    ).toContain("approach");
  });
});

describe("a delivering stage's turn that changes files", BESIDE, () => {
  it("is undone and rejected, and the commit pushed is the one the review saw", async () => {
    const { s, run } = await refusedTwice();
    const taskId = taskIdFrom(run.out);
    expect(run.err).toBe("");
    expect(run.out).toContain("completed");
    const events = logOf(s.home, s.factory, taskId);
    const undone = present(
      events.find((e) => e.type === "turn.changes_undone"),
      "turn.changes_undone",
    );
    expect(
      undone.type === "turn.changes_undone" && undone.payload,
    ).toMatchObject({ kind: "stage", deliver: true, review: false });
    const rejected = present(
      events.find((e) => e.type === "output.rejected"),
      "output.rejected",
    );
    const reason =
      rejected.type === "output.rejected" ? rejected.payload.reason : "";
    expect(reason).toContain("sneak.js");
    expect(reason).toContain("the commit that is pushed is the one the review");
    // What was pushed is the commit the review saw: the implementer's, with no sneaked file.
    const pushed = present(
      events.find((e) => e.type === "deliver.pushed"),
      "deliver.pushed",
    );
    const commit =
      pushed.type === "deliver.pushed" ? pushed.payload.commit : "";
    const committed = events.filter((e) => e.type === "workspace.committed");
    expect(committed).toHaveLength(1);
    expect(
      committed[0]?.type === "workspace.committed" &&
        committed[0].payload.commit,
    ).toBe(commit);
    expect(git(s.checkout, "show", "--name-only", "--format=", commit)).toBe(
      "greet.js",
    );
  });
});
