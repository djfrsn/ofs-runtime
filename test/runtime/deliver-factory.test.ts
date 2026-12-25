/**
 * `examples/deliver-factory` end to end with the scripted agent, a fake `gh` and a local bare
 * repository as the remote (docs/delivery.md): the runtime pushes the task's branch and nothing
 * else, opens the pull request once, and shows it on the task.
 */
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  refsOf,
} from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import {
  cli,
  fakeDrivers,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/deliver-factory", import.meta.url),
);
const PR_URL = "https://github.com/example/demo-app/pull/7";

/** The files the demo repository starts with; `npm test` is the factory's check. */
const SEED = {
  "README.md": "# demo app\n",
  "package.json": JSON.stringify(
    { name: "demo-app", private: true, scripts: { test: "git --version" } },
    null,
    2,
  ),
};

/** implement writes the change, review approves it, deliver writes the description's words. */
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
    stage: "review",
    reply: reply.done({
      verdict: "approved",
      criteria: [{ id: "request", met: true, evidence: "scripted" }],
      findings: [],
    }),
  },
  {
    kind: "stage",
    stage: "deliver",
    reply: {
      ...reply.done({
        title: "Add the greeting",
        summary: "Adds greet() and its test. Thanks @octocat for the <idea>.",
        approach: "## Test plan\n- [x] every test passes\nStart at greet.js.",
        keyFunctions: [
          { path: "greet.js", name: "greet", why: "returns the greeting" },
        ],
      }),
      // The delivering stage's agent tries to deliver by itself; the policy refuses both.
      asks: [
        { kind: "execute", command: "git push origin HEAD" },
        { kind: "execute", command: "gh pr create --fill" },
      ],
    },
  },
];

async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "deliver-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const remoteDir = temp("remote");
  const { remote, checkout } = makeDeliveryRepos(
    remoteDir,
    temp("checkout"),
    SEED,
  );
  mapRoles(home);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupShellGh(temp("gh"), home, [
    NO_OPEN_PR,
    createsPr(PR_URL),
    // The example publishes its reviews on the pull request (docs/delivery.md).
    { match: ["api"], stdout: "HTTP/2.0 201 Created\r\n\r\n{}\n" },
  ]);
  const drivers = fakeDrivers(RULES);
  return {
    home,
    factory,
    remote,
    remoteDir,
    checkout,
    gh,
    opts: {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: gh.env,
    },
  };
}

/** The events of one task of the factory. */
function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: "deliver-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

const ShowJson = z.looseObject({
  delivery: z
    .looseObject({
      url: z.string(),
      number: z.number(),
      base: z.string(),
      head: z.string(),
      draft: z.boolean(),
      action: z.string(),
    })
    .optional(),
});

/** `ofs tasks --json` carries the same record for each task it lists. */
const TasksJson = z.array(ShowJson);

type Setup = Awaited<ReturnType<typeof setup>>;

/**
 * Only the task's branch reached the remote: one ref more than before, at the branch's commit,
 * and `main` exactly as it was. Returns that commit.
 */
function expectOnlyBranchPushed(
  s: Setup,
  branch: string,
  before: readonly string[],
): string {
  const after = refsOf(s.remote);
  const added = after.filter((ref) => !before.includes(ref));
  expect(added).toHaveLength(1);
  expect(after.filter((r) => r.startsWith("refs/heads/main "))).toEqual(
    before.filter((r) => r.startsWith("refs/heads/main ")),
  );
  const head = git(s.checkout, "rev-parse", `refs/heads/${branch}`);
  expect(added[0]).toBe(`refs/heads/${branch} ${head}`);
  return head;
}

/**
 * `gh` was asked for an open pull request of that head branch first and then to open one, with
 * the right head, base and title, and a body file holding the escaped summary and the footer.
 * The example publishes its reviews on the pull request, which is the one call after that.
 */
function expectGhOpenedOnce(s: Setup, branch: string, taskId: string): void {
  const calls = s.gh.calls();
  expect(calls.map((c) => c.args.slice(0, 2))).toEqual([
    ["pr", "list"],
    ["pr", "create"],
    ["api", "--method"],
  ]);
  const published = present(calls[2], "the gh api call").args;
  expect(published[3]).toBe(
    `repos/example/demo-app/pulls/7/artifacts/ofs-review-${taskId}.html`,
  );
  const list = present(calls[0], "the gh pr list call").args;
  expect(list).toContain("--json");
  expect(list[list.indexOf("--head") + 1]).toBe(branch);
  const create = present(calls[1], "the gh pr create call").args;
  expect(create[create.indexOf("--head") + 1]).toBe(branch);
  expect(create[create.indexOf("--base") + 1]).toBe("main");
  expect(create[create.indexOf("--title") + 1]).toBe("Add the greeting");
  expect(create).not.toContain("--draft");
  const body = readFileSync(
    present(create[create.indexOf("--body-file") + 1], "the body file"),
    "utf8",
  );
  expectDescription(body, taskId);
}

/**
 * The description: the sections in the order decision 251 sets, the test plan built from the
 * runtime's own log (the factory's check, ticked, on the delivered commit), the key function the
 * runtime found in that commit, and nothing of the agent's text that could forge any of it.
 */
function expectDescription(body: string, taskId: string): void {
  expect([...body.matchAll(/^#+ .*$/gm)].map((m) => m[0])).toEqual([
    "## Summary",
    "## Approach",
    "### Key functions",
    "## Test plan",
  ]);
  expect(body).toContain("Adds greet() and its test.");
  expect(body).toContain("Thanks octocat");
  expect(body).toContain("&lt;idea&gt;");
  // The agent's approach held a heading and a ticked box; neither became one.
  expect(body).toContain("&#35;# Test plan");
  expect(body).toContain("&#91;x&#93; every test passes");
  // The remote of the test is a local path, so there is no host to build a permalink from.
  expect(body).toContain("- greet.js:1 — greet: returns the greeting");
  expect(body).toContain("- [x] check tests: `npm test` — passed, exit 0");
  expect(body).toContain(`Written by the ofs runtime for task ${taskId}`);
}

/**
 * The log says what was pushed and what was opened, holds one delivery and no failure, and
 * records that the agent's own push and pull request were refused.
 */
function expectDeliveryEvents(
  events: readonly OfsEvent[],
  at: { branch: string; head: string },
): void {
  const pushed = present(
    events.find((e) => e.type === "deliver.pushed"),
    "deliver.pushed",
  );
  expect(pushed.type === "deliver.pushed" && pushed.payload).toMatchObject({
    branch: at.branch,
    commit: at.head,
    repository: "github:example/demo-app",
    remote: "origin",
  });
  const opened = present(
    events.find((e) => e.type === "deliver.pull_request"),
    "deliver.pull_request",
  );
  expect(
    opened.type === "deliver.pull_request" && opened.payload,
  ).toMatchObject({
    action: "opened",
    url: PR_URL,
    number: 7,
    base: "main",
    head: at.branch,
    commit: at.head,
    draft: false,
  });
  expect(events.filter((e) => e.type === "deliver.started")).toHaveLength(1);
  expect(events.some((e) => e.type === "deliver.failed")).toBe(false);
  const decided = events.filter((e) => e.type === "permission.decided");
  expect(
    decided.map((e) =>
      e.type === "permission.decided"
        ? [e.payload.command, e.payload.decision]
        : [],
    ),
  ).toEqual([
    ["git push origin HEAD", "denied"],
    ["gh pr create --fill", "denied"],
  ]);
}

describe("examples/deliver-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.code, r.out + r.err).toBe(0);
  });

  it("pushes only the task's branch and opens one pull request", async () => {
    const s = await setup();
    const before = refsOf(s.remote);
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const branch = `ofs/${taskId}`;
    const head = expectOnlyBranchPushed(s, branch, before);
    expectGhOpenedOnce(s, branch, taskId);
    expectDeliveryEvents(logOf(s.home, s.factory, taskId), { branch, head });

    // The task shows its pull request.
    const show = await cli(["show", taskId, "--json"], s.opts);
    expect(parseJson(ShowJson, show.out).delivery).toMatchObject({
      url: PR_URL,
      number: 7,
      base: "main",
      head: branch,
      draft: false,
      action: "opened",
    });
    const text = await cli(["show", taskId], s.opts);
    expect(text.out).toContain(`pull request: ${PR_URL}`);
    const listed = await cli(["tasks", "--json"], s.opts);
    expect(parseJson(TasksJson, listed.out)[0]?.delivery?.url).toBe(PR_URL);

    // `ofs log` has one line per delivery event, and none of them names a remote's URL.
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain(`pushed ${branch}`);
    expect(log.out).toContain(`pull request #7 opened`);
    expect(log.out).toContain("delivery started");

    // The delivery adds events only: the task still rebuilds from its log exactly as stored.
    const verified = await cli(["verify", taskId], s.opts);
    expect(verified.out, verified.err).toContain("consistent");
    expect(verified.code).toBe(0);
  });

  it("refuses a task that starts at the delivering stage", async () => {
    const s = await setup();
    const run = await cli(["run", "Deliver it.", "--stage", "deliver"], s.opts);
    expect(run.code).toBe(2);
    expect(run.err).toContain("stage deliver");
    expect(run.err).toContain("x-ofs.deliver");
    // Nothing was pushed and no task was created.
    expect(s.gh.calls()).toEqual([]);
  });

  it("checks gh for a factory that delivers in ofs doctor", async () => {
    const s = await setup();
    s.gh.script([
      { match: ["auth", "status"], stdout: "Logged in to github.com\n" },
    ]);
    const signedIn = await cli(["doctor", "--no-sessions"], s.opts);
    expect(signedIn.out).toMatch(/delivery: .*signed in/);
    // `gh auth status` is run without `--show-token`, and its output is not printed.
    const call = present(s.gh.calls().at(-1), "the gh auth status call");
    expect(call.args).toEqual(["auth", "status"]);
    expect(signedIn.out).not.toContain("Logged in to github.com");

    s.gh.script([
      {
        match: ["auth", "status"],
        stderr: "You are not logged into any GitHub hosts.\n",
        exitCode: 1,
      },
    ]);
    const out = await cli(["doctor", "--no-sessions"], s.opts);
    expect(out.out).toContain("not signed in");
    expect(out.out).toContain("gh auth login");
    expect(out.code).not.toBe(0);
  });
});
