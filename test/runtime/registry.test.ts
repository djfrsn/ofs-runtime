/**
 * Eval (g): the machine config round trip, remote URL parsing, checkout keys, factory selection
 * and its errors, register/unregister/checkout through the CLI.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  configPath,
  defaultConfig,
  MachineConfigError,
  readConfig,
  writeConfig,
} from "../../src/registry/config.js";
import { selectFactory } from "../../src/registry/registry.js";
import {
  checkoutFor,
  parseCheckoutKey,
  parseRemoteUrl,
  remoteMatches,
} from "../../src/registry/remote.js";
import {
  cli,
  makeRepo,
  useTemp,
  writeFactory,
  parseJson,
  present,
} from "./helpers.js";

const temp = useTemp();

describe("machine config", () => {
  it("reads the default when there is no file", () => {
    const home = temp("home");
    expect(readConfig({ OFS_HOME: home })).toMatchObject({
      factories: [],
      checkouts: {},
      defaultHarness: "claude-code",
      sources: [],
      limits: { parallelRuns: 2, factories: {} },
      commands: { env: { pass: [] } },
      acknowledgeLocalRunners: false,
      mcp: { autoStart: true },
      gateNotes: { staleMinutes: 30 },
      triggers: { keepDays: 30, keepPolls: 50 },
    });
  });

  it("round-trips every field and writes atomically (no temp file left)", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    const config = defaultConfig();
    config.factories.push({
      id: "demo-0a1b2c3d",
      name: "demo",
      path: join(home, "factories-src", "demo"),
    });
    config.checkouts["acme-test/widget"] = join(home, "src", "widget");
    config.checkouts["gitlab:acme-test/group/tool"] = join(home, "src", "tool");
    config.adapters = {
      "example-agent": { command: "example-agent", args: ["--acp"] },
      "claude-code": { stripEnv: false },
    };
    config.defaultHarness = "codex";
    config.sources = [{ git: "acme-test/components", ref: "main" }];
    Object.assign(config.limits, { parallelRuns: 3, factories: { demo: 1 } });
    config.permissions = {
      mode: "extend",
      rules: [{ action: "deny", commands: ["\\bnpm\\s+publish\\b"] }],
    };
    config.acknowledgeLocalRunners = true;
    config.gateNotes = { staleMinutes: 45 };
    config.triggers = { keepDays: 7, keepPolls: 20 };
    // Token prices: a corrected model and one adapter's own name for it (docs/config.md).
    config.prices = {
      models: {
        "gpt-6.1-sol": { input: 2, cachedInput: 0.1, output: 10 },
      },
      aliases: { "claude-code": { haiku: "claude-haiku-4-5" } },
    };
    writeConfig(config, env);
    expect({ ...readConfig(env), harness: config.harness }).toEqual(config);
    const text = readFileSync(configPath(env), "utf8");
    expect(text.startsWith("# ofs-runtime machine config.")).toBe(true);
    // Writing again yields the same file.
    writeConfig(readConfig(env), env);
    expect(readFileSync(configPath(env), "utf8")).toBe(text);
  });

  it("rejects an invalid file with every problem listed", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    writeFileSync(
      configPath(env),
      [
        "factories:",
        "  - { id: Bad Id, name: x, path: relative/path }",
        "checkouts:",
        "  not a key: /abs",
        "limits: { parallelRuns: 0 }",
        "triggers: { keepDays: 0, keepPolls: 2.5 }",
        "surprise: 1",
        "",
      ].join("\n"),
    );
    let message = "";
    try {
      readConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(MachineConfigError);
      if (error instanceof Error) message = error.message;
    }
    expect(message).toContain("factories.0.id");
    expect(message).toContain("factories.0.path: must be an absolute path");
    expect(message).toContain("checkouts.not a key");
    expect(message).toContain("limits.parallelRuns");
    expect(message).toMatch(/triggers\.keepDays[^]*triggers\.keepPolls/);
    expect(message).toContain("surprise");
  });

  it("rejects a bad permissions override and a bad adapter override", () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    writeFileSync(
      configPath(env),
      'permissions:\n  rules:\n    - { action: deny, commands: ["(unclosed"] }\nadapters:\n  newone: { args: [x] }\n',
    );
    expect(() => readConfig(env)).toThrow(
      /invalid regular expression[\s\S]*|adapters/,
    );
  });

  it("is reported as a configuration error (exit 2) by commands", async () => {
    const home = temp("home");
    writeFileSync(configPath({ OFS_HOME: home }), "limits: [1]\n");
    const r = await cli(["list"], { home });
    expect(r.code).toBe(2);
    expect(r.err).toContain("config.yaml is invalid");
  });
});

describe("remote URLs", () => {
  it.each([
    [
      "https://github.com/acme-test/widget.git",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "https://github.com/acme-test/widget",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "https://user:secret@github.com/acme-test/widget.git/",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "http://git.example.test:8080/acme-test/widget.git",
      "git.example.test",
      "git.example.test",
      "acme-test",
      "widget",
    ],
    [
      "git@github.com:acme-test/widget.git",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "github.com:acme-test/widget",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "ssh://git@github.com/acme-test/widget.git",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "ssh://git@ssh.github.com:443/acme-test/widget.git",
      "ssh.github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "git://github.com/acme-test/widget.git",
      "github.com",
      "github",
      "acme-test",
      "widget",
    ],
    [
      "https://gitlab.com/acme-test/group/sub/tool.git",
      "gitlab.com",
      "gitlab",
      "acme-test/group/sub",
      "tool",
    ],
    [
      "git@gitlab.com:acme-test/group/tool.git",
      "gitlab.com",
      "gitlab",
      "acme-test/group",
      "tool",
    ],
    [
      "https://bitbucket.org/acme-test/widget.git",
      "bitbucket.org",
      "bitbucket",
      "acme-test",
      "widget",
    ],
    [
      "https://WWW.GitHub.com/Acme-Test/Widget",
      "github.com",
      "github",
      "Acme-Test",
      "Widget",
    ],
  ])("%s", (url, host, forge, owner, name) => {
    expect(parseRemoteUrl(url)).toEqual({ host, forge, owner, name });
  });

  it.each([
    "/srv/git/widget.git",
    "./widget",
    "file:///srv/git/acme/widget.git",
    "C:\\repos\\widget",
    "https://github.com/only-owner",
    "",
  ])("%s is not a forge repository", (url) => {
    expect(parseRemoteUrl(url)).toBeUndefined();
  });

  it("matches repositories by owner and name, and by forge when declared", () => {
    const remote = parseRemoteUrl("git@github.com:Acme-Test/Widget.git");
    if (!remote) throw new Error("unparsed");
    expect(remoteMatches({ owner: "acme-test", name: "widget" }, remote)).toBe(
      true,
    );
    expect(
      remoteMatches(
        { owner: "acme-test", name: "widget", codeForge: "github" },
        remote,
      ),
    ).toBe(true);
    expect(
      remoteMatches(
        { owner: "acme-test", name: "widget", codeForge: "gitlab" },
        remote,
      ),
    ).toBe(false);
    expect(remoteMatches({ owner: "acme-test", name: "other" }, remote)).toBe(
      false,
    );
  });

  it("parses checkout keys and finds the checkout of a repository", () => {
    expect(parseCheckoutKey("acme-test/widget")).toEqual({
      owner: "acme-test",
      name: "widget",
    });
    expect(parseCheckoutKey("gitlab:acme-test/group/tool")).toEqual({
      forge: "gitlab",
      owner: "acme-test/group",
      name: "tool",
    });
    expect(parseCheckoutKey("widget")).toBeUndefined();
    expect(parseCheckoutKey("a b/c")).toBeUndefined();
    const checkouts = {
      "acme-test/widget": "/plain",
      "gitlab:acme-test/widget": "/on-gitlab",
    };
    expect(
      checkoutFor(checkouts, {
        owner: "acme-test",
        name: "widget",
        codeForge: "gitlab",
      }),
    ).toBe("/on-gitlab");
    expect(
      checkoutFor(checkouts, {
        owner: "acme-test",
        name: "widget",
        codeForge: "github",
      }),
    ).toBe("/plain");
    expect(checkoutFor(checkouts, { owner: "Acme-Test", name: "Widget" })).toBe(
      "/plain",
    );
    expect(
      checkoutFor(
        { "github:acme-test/widget": "/gh" },
        { owner: "acme-test", name: "widget" },
      ),
    ).toBe("/gh");
    expect(
      checkoutFor(checkouts, { owner: "acme-test", name: "other" }),
    ).toBeUndefined();
  });
});

describe("factory selection", () => {
  async function setup() {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    const first = writeFactory(temp("first"), {
      name: "first-factory",
      repositories: [{ owner: "acme-test", name: "shared" }],
    });
    const second = writeFactory(temp("second"), {
      name: "second-factory",
      repositories: [
        { owner: "acme-test", name: "shared" },
        { owner: "acme-test", name: "solo" },
      ],
    });
    expect((await cli(["register", first], { home })).code).toBe(0);
    expect((await cli(["register", second], { home })).code).toBe(0);
    return { home, env, first, second };
  }

  it("selects by --factory name, id or path, and by the directory of a factory", async () => {
    const { home, env, first, second } = await setup();
    const [a, b] = readConfig(env).factories;
    expect((await selectFactory({ factory: "first-factory", env })).id).toBe(
      a?.id,
    );
    const secondId = present(b?.id, "the second factory's id");
    expect((await selectFactory({ factory: secondId, env })).name).toBe(
      "second-factory",
    );
    expect((await selectFactory({ factory: second, env })).name).toBe(
      "second-factory",
    );
    expect(
      (await selectFactory({ cwd: join(first, "workers", "foreman"), env }))
        .name,
    ).toBe("first-factory");
    expect(home).not.toBe("");
  });

  it("selects by the git remote of the current checkout", async () => {
    const { env } = await setup();
    const solo = makeRepo(
      join(temp("solo"), "solo"),
      "https://github.com/acme-test/solo.git",
    );
    expect((await selectFactory({ cwd: solo, env })).name).toBe(
      "second-factory",
    );
  });

  it("explains what to do when nothing or several factories match", async () => {
    const { home, env } = await setup();
    const shared = makeRepo(
      join(temp("shared"), "shared"),
      "git@github.com:acme-test/shared.git",
    );
    await expect(selectFactory({ cwd: shared, env })).rejects.toThrow(
      /several registered factories drive github.com\/acme-test\/shared; pass --factory <name \| id \| path>\.\nRegistered factories:\n {2}first-factory \(first-factory-[0-9a-f]{8}\) at .*\n {2}second-factory/,
    );
    const stranger = makeRepo(
      join(temp("stranger"), "stranger"),
      "https://github.com/acme-test/stranger.git",
    );
    await expect(selectFactory({ cwd: stranger, env })).rejects.toThrow(
      /no registered factory drives github.com\/acme-test\/stranger/,
    );
    const plain = temp("plain");
    await expect(selectFactory({ cwd: plain, env })).rejects.toThrow(
      /neither inside a registered factory nor in a git checkout/,
    );
    await expect(selectFactory({ factory: "ghost", env })).rejects.toThrow(
      /no registered factory matches "ghost"/,
    );

    // Through the CLI: a usage error with the candidates.
    const r = await cli(["run", "x"], { home, cwd: shared });
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      "several registered factories drive github.com/acme-test/shared",
    );
  });

  it("never prints a credential that a remote URL carries", async () => {
    const { home } = await setup();
    const repo = makeRepo(
      join(temp("cred"), "cred"),
      "https://user:hunter2-not-real@github.com/acme-test/cred.git",
    );
    const r = await cli(["run", "x"], { home, cwd: repo });
    expect(r.code).toBe(2);
    expect(r.err).toContain("github.com/acme-test/cred");
    expect(r.err).not.toContain("hunter2");
    const mapped = await cli(["checkout", "acme-test/other", repo], { home });
    expect(mapped.out).toContain(
      "no remote of the checkout is acme-test/other",
    );
    expect(mapped.out).not.toContain("hunter2");
  });
});

describe("register, unregister, checkout", () => {
  it("refuses an invalid factory with its diagnostics (exit 2)", async () => {
    const home = temp("home");
    const dir = writeFactory(temp("bad"), {
      name: "bad-factory",
      repositories: [],
    });
    writeFileSync(
      join(dir, "workers", "foreman", "worker.md"),
      "---\nworkerRole: custom\n---\nNo foreman.\n",
    );
    const r = await cli(["register", dir], { home });
    expect(r.code).toBe(2);
    expect(r.err).toContain("is not valid");
    expect(r.err).toContain("workers/no-foreman");
    expect(readConfig({ OFS_HOME: home }).factories).toEqual([]);
  });

  it("registers once per path, unregisters, and keeps the state", async () => {
    const home = temp("home");
    const dir = writeFactory(temp("again"), {
      name: "again-factory",
      repositories: [],
    });
    expect((await cli(["register", dir], { home })).out).toMatch(
      /^registered again-factory/,
    );
    expect((await cli(["register", dir], { home })).out).toMatch(
      /^updated again-factory/,
    );
    expect(readConfig({ OFS_HOME: home }).factories).toHaveLength(1);
    const json = parseJson(
      z.array(z.looseObject({ name: z.string(), path: z.string() })),
      (await cli(["list", "--json"], { home })).out,
    );
    expect(json.map((f) => [f.name, f.path])).toEqual([["again-factory", dir]]);
    const un = await cli(["unregister", "again-factory"], { home });
    expect(un.code).toBe(0);
    expect(un.out).toContain("its state stays");
    expect((await cli(["unregister", "again-factory"], { home })).code).toBe(2);
  });

  it("refuses a checkout that is not a git work tree, and a bad key", async () => {
    const home = temp("home");
    const plain = temp("plain");
    const r = await cli(["checkout", "acme-test/widget", plain], { home });
    expect(r.code).toBe(2);
    expect(r.err).toContain("is not a git work tree");
    expect((await cli(["checkout", "widget", plain], { home })).err).toContain(
      "is not a repository",
    );
    expect(
      (await cli(["register", plain, "--checkout", "nope"], { home })).code,
    ).toBe(2);
  });

  it("asks for the forge when the repository exists on several forges", async () => {
    const home = temp("home");
    const dir = temp("forges");
    writeFactory(dir, { name: "forges-factory", repositories: [] });
    const yaml = readFileSync(join(dir, "factory.yaml"), "utf8").replace(
      "repositories: []",
      "codeForges: [github, gitlab]\nrepositories:\n  - { owner: acme-test, name: dual, codeForge: github }\n  - { owner: acme-test, name: dual, codeForge: gitlab, deferred: true }",
    );
    writeFileSync(join(dir, "factory.yaml"), yaml);
    expect((await cli(["register", dir], { home })).code).toBe(0);
    const repo = makeRepo(
      join(temp("dual"), "dual"),
      "git@github.com:acme-test/dual.git",
    );
    const ambiguous = await cli(["checkout", "acme-test/dual", repo], { home });
    expect(ambiguous.code).toBe(2);
    expect(ambiguous.err).toContain(
      "github:acme-test/dual or gitlab:acme-test/dual",
    );
    const ok = await cli(["checkout", "github:acme-test/dual", repo], { home });
    expect(ok.code).toBe(0);
    expect(ok.out).toBe(`github:acme-test/dual -> ${repo}\n`);
  });
});
