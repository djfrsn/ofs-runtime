/**
 * The `default branch checks` line of `ofs doctor` (docs/cli.md): green, red, no forge, a forge
 * that fails, `--offline`, and that none of it holds up a task. The forge is the fake `gh` the
 * landing's and the delivery's tests use, so nothing reaches the network.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BESIDE } from "../helpers/beside.js";
import { passFakeGh } from "../helpers/delivery.js";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  parseJson,
  useTemp,
  writeFactory,
} from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

const SIGNED_IN: GhReply = { match: ["auth", "status"], stdout: "ok\n" };
const SIGNED_OUT: GhReply = {
  match: ["auth", "status"],
  stderr: "You are not logged into any GitHub hosts.\n",
  exitCode: 1,
};
const FAILS: GhReply = {
  match: ["api", "graphql"],
  stderr: "gh: HTTP 502: Bad Gateway\n",
  exitCode: 1,
};
const HEAD = "github.com/example/demo-app main at abc1234";

/** `minutes` ago and a few seconds, so a slow machine still prints that minute. */
function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000 - 2_000).toISOString();
}

/** A check run as the forge lists it; `conclusion` is null while it runs. */
function run(
  name: string,
  conclusion: string | null,
  completedAt: string | null = conclusion === null ? null : ago(5),
  workflow = "CI",
  event = "push",
): JsonObject {
  return {
    __typename: "CheckRun",
    name,
    conclusion,
    completedAt,
    checkSuite: {
      workflowRun: { event, workflow: { name: workflow } },
    },
  };
}

/** The forge's answer for a default branch `main` whose head has these checks. */
function head(state: string, nodes: JsonObject[], more = false): GhReply {
  const target = {
    oid: `abc1234${"0".repeat(33)}`,
    // `more`: the head has more checks than the forge listed.
    statusCheckRollup: {
      state,
      contexts: { pageInfo: { hasNextPage: more }, nodes },
    },
  };
  return {
    match: ["api", "graphql"],
    stdout: JSON.stringify({
      data: { repository: { defaultBranchRef: { name: "main", target } } },
    }),
  };
}

const RED = head("FAILURE", [
  run("test", "FAILURE", ago(93)),
  run("lint", "SUCCESS"),
]);

/** A registered factory whose repository's checkout has a remote on a forge. */
async function register() {
  const home = temp("home");
  const checkout = makeRepo(
    join(temp("checkout"), "demo-app"),
    "https://github.com/example/demo-app.git",
  );
  const factory = writeFactory(temp("factory"), {
    name: "branch-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  passFakeGh(home, fakeGh(temp("gh"), []));
  return { home, checkout, registered };
}

/** One such factory for every test that only asks the doctor, which changes nothing there. */
let forDoctor: ReturnType<typeof register> | undefined;

/** The factory, `own` or the one the doctor's tests share, and a fake `gh` of the test's own. */
async function setup(
  replies: GhReply[],
  options: { found?: boolean; own?: boolean } = {},
) {
  const made = options.own === true ? register() : (forDoctor ??= register());
  const { home, checkout, registered } = await made;
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = fakeGh(temp("gh"), replies, options);
  const opts = {
    home,
    cwd: checkout,
    env: gh.env,
    driverFactory: fakeDrivers().factory,
  };
  return { gh, opts };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const reportSchema = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

/**
 * The line, which the text and `--json` must agree on, and that it did not fail the command: the
 * exit code is 1 only when some other check of this machine failed (an agent not installed).
 */
async function doctorLine(s: Setup, ...flags: string[]) {
  const args = ["doctor", "--no-sessions", ...flags];
  const [text, json] = await Promise.all([
    cli(args, s.opts),
    cli([...args, "--json"], s.opts),
  ]);
  const { checks } = parseJson(reportSchema, json.out);
  const lines = checks.filter((c) => c.check === "default branch checks");
  expect(lines).toHaveLength(1);
  const [found] = lines;
  if (found === undefined) throw new Error("no default branch checks line");
  expect(text.out).toContain(
    `${found.status.padEnd(4)}  default branch checks: ${found.detail}\n`,
  );
  const failed = checks.some((c) => c.status === "fail");
  expect([text.code, json.code]).toEqual(failed ? [1, 1] : [0, 0]);
  return found;
}

describe("ofs doctor: the default branch's checks", BESIDE, () => {
  it("is ok when the completed checks of the head passed", async () => {
    const s = await setup([
      SIGNED_IN,
      head("PENDING", [
        run("test", "SUCCESS"),
        run("docs", "SKIPPED"),
        run("slow", null),
        { __typename: "StatusContext", context: "preview", state: "PENDING" },
      ]),
    ]);
    expect(await doctorLine(s)).toEqual({
      status: "ok",
      check: "default branch checks",
      detail: `${HEAD}: 2 checks completed, none failed`,
    });
    // It asks the host of the checkout's remote for that remote's repository.
    const call = s.gh.calls().find((c) => c.args[0] === "api");
    expect(call?.args.slice(4)).toEqual([
      "--hostname",
      "github.com",
      "-f",
      "owner=example",
      "-f",
      "name=demo-app",
    ]);
  });

  it("warns with the failed checks and how long ago they failed", async () => {
    const s = await setup([
      SIGNED_IN,
      head("FAILURE", [
        run("test", "FAILURE", ago(93)),
        run("lint", "SUCCESS"),
        {
          __typename: "StatusContext",
          context: "deploy",
          state: "ERROR",
          createdAt: ago(180),
        },
      ]),
    ]);
    const found = await doctorLine(s);
    expect(found.status).toBe("warn");
    expect(found.detail).toBe(
      `${HEAD}: 2 checks failed: test (1 h 33 min ago), deploy (3 h 0 min ago)`,
    );
  });

  it("judges a check that ran again by its latest completed run", async () => {
    const s = await setup([
      SIGNED_IN,
      head("PENDING", [
        // Passed on a second run; the same job name in another workflow is another check.
        run("test", "SUCCESS", ago(10)),
        run("test", "FAILURE", ago(93)),
        run("test", "SUCCESS", ago(200), "Nightly"),
        // Failed, and a second run has not ended yet.
        run("lint", "FAILURE", ago(63)),
        run("lint", null),
      ]),
    ]);
    const found = await doctorLine(s);
    expect(found.status).toBe("warn");
    expect(found.detail).toBe(`${HEAD}: 1 check failed: lint (1 h 3 min ago)`);
  });

  it("is ok when a failed check passed on a later run, also while the forge's verdict is red", async () => {
    const s = await setup([
      SIGNED_IN,
      head("FAILURE", [
        run("test", "FAILURE", ago(93)),
        run("test", "SUCCESS", ago(10)),
      ]),
    ]);
    const found = await doctorLine(s);
    expect(found.status).toBe("ok");
    expect(found.detail).toBe(`${HEAD}: 1 check completed, none failed`);
  });

  it("warns by the forge's verdict when its list of checks was cut off", async () => {
    const s = await setup([
      SIGNED_IN,
      head("FAILURE", [run("test", "SUCCESS")], true),
    ]);
    const found = await doctorLine(s);
    expect(found.status).toBe("warn");
    expect(found.detail).toContain("the forge calls it failed; only the first");
  });

  it("is not checked, and no failure, without a gh or without a sign-in", async () => {
    const missing = await doctorLine(await setup([], { found: false }));
    expect(missing.status).toBe("ok");
    expect(missing.detail).toMatch(/^not checked: the GitHub CLI \(gh\)/);

    const s = await setup([SIGNED_OUT]);
    const signedOut = await doctorLine(s);
    expect(signedOut.status).toBe("ok");
    expect(signedOut.detail).toMatch(
      /^not checked: .*gh auth status failed for github\.com/,
    );
    expect(s.gh.calls().every((c) => c.args[0] === "auth")).toBe(true);
  });

  it("warns with the forge's error, or when its answer cannot be read", async () => {
    const s = await setup([SIGNED_IN, FAILS]);
    const found = await doctorLine(s);
    expect(found.status).toBe("warn");
    expect(found.detail).toBe(
      "github.com/example/demo-app: could not be read: gh: HTTP 502: Bad Gateway",
    );
    s.gh.script([SIGNED_IN, { match: ["api"], stdout: "<html>" }]);
    const unreadable = await doctorLine(s);
    expect(unreadable.status).toBe("warn");
    expect(unreadable.detail).toContain("could not be read: gh answered with");
  });

  it("is not checked with --offline, and no gh is started", async () => {
    const s = await setup([SIGNED_IN, RED]);
    const found = await doctorLine(s, "--offline");
    expect(found.status).toBe("ok");
    expect(found.detail).toBe(
      "not checked (--offline): it asks the host: gh api graphql",
    );
    expect(s.gh.calls()).toEqual([]);
  });

  it.each([
    ["red", [SIGNED_IN, RED], true],
    ["unavailable", [], false],
    ["failing", [SIGNED_IN, FAILS], true],
  ])("does not hold up a task when they are %s", async (_, replies, found) => {
    const s = await setup(replies, { found, own: true });
    await doctorLine(s);
    const before = s.gh.calls().length;
    const started = await cli(["run", "make the change"], s.opts);
    // The task ran its first stage and waits at the factory's own gate.
    expect(started.out + started.err).toMatch(/ofs answer g-/);
    // Starting it asked the forge nothing.
    expect(s.gh.calls()).toHaveLength(before);
  });
});

describe("ofs doctor: a commit that landed directly", BESIDE, () => {
  it("does not count the runs of a pull request, which a direct landing starts on the commit it lands", async () => {
    const s = await setup([
      SIGNED_IN,
      head("FAILURE", [
        run("linux", "CANCELLED", ago(4), "CI", "pull_request"),
        run("test", "FAILURE", ago(4), "CI", "pull_request"),
        run("test", "SUCCESS", ago(1)),
        run("nightly", "SUCCESS", ago(1), "Nightly", "schedule"),
      ]),
    ]);
    const found = await doctorLine(s);
    expect(found.status).toBe("ok");
    expect(found.detail).toBe(`${HEAD}: 2 checks completed, none failed`);
  });
});
