/**
 * The `delivery` line of `ofs doctor` for a `gh` that is signed in (docs/cli.md): whether it can do
 * on a pull request what a delivery does, tried with calls that change nothing. The forge is the
 * fake `gh`; the errors are the ones the real `gh` 2.46.0 and GitHub gave.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BESIDE } from "../helpers/beside.js";
import { setupGh, writeDeliverFactory } from "../helpers/delivery.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { declareIdentity } from "../helpers/identity.js";
import { messageAndFix } from "../../src/ui/server/doctor-text.js";
import {
  cli,
  makeRepo,
  parseJson,
  present,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp("file");

const REPOSITORY = "github.com/example/demo-app";
const SIGNED_IN: GhReply = { match: ["auth", "status"], stdout: "ok\n" };
const ONE_PR: GhReply = { match: ["pr", "list"], stdout: '[{"number":42}]\n' };
const NO_PR: GhReply = { match: ["pr", "list"], stdout: "[]\n" };
const VIEWS: GhReply = { match: ["pr", "view"], stdout: "title:\tSecret\n" };
const CLASSIC: GhReply = {
  match: ["pr", "view"],
  stderr:
    "GraphQL: Projects (classic) is being deprecated in favor of the new Projects experience, see: https://github.blog/changelog/2024-05-23-sunset-notice-projects-classic/. (repository.pullRequest.projectCards)\n",
  exitCode: 1,
};
const UNREADABLE: GhReply = {
  match: ["pr", "list"],
  stderr: "GraphQL: Could not resolve to a Repository (repository)\n",
  exitCode: 1,
};

const version = (text: string): GhReply => ({
  match: ["version"],
  stdout: `gh version ${text} (2025-12-13)\nhttps://github.com/cli/cli/releases\n`,
});

interface Setup {
  /** The factory declares no delivery. */
  noDelivery?: boolean;
  /** There is no `gh` on the PATH. */
  noGh?: boolean;
  /** The remote of the checkout. */
  remote?: string;
  /** The identity the delivery acts as. */
  as?: string;
}

/** A registered factory whose checkout has a remote on a forge, and a fake `gh`. */
async function setup(replies: GhReply[], options: Setup = {}) {
  const home = temp("home");
  const checkout = makeRepo(
    join(temp("checkout"), "demo-app"),
    options.remote ?? `https://${REPOSITORY}.git`,
  );
  const dir = join(temp("factory"), "gh-factory");
  const spec: Parameters<typeof writeDeliverFactory>[1] = {
    name: "gh-factory",
  };
  if (options.as !== undefined) spec.as = options.as;
  const factory =
    options.noDelivery === true
      ? writeFactory(dir, {
          name: "gh-factory",
          repositories: [{ owner: "example", name: "demo-app" }],
        })
      : writeDeliverFactory(dir, spec);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  if (options.as !== undefined)
    declareIdentity(home, options.as, { source: "env", name: "NOT_SET" });
  const gh = setupGh(temp("gh"), home, replies, {
    found: options.noGh !== true,
  });
  return { gh, opts: { home, cwd: checkout, env: gh.env } };
}

const reportSchema = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

/** The delivery line of one run, every line that failed, and what `gh` was asked. */
async function doctor(s: Awaited<ReturnType<typeof setup>>, flag?: string) {
  const flags = flag === undefined ? [] : [flag];
  const run = await cli(
    ["doctor", "--no-sessions", "--json", ...flags],
    s.opts,
  );
  const { checks } = parseJson(reportSchema, run.out);
  return {
    code: run.code,
    out: run.out,
    line: checks.find(({ check }) => check.endsWith(" delivery")),
    failed: checks.filter(({ status }) => status === "fail"),
    // The default branch's checks ask the forge as well, with calls of their own.
    asked: s.gh
      .calls()
      .map(({ args }) => args)
      .filter(([command]) => command !== "api" && command !== "auth"),
  };
}

describe("ofs doctor: gh on a pull request", BESIDE, () => {
  it("fails for a gh that cannot look one up as a delivery does, and says what to do", async () => {
    const { code, line } = await doctor(
      await setup([SIGNED_IN, ONE_PR, CLASSIC]),
    );
    expect(code).toBe(1);
    const { status, detail } = present(line, "the delivery line");
    expect(status).toBe("fail");
    expect(detail).toContain(`gh pr view 42 failed for ${REPOSITORY}`);
    expect(detail).toContain("Projects (classic) is being deprecated");
    // The control room splits the line: what is wrong, and what to do.
    const said = messageAndFix("fail", detail);
    expect(said.message).toMatch(/a task would fail at its delivery$/);
    expect(said.fix).toMatch(/^install it from cli\.github\.com, 2\.73\.0/);
  });

  it("fails for a gh that cannot list them", async () => {
    const { line } = await doctor(await setup([SIGNED_IN, UNREADABLE]));
    expect(line).toMatchObject({
      status: "fail",
      detail: expect.stringMatching(
        /gh pr list failed .*Could not resolve.*would fail at its delivery; run: gh auth login --hostname github\.com/,
      ),
    });
  });

  it("is ok for one that can, with reads alone and nothing of the pull request printed", async () => {
    const found = await doctor(await setup([SIGNED_IN, ONE_PR, VIEWS]));
    expect(found.failed).toEqual([]);
    expect(found.line).toMatchObject({
      status: "ok",
      detail: expect.stringContaining(
        `signed in for github.com; it can read a pull request (#42 of ${REPOSITORY})`,
      ),
    });
    expect(found.out).not.toContain("Secret");
    const at = ["--repo", REPOSITORY];
    expect(found.asked).toEqual([
      [
        "pr",
        "list",
        ...at,
        "--state",
        "all",
        "--limit",
        "1",
        "--json",
        "number",
      ],
      ["pr", "view", "42", ...at],
    ]);
  });

  it.each([
    ["2.46.0", "fail", "gh 2.46.0 is older than 2.73.0"],
    ["2.72.0", "fail", "a task would fail at its delivery; install it from"],
    ["2.73.0", "ok", `not tried on a pull request: ${REPOSITORY} has none yet`],
    ["3.0.1", "ok", "gh 3.0.1 is not older than 2.73.0"],
  ])(
    "goes by the version where there is no pull request yet: %s",
    async (text, status, says) => {
      const { line } = await doctor(
        await setup([SIGNED_IN, NO_PR, version(text)]),
      );
      expect(line).toMatchObject({
        status,
        detail: expect.stringContaining(says),
      });
    },
  );

  it("judges no version on another host, which may still have classic projects", async () => {
    const { line, asked } = await doctor(
      await setup([SIGNED_IN, NO_PR, version("2.46.0")], {
        remote: "https://forge.example.com/example/demo-app.git",
      }),
    );
    expect(line).toMatchObject({
      status: "ok",
      detail: expect.stringMatching(
        /not tried on a pull request: .* none yet$/,
      ),
    });
    expect(asked.map(([command]) => command)).toEqual(["pr"]);
  });

  // Neither says anything about a delivery: it reads no checks, and it has a token of its own.
  it("takes a refused permission, or a sign-in no delivery uses, for no failure of gh", async () => {
    const refused: GhReply = {
      match: ["pr", "view"],
      stderr: "GraphQL: Resource not accessible by personal access token\n",
      exitCode: 1,
    };
    const token = await doctor(
      await setup([SIGNED_IN, ONE_PR, refused, version("2.101.0")]),
    );
    expect(token.line).toMatchObject({
      status: "ok",
      detail: expect.stringContaining("may not read all of #42"),
    });
    const other = await doctor(
      await setup([SIGNED_IN, UNREADABLE, version("2.101.0")], { as: "bot" }),
    );
    expect(other.line).toMatchObject({
      status: "ok",
      detail: expect.stringContaining("a delivery acts as another identity"),
    });
  });

  it("asks nothing for a factory that does not deliver: an old or missing gh is no problem", async () => {
    const old = await doctor(
      await setup([SIGNED_IN, ONE_PR, CLASSIC], { noDelivery: true }),
    );
    const none = await doctor(
      await setup([], { noDelivery: true, noGh: true }),
    );
    for (const { line, failed, asked } of [old, none]) {
      expect(line).toBeUndefined();
      expect(failed).toEqual([]);
      expect(asked).toEqual([]);
    }
  });

  it("starts no gh with --offline, and says so", async () => {
    const s = await setup([SIGNED_IN, ONE_PR, CLASSIC]);
    const { line } = await doctor(s, "--offline");
    expect(line).toMatchObject({
      status: "ok",
      detail:
        "not checked (--offline): it asks the host: gh auth status, gh pr list, gh pr view",
    });
    expect(s.gh.calls()).toEqual([]);
  });
});
