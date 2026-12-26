/**
 * What a delivery does when it is not the first happy one (docs/delivery.md): a stage visited
 * again updates the same pull request, a process that died mid-delivery opens no second one, a
 * remote that moved refuses the push, and a missing or signed-out `gh` says what to do. A fake
 * `gh` and a local bare repository stand in for GitHub; nothing reaches the network.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newEvent, type OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import {
  makeDeliveryRepos,
  makeRemote,
  otherClone,
  refsOf,
  setupGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  noPrThen,
  NO_OPEN_PR,
  openPr,
  type GhReply,
} from "../helpers/fake-gh.js";
import { putOn } from "../helpers/repo-again.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const FACTORY = "deliver-cases";
const PR_URL = "https://github.com/example/demo-app/pull/11";
/** What the forge's answer carries in front of its host in one test. */
const SECRET = "x-access-token:SECRET@";

const RULES: FakeRule[] = [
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
    stage: "deliver",
    reply: reply.done({
      title: "Add the greeting",
      summary: "Adds greet().",
      approach: "Start at greet.js; nothing else calls it yet.",
      keyFunctions: [
        { path: "greet.js", name: "greet", why: "the greeting itself" },
      ],
    }),
  },
  {
    kind: "stage",
    stage: "verify",
    visit: 1,
    reply: reply.done({ status: "again" }),
  },
  {
    kind: "stage",
    stage: "verify",
    reply: reply.done({ status: "done" }),
  },
];

interface SetupOptions {
  replies: readonly GhReply[];
  /** `false`: no `gh` anywhere on the PATH of the runtime's commands. */
  ghFound?: boolean;
  /** `verify` sends the task back to `deliver` once (the default). */
  draft?: boolean;
  /** The forge the factory's repository declares (default: none). */
  forge?: string;
  /** `x-ofs.maxAttempts` of the delivering stage: how often a test needs a refusal repeated. */
  maxAttempts?: number;
  /**
   * The URL of the checkout's `origin` instead of the local bare remote. A delivery that
   * refuses the remote never reaches it, so no test touches the network.
   */
  origin?: string;
}

/** What the remote holds before anybody works. */
const SEED = { "README.md": "# demo app\n" };

async function setup(options: SetupOptions) {
  const home = temp("home");
  const spec: Parameters<typeof writeDeliverFactory>[1] = { name: FACTORY };
  if (options.draft === true) spec.draft = true;
  if (options.forge !== undefined) spec.forge = options.forge;
  if (options.maxAttempts !== undefined) spec.maxAttempts = options.maxAttempts;
  // Such a remote is not asked for the branch a factory declares either.
  if (options.origin !== undefined) spec.noBase = true;
  const factory = writeDeliverFactory(join(temp("factory"), FACTORY), spec);
  const remoteDir = temp("remote");
  const checkoutDir = temp("checkout");
  const { remote, checkout } =
    options.origin === undefined
      ? makeDeliveryRepos(remoteDir, checkoutDir, SEED)
      : {
          remote: makeRemote(remoteDir, SEED),
          checkout: makeRepo(join(checkoutDir, "demo-app"), options.origin),
        };
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const ghOptions =
    options.ghFound === false ? { found: false } : { found: true };
  const gh = setupGh(temp("gh"), home, options.replies, ghOptions);
  const drivers = fakeDrivers(RULES);
  return {
    home,
    factory,
    registered,
    remote,
    checkout,
    gh,
    drivers,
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

/** The headings of the description a `gh` call was given, in order. */
function sectionsOf(args: readonly string[]): string[] {
  const body = readFileSync(
    present(args[args.indexOf("--body-file") + 1], "the body file"),
    "utf8",
  );
  return [...body.matchAll(/^#+ .*$/gm)].map((m) => m[0]);
}

/** What `make` made when the first test asked for it, for tests that only read it. */
function once<T extends Awaited<ReturnType<typeof setup>>, R>(
  make: () => Promise<{ s: T } & R>,
): () => Promise<{ s: T } & R> {
  let made: Promise<{ s: T } & R> | undefined;
  return async () => {
    made ??= make();
    const { registered } = (await made).s;
    expect(registered.code, registered.out + registered.err).toBe(0);
    return made;
  };
}

/** A task that delivers twice, on a pull request it opens as a draft. */
const deliveredTwice = once(async () => {
  const s = await setup({
    draft: true,
    replies: [
      ...noPrThen(11, PR_URL, true),
      createsPr(PR_URL),
      editsPr(PR_URL),
    ],
  });
  return { s, run: await cli(["run", "Add a greeting."], s.opts) };
});

/** A task whose process died mid-delivery, with a pull request that is open, run to its end. */
const crashed = once(async () => {
  const s = await setup({
    replies: [
      openPr(11, `https://${SECRET}github.com/example/demo-app/pull/11`),
      editsPr(PR_URL),
      createsPr(PR_URL),
    ],
  });
  const queued = await cli(["run", "Add a greeting.", "--detach"], s.opts);
  const taskId = taskIdFrom(queued.out);
  // The state a process that died between the `deliver.started` and the step leaves behind:
  // the branch may be pushed and the pull request may exist, and the log says only that a
  // delivery started.
  store(s.home, s.factory, (st) =>
    st.append(
      taskId,
      [
        newEvent("deliver.started", {
          visit: 1,
          attempt: 1,
          repository: "example/demo-app",
          remote: "origin",
          branch: `ofs/${taskId}`,
          base: "main",
        }),
      ],
      { runId: rootRunId(taskId), stage: "deliver" },
    ),
  );
  return { s, taskId, run: await cli(["resume", taskId], s.opts) };
});

describe("a delivery that is not the first", BESIDE, () => {
  it("updates the same pull request when the stage is visited again", async () => {
    const { s, run } = await deliveredTwice();
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));

    // One create for two visits of the delivering stage; the second one edited.
    const subcommands = s.gh.calls().map((c) => c.args.slice(0, 2).join(" "));
    expect(subcommands).toEqual(["pr list", "pr create", "pr list", "pr edit"]);
    const edit = present(s.gh.calls()[3], "the gh pr edit call").args;
    expect(edit[2]).toBe("11");
    expect(edit).toContain("--body-file");
    // The description has the same form at creation and at the update.
    const create = present(s.gh.calls()[1], "the gh pr create call").args;
    expect(sectionsOf(edit)).toEqual(sectionsOf(create));
    expect(sectionsOf(edit)).toEqual([
      "## Summary",
      "## Approach",
      "### Key functions",
      "## Test plan",
    ]);

    const events = logOf(s.home, s.factory, taskId);
    const delivered = events.filter((e) => e.type === "deliver.pull_request");
    expect(
      delivered.map((e) =>
        e.type === "deliver.pull_request" ? e.payload.action : "",
      ),
    ).toEqual(["opened", "updated"]);
    expect(events.filter((e) => e.type === "deliver.pushed")).toHaveLength(2);
    // The second push was a no-op for the remote, and no other ref moved.
    expect(
      refsOf(s.remote).filter((r) => r.startsWith("refs/heads/")),
    ).toHaveLength(2);
  });

  // Whichever `gh` command a URL comes from, nothing the runtime records carries a credential.
  it("keeps a credential out of the URL gh pr list answered with", async () => {
    const { s, run, taskId } = await crashed();
    expect(run.err).toBe("");
    const events = logOf(s.home, s.factory, taskId);
    const delivered = present(
      events.find((e) => e.type === "deliver.pull_request"),
      "deliver.pull_request",
    );
    expect(
      delivered.type === "deliver.pull_request" && delivered.payload.url,
    ).toBe(PR_URL);
    expect(JSON.stringify(events)).not.toContain("SECRET");
    // The task's records are built from that event, so they hold it too.
    const show = await cli(["show", taskId], s.opts);
    expect(show.out).toContain(PR_URL);
    expect(show.out).not.toContain("SECRET");
  });

  it("opens the pull request as a draft when the stage asks for one", async () => {
    const { s, run } = await deliveredTwice();
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(present(s.gh.calls()[1], "the create call").args).toContain(
      "--draft",
    );
    const events = logOf(s.home, s.factory, taskId);
    const drafts = events
      .filter((e) => e.type === "deliver.pull_request")
      .map((e) => (e.type === "deliver.pull_request" ? e.payload.draft : null));
    // The update keeps the draft state the pull request has; it never changes it.
    expect(drafts).toEqual([true, true]);
  });

  it("opens no second pull request after a crash mid-delivery", async () => {
    const { s, run, taskId } = await crashed();
    expect(run.err).toBe("");
    expect(run.out).toContain("completed");

    expect(s.gh.calls().map((c) => c.args[1])).not.toContain("create");
    const events = logOf(s.home, s.factory, taskId);
    const started = events.filter((e) => e.type === "deliver.started");
    // The log shows both: the delivery that has no end, and the one that was done again. The
    // third is the second visit of the stage, whose delivery follows one that ended.
    expect(started).toHaveLength(3);
    expect(
      started.map((e) =>
        e.type === "deliver.started" ? (e.payload.again ?? false) : null,
      ),
    ).toEqual([false, true, false]);
  });
});

describe("a delivery that cannot be finished", BESIDE, () => {
  it("fails the attempt and names the branch when the remote moved", async () => {
    const s = await setup({ replies: [NO_OPEN_PR, createsPr(PR_URL)] });
    const queued = await cli(["run", "Add a greeting.", "--detach"], s.opts);
    const taskId = taskIdFrom(queued.out);
    // Somebody else pushed to the task's branch before the delivery.
    const other = otherClone(temp("other"), s.remote, SEED, {
      "other.txt": "from somebody else\n",
    });
    putOn(s.remote, other, `ofs/${taskId}`);
    const before = refsOf(s.remote);
    const run = await cli(["resume", taskId], s.opts);
    expect(run.out + run.err).toContain("the remote moved");
    expect(run.out + run.err).toContain(`ofs/${taskId}`);
    expect(run.out + run.err).toContain("failed");
    // Nothing was forced: the remote still holds the other person's commit.
    expect(refsOf(s.remote)).toEqual(before);
    // No pull request was opened for a branch that was not pushed.
    expect(s.gh.calls()).toEqual([]);
    const events = logOf(s.home, s.factory, taskId);
    const failed = present(
      events.find((e) => e.type === "deliver.failed"),
      "deliver.failed",
    );
    expect(failed.type === "deliver.failed" && failed.payload.cause).toBe(
      "remote-moved",
    );
    // The commit that stopped it is on the record, noticed by the runtime.
    const noticed = events.flatMap((e) =>
      e.type === "task.intervened" ? [e.payload] : [],
    );
    expect(noticed).toMatchObject([
      { kind: "push", by: "runtime", noticed: { in: "remote", commits: 1 } },
    ]);
  });

  // The owner and the name alone are not the repository: the same path exists on every forge.
  it("refuses a remote that is the same path on another forge", async () => {
    const s = await setup({
      replies: [NO_OPEN_PR, createsPr(PR_URL)],
      maxAttempts: 1,
      forge: "github",
      origin: "https://gitlab.com/example/demo-app.git",
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    const text = run.out + run.err;
    expect(text).toContain("gitlab.com/example/demo-app");
    expect(text).toContain("github:example/demo-app");
    expect(text).toContain("the repository the task was prepared for");
    // Nothing was pushed and no pull request was opened: the remote is refused first.
    expect(s.gh.calls()).toEqual([]);
    const taskId = taskIdFrom(run.out);
    const events = logOf(s.home, s.factory, taskId);
    expect(events.some((e) => e.type === "deliver.started")).toBe(false);
    const failed = present(
      events.find((e) => e.type === "deliver.failed"),
      "deliver.failed",
    );
    expect(failed.type === "deliver.failed" && failed.payload.cause).toBe(
      "no-remote",
    );
  });

  it("refuses to start a task when gh is missing, before a turn is paid for", async () => {
    const s = await setup({ replies: [], ghFound: false });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.code).not.toBe(0);
    expect(run.out + run.err).toContain("GitHub CLI (gh) is not on the PATH");
    expect(run.out + run.err).toContain("gh auth login");
    // No task exists and no agent was asked anything.
    expect(s.drivers.calls()).toEqual([]);
    expect((await cli(["tasks"], s.opts)).out).not.toMatch(/t-[0-9a-z]/);
  });

  it("says what to do when gh went missing after the task started", async () => {
    const s = await setup({ replies: [], maxAttempts: 1 });
    const queued = await cli(["run", "Add a greeting.", "--detach"], s.opts);
    const taskId = taskIdFrom(queued.out);
    const without = setupGh(temp("gh"), s.home, [], { found: false });
    await cli(["start", "--drain"], { ...s.opts, env: without.env });
    const events = logOf(s.home, s.factory, taskId);
    const failed = present(
      events.find((e) => e.type === "deliver.failed"),
      "deliver.failed",
    );
    expect(failed.type === "deliver.failed" && failed.payload.cause).toBe(
      "gh-missing",
    );
    expect(
      failed.type === "deliver.failed" ? failed.payload.reason : "",
    ).toContain("gh auth login");
    // Nothing was pushed: the runtime looks for its tools before it touches the remote.
    expect(
      refsOf(s.remote).filter((r) => r.startsWith("refs/heads/")),
    ).toHaveLength(1);
  });

  it("says what to do when gh is not signed in", async () => {
    const s = await setup({
      maxAttempts: 1,
      replies: [
        {
          match: ["pr", "list"],
          stderr:
            "error connecting to api.github.com: You are not logged in. Run gh auth login.\n",
          exitCode: 4,
        },
      ],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    const text = run.out + run.err;
    expect(text).toContain("sign gh in");
    expect(text).toContain("gh auth login");
    const taskId = taskIdFrom(run.out);
    const events = logOf(s.home, s.factory, taskId);
    const failed = present(
      events.find((e) => e.type === "deliver.failed"),
      "deliver.failed",
    );
    expect(failed.type === "deliver.failed" && failed.payload.cause).toBe(
      "not-signed-in",
    );
    // The push happens before `gh`, so the branch is on the remote and the work is not lost.
    expect(
      refsOf(s.remote).filter((r) => r.startsWith(`refs/heads/ofs/${taskId} `)),
    ).toHaveLength(1);
  });
});
