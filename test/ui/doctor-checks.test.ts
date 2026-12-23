/**
 * The checks of `ofs doctor` in `GET /api/doctor`: the same as the command's, without a folder or
 * a credential, few enough to send, kept for a short time, and with the sign-in probes only for
 * `?probe=1`. The agents are the scripted ACP agent of `test/harness/fixtures/mock-agent.ts` and a
 * small program that refuses with an error of its own; `gh` is the fake one.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  defaultConfig,
  readConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import { doctorAnswer } from "../../src/ui/server/api/doctor-types.js";
import { cleaner, messageAndFix } from "../../src/ui/server/doctor-text.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { ghCalls, setupIdentity } from "../helpers/identity.js";
import {
  cli,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const SECRET = "tok_of_the_agent_3f9a1c2e8b07d4aa";
const KEY = "value-of-a-key-in-the-env-file";

/** Answers the first request with an error that quotes a file with a space in its path and a key. */
const REFUSES = `process.stdin.once("data", (data) => {
  const { id } = JSON.parse(String(data).split("\\n")[0]);
  const message = "cannot use " + process.env.AGENT_SETTING + " from " + process.argv[1];
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message } }) + "\\n");
});
`;

const stops: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
});

/** A server over `home` whose clock the test moves. */
async function serveHome(home: string, extra: NodeJS.ProcessEnv = {}) {
  const clock = { now: Date.parse("2026-12-23T12:00:00Z") };
  const now = () => clock.now;
  const read = new ReadHome({
    env: personEnv({ ...extra, OFS_HOME: home }),
    now,
  });
  const server = await startUiServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
  });
  stops.push(async () => {
    await server.close();
    read.close();
  });
  const ask = async (query = "") => {
    const reply = await http(server.port, `/api/doctor${query}`);
    expect(reply.status, reply.body).toBe(200);
    const answer = doctorAnswer.parse(JSON.parse(reply.body));
    const check = (name: string) =>
      present(
        answer.checks.find((one) => one.name === name),
        `the check ${name} in ${reply.body}`,
      );
    return { body: reply.body, answer, check };
  };
  return { port: server.port, clock, ask };
}

function edit(home: string, change: (config: MachineConfig) => void): void {
  const config = readConfig({ OFS_HOME: home });
  change(config);
  writeConfig(config, { OFS_HOME: home });
}

/** A machine with checks of every state, in folders whose names hold a space. */
async function machine() {
  const dir = join(temp("machine"), "of a person");
  const home = join(dir, "state home");
  const sessions = join(dir, "sessions");
  for (const folder of [home, sessions]) mkdirSync(folder, { recursive: true });
  const refuses = join(dir, "refuses.mjs");
  writeFileSync(refuses, REFUSES);
  const config = defaultConfig();
  config.defaultHarness = "mock";
  const can = { capabilities: { modelSelection: true } };
  config.adapters = {
    mock: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { MOCK_STATE_DIR: sessions },
      capabilities: { modelSelection: true, permissionRequests: true },
    },
    refuses: {
      ...can,
      command: process.execPath,
      args: [refuses],
      env: { AGENT_SETTING: SECRET },
    },
    absent: { ...can, command: join(dir, "bin", "absent-agent") },
  };
  config.roles = { reviewer: { adapter: "refuses", model: "some-model" } };
  writeConfig(config, { OFS_HOME: home });
  writeFileSync(join(home, ".env"), `SOME_API_KEY=${KEY}\n`);
  const repo = makeRepo(
    join(dir, "a checkout"),
    "git@github.com:acme-test/web.git",
  );
  const register = async (
    name: string,
    repositories: Parameters<typeof writeFactory>[1]["repositories"],
  ) => {
    const at = writeFactory(join(dir, "factories", name), {
      name,
      repositories,
    });
    const run = await cli(["register", at], { home });
    expect(run.code, run.out + run.err).toBe(0);
    return at;
  };
  await register("good", [{ owner: "acme-test", name: "web" }]);
  await register("unmapped", [{ owner: "acme-test", name: "api" }]);
  rmSync(await register("gone", []), { recursive: true });
  edit(home, (c) => void (c.checkouts = { "acme-test/web": repo }));
  return { dir, home, sessions };
}

/** What `ofs doctor --json` prints of its checks. */
const Printed = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

describe("the checks of GET /api/doctor", () => {
  it("are those of ofs doctor --offline, each with its state, one line and the fix", async () => {
    const { home, dir } = await machine();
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
    const { home, dir } = await machine();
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

describe("the probes of GET /api/doctor", () => {
  it("open a session with each agent only for ?probe=1, and neither answer stands in for the other", async () => {
    const { home, sessions } = await machine();
    const { ask } = await serveHome(home);
    const plain = await ask();
    expect(plain.check("sign-in").message).toBe("not checked (no ?probe=1)");
    await ask("?probe=0");
    expect(readdirSync(sessions)).toEqual([]);

    const probed = await ask("?probe=1");
    expect(probed.answer.probed).toBe(true);
    expect(probed.check("sign-in mock")).toMatchObject({
      state: "ok",
      message: "signed in and usable (2 models offered)",
    });
    expect(probed.check("sign-in refuses").state).toBe("warn");
    expect(readdirSync(sessions)).toHaveLength(1);
    expect((await ask()).answer).toMatchObject({
      probed: false,
      checks: plain.answer.checks,
    });
  });

  it("run gh and the program that prints a token only for ?probe=1", async () => {
    const ran = join(temp("bin"), "it-ran.txt");
    const program = join(temp("bin"), "print-token.cjs");
    writeFileSync(
      program,
      `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "ran");process.stdout.write("printed-token");`,
    );
    const s = await setupIdentity(temp, {
      name: "read-identity",
      as: "vault",
      declare: { source: "command", run: [process.execPath, program] },
    });
    s.gh.script([{ match: ["auth", "status"], exitCode: 1 }]);
    // No real agent is probed: the only one a worker would use is the scripted one.
    edit(s.home, (config) => {
      config.defaultHarness = "mock";
      config.adapters = {
        mock: {
          command: process.execPath,
          args: [MOCK_AGENT],
          env: { MOCK_STATE_DIR: temp("state") },
          capabilities: { modelSelection: true, permissionRequests: true },
        },
      };
      config.roles = Object.fromEntries(
        ["implementer", "reviewer", "foreman"].map((role) => [
          role,
          { adapter: "mock", model: "mock-small" },
        ]),
      );
    });
    const { ask } = await serveHome(s.home, s.opts.env);
    const plain = await ask();
    const ends = (answer: typeof plain.answer, end: string) =>
      present(
        answer.checks.find(({ name }) => name.endsWith(end)),
        `${end} in ${plain.body}`,
      );
    expect(ends(plain.answer, " delivery").message).toBe(
      "not checked (no ?probe=1): it asks the host: gh auth status",
    );
    expect(ends(plain.answer, " identity vault").message).toContain(
      "was not run (no ?probe=1)",
    );
    expect(ghCalls(s.gh.calls())).toEqual([]);
    expect(existsSync(ran)).toBe(false);

    const probed = await ask("?probe=1");
    expect(ends(probed.answer, " delivery")).toMatchObject({
      state: "fail",
      fix: "run: gh auth login",
    });
    expect(ends(probed.answer, " identity vault").state).toBe("ok");
    expect(existsSync(ran)).toBe(true);
    expect(probed.body).not.toContain("printed-token");
  });

  it("are refused to the page of another site, which starts no agent", async () => {
    const { home, sessions } = await machine();
    const { port } = await serveHome(home);
    const from = (site: string, path: string) =>
      http(port, path, { headers: { "Sec-Fetch-Site": site } });
    expect((await from("cross-site", "/api/doctor?probe=1")).status).toBe(403);
    expect(readdirSync(sessions)).toEqual([]);
    expect((await from("cross-site", "/api/doctor")).status).toBe(200);
    expect((await from("same-origin", "/api/doctor?probe=1")).status).toBe(200);
  });
});

describe("how long the checks of GET /api/doctor are kept", () => {
  it("makes them once for requests close together, and again after the time is over", async () => {
    const { home, sessions } = await machine();
    const { ask, clock } = await serveHome(home);
    const [first, beside] = await Promise.all([
      ask("?probe=1"),
      ask("?probe=1"),
    ]);
    clock.now += 29_000;
    const later = await ask("?probe=1");
    expect(readdirSync(sessions)).toHaveLength(1);
    for (const one of [beside, later])
      expect(one.answer.checkedAt).toBe(first.answer.checkedAt);
    // The rest of the answer is of now.
    expect(later.answer.now).not.toBe(first.answer.now);
    clock.now += 2_000;
    expect((await ask("?probe=1")).answer.checkedAt).not.toBe(
      first.answer.checkedAt,
    );
    expect(readdirSync(sessions)).toHaveLength(2);
  });

  it("makes them again when the machine config changed", async () => {
    const { home } = await machine();
    const { ask } = await serveHome(home);
    expect((await ask()).check("config").message).toContain("factories: 3");
    edit(home, (config) => void config.factories.pop());
    expect((await ask()).check("config").message).toContain("factories: 2");
  });
});

describe("what the checks of GET /api/doctor do not hold", () => {
  it("name no folder and no credential, though the doctor's lines and an agent's error do", async () => {
    const { home, dir } = await machine();
    const { ask } = await serveHome(home);
    const command = await cli(["doctor"], { home });
    // What must not be there is in what the command prints.
    expect(command.out).toContain(dir);
    expect(command.out).toContain(SECRET);
    expect(readFileSync(join(home, ".env"), "utf8")).toContain(KEY);
    for (const query of ["", "?probe=1"]) {
      const { body, answer } = await ask(query);
      for (const hidden of [dir, "of a person", SECRET, KEY])
        expect(body, query).not.toContain(hidden);
      for (const { name, message, fix = "" } of answer.checks)
        for (const text of [name, message, fix])
          expect(text).not.toMatch(
            /(?:^|[\s'"=(])(?:\/[A-Za-z_.]|~[\\/]|[A-Za-z]:[\\/])/,
          );
    }
    const refused = (await ask("?probe=1")).check("sign-in refuses");
    expect(refused.message).toContain("cannot use <credential> from <path>");
  });

  it("are cleared of what is a credential by its name or its shape, and of paths by theirs", () => {
    const config = defaultConfig();
    config.identities = { bot: { source: "env", name: "BOT_LOGIN" } };
    const env = { BOT_LOGIN: "of-an-identity", DB_PASSWORD: "of-the-shell" };
    const clean = cleaner("/srv/state home", config, env);
    const token = ["ghs", "0123456789abcdefghij"].join("_");
    expect(clean("of-an-identity, of-the-shell")).toBe(
      "<credential>, <credential>",
    );
    expect(clean(`with ${token} or Bearer abc.def`)).toBe(
      "with <credential> or <credential>",
    );
    expect(clean("at https://me:pw@example.com/a?t=secret now")).toBe(
      "at https://example.com/a now",
    );
    expect(clean("write it in /srv/state home/.env")).toBe(
      "write it in $OFS_HOME/.env",
    );
    expect(clean(`in ${join(homedir(), "x")} or C:\\Users\\me`)).not.toMatch(
      /Users|home/,
    );
    expect(clean("served at http://127.0.0.1:4400/")).toBe(
      "served at http://127.0.0.1:4400/",
    );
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
