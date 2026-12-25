/**
 * The checks of `ofs doctor` in `GET /api/doctor`: the same as the command's, without a folder or
 * a credential, few enough to send, and made again when the config changed. What `?probe=1` adds
 * is in `doctor-probes.test.ts` and `doctor-probes-gh.test.ts`.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { messageAndFix } from "../../src/ui/server/doctor-text.js";
import {
  cli,
  gitIn,
  makeRepo,
  parseJson,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { edit, homeLike, machine, serveHome } from "./doctor-home.js";

const temp = useTemp();
const forFile = useTemp("file");

/** One machine for the file: a test that changes its config does so in a copy of the home. */
let shared: Awaited<ReturnType<typeof machine>>;
beforeAll(async () => {
  shared = await machine(forFile);
});

/** What `ofs doctor --json` prints of its checks. */
const Printed = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

describe("the checks of GET /api/doctor", () => {
  it("are those of ofs doctor --offline, each with its state, one line and the fix", async () => {
    const { home, dir } = shared;
    const { ask } = await serveHome(home);
    const { answer, check, body } = await ask();
    const printed = parseJson(
      Printed,
      (await cli(["doctor", "--offline", "--json"], { home })).out,
    );
    expect(answer.checks.map(({ name, state }) => [name, state])).toEqual(
      printed.checks.map((one) => [one.check, one.status]),
    );
    expect(new Set(answer.checks.map(({ state }) => state))).toEqual(
      new Set(["ok", "warn", "fail"]),
    );
    const id = (name: string) =>
      present(
        answer.factories.find((factory) => factory.name === name),
        name,
      ).id;
    expect(check("home").message).toBe("$OFS_HOME (from OFS_HOME)");
    expect(
      check(`factory good (${id("good")}) repository acme-test/web`),
    ).toMatchObject({
      state: "ok",
      message: "its checkout is a git work tree",
    });
    expect(
      check(`factory unmapped (${id("unmapped")}) repository acme-test/api`),
    ).toMatchObject({
      state: "fail",
      message: "no checkout",
      fix: "map it with: ofs checkout acme-test/api <dir>",
    });
    expect(check(`factory gone (${id("gone")})`)).toMatchObject({
      state: "fail",
      message: "the factory folder is gone: <path>",
    });
    expect(check("adapter absent")).toMatchObject({
      state: "warn",
      message: "<path> not found on PATH (no registered factory uses it)",
    });
    for (const { message, fix = "" } of answer.checks)
      expect(message + fix).not.toContain("\n");
    // What the machine is set up as is still there beside them.
    expect(answer).toMatchObject({ config: "ok", probed: false });
    expect(answer.factories).toHaveLength(3);
    expect(answer.roles.length).toBeGreaterThan(0);
    expect(body).not.toContain(dir);
  });

  it("says that a config cannot be used, and how to learn why", async () => {
    const { dir } = shared;
    const home = homeLike(shared, temp);
    writeFileSync(join(home, "config.yaml"), `factories: [\n  at: ${dir}\n`);
    const { ask } = await serveHome(home);
    const { answer, check, body } = await ask();
    expect(answer.config).toBe("invalid");
    expect(check("config")).toEqual({
      name: "config",
      state: "fail",
      message: "the machine config cannot be used",
      fix: "run: ofs doctor",
    });
    expect(body).not.toContain(dir);
  });

  it("warn of a branch whose commit is not copied yet, and copy nothing", async () => {
    const home = temp("home");
    const repo = makeRepo(
      join(temp("repo"), "web"),
      "git@github.com:acme-test/web.git",
    );
    const at = writeFactory(join(repo, "factory"), {
      name: "branched",
      repositories: [],
    });
    gitIn(repo, "add", ".");
    gitIn(repo, "commit", "--quiet", "-m", "factory");
    expect((await cli(["register", at], { home })).code).toBe(0);
    edit(home, (config) => {
      for (const entry of config.factories) entry.source = { branch: "main" };
    });
    const before = readdirSync(home, { recursive: true });
    const { ask } = await serveHome(home);
    const { answer } = await ask();
    const found = answer.checks.find(({ name }) => name.includes("branched"));
    expect(found).toMatchObject({
      state: "warn",
      fix: "they are copied when a task is created on it or by: ofs register <path>",
    });
    expect(readdirSync(home, { recursive: true })).toEqual(before);
  });
});

describe("how long the checks of GET /api/doctor are kept", () => {
  it("makes them again when the machine config changed", async () => {
    const home = homeLike(shared, temp);
    const { ask } = await serveHome(home);
    expect((await ask()).check("config").message).toContain("factories: 3");
    edit(home, (config) => void config.factories.pop());
    expect((await ask()).check("config").message).toContain("factories: 2");
  });
});

describe("the size of GET /api/doctor", () => {
  it("is bounded: what fails is kept before what is well, and what is left out is counted", async () => {
    const home = temp("home");
    const config = defaultConfig();
    const long = "x".repeat(5_000);
    config.factories = Array.from({ length: 1_000 }, (_, at) => ({
      id: `f-${at}`,
      name: `${at}-${long}`,
      path: join(home, "gone", String(at)),
    }));
    writeConfig(config, { OFS_HOME: home });
    const { ask } = await serveHome(home);
    const { body, answer } = await ask();
    expect(answer.checks).toHaveLength(200);
    expect(answer.checks.every(({ state }) => state === "fail")).toBe(true);
    expect(answer.factories).toHaveLength(200);
    // 800 factories, and 800 failures with the checks that did not fail.
    expect(answer.leftOut).toBeGreaterThan(1_600);
    expect(body.length).toBeLessThan(400_000);
  });
});

describe("the fix of a check", () => {
  it.each([
    [
      "gh is not signed in for github.com; run: gh auth login --hostname github.com",
      "gh is not signed in for github.com",
      "run: gh auth login --hostname github.com",
    ],
    [
      "the GitHub CLI (gh) is not on the PATH; install it from cli.github.com",
      "the GitHub CLI (gh) is not on the PATH",
      "install it from cli.github.com",
    ],
    [
      "it is not in a git repository; change it with: ofs register <path> --branch <name> (or --worktree for the working tree)",
      "it is not in a git repository",
      "change it with: ofs register <path> --branch <name> (or --worktree for the working tree)",
    ],
    [
      "source x: this machine declares no identity named x; add it under identities in $OFS_HOME/config.yaml",
      "source x: this machine declares no identity named x",
      "add it under identities in $OFS_HOME/config.yaml",
    ],
    ["v22.1.0 (needs 24 or later)", "v22.1.0", "needs 24 or later"],
    [
      "adapter entry script is missing (reinstall ofs-runtime) (no registered factory uses it)",
      "adapter entry script is missing (no registered factory uses it)",
      "reinstall ofs-runtime",
    ],
    [
      "Agent `a` is not signed in. Sign in to that agent yourself\n  one signed-in agent is enough, and codex is installed here",
      "Agent `a` is not signed in",
      "Sign in to that agent yourself; one signed-in agent is enough, and codex is installed here",
    ],
  ])("is what the line says to do: %s", (detail, message, fix) => {
    expect(messageAndFix("fail", detail)).toEqual({ message, fix });
  });

  it("is absent where the doctor names none, and the lines under a check join its message", () => {
    expect(
      messageAndFix("fail", "cannot run\n  a error b\n  c warn d"),
    ).toEqual({ message: "cannot run; a error b; c warn d" });
  });
});
