/**
 * `ofs doctor`: the state folder it prints and how that was chosen, and the sign-in check, which
 * opens one session per adapter and sends no prompt. The adapters are the scripted ACP agent of
 * `test/harness/fixtures/mock-agent.ts`; no real agent and no model are involved.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import {
  defaultConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import {
  cli,
  parseJson,
  personEnv,
  present,
  useTemp,
  writeFactory,
  type FactoryFiles,
} from "./helpers.js";

const temp = useTemp();

/** An adapter that runs the mock agent with the given behaviour. It can select a model. */
function mock(env: Record<string, string>) {
  return {
    command: process.execPath,
    args: [MOCK_AGENT],
    env,
    capabilities: {
      modelSelection: true,
      permissionRequests: true,
      mcp: { stdio: true },
    },
  };
}

/** Options of the machine config a test needs. */
interface Machine {
  /** Where the mock agent saves the sessions it opens. */
  stateDir?: string;
  /** Role mappings, for adapters no factory uses. */
  roles?: MachineConfig["roles"];
}

/** A home whose adapters are all the mock agent, and whose default harness is one of them. */
function machine(options: Machine = {}): string {
  const dir = temp("home");
  const config = defaultConfig();
  config.defaultHarness = "mock";
  config.adapters = {
    mock: mock({ MOCK_STATE_DIR: options.stateDir ?? temp("state") }),
    "mock-signed-out": mock({ MOCK_AUTH: "required" }),
  };
  if (options.roles) config.roles = options.roles;
  writeConfig(config, { OFS_HOME: dir });
  return dir;
}

/** A factory of the mock adapter, registered in `home`; `harness` is the implementer's adapter. */
async function registerFactory(home: string, harness?: string): Promise<void> {
  const files: FactoryFiles = { name: "doc-factory", repositories: [] };
  if (harness !== undefined)
    files.implementerExtra = `harness:\n  type: ${harness}\n`;
  const dir = writeFactory(temp("factory"), files);
  expect((await cli(["register", dir], { home })).code).toBe(0);
}

const reportSchema = z.looseObject({
  ok: z.boolean(),
  home: z.looseObject({ path: z.string(), from: z.string() }),
  sessions: z.array(
    z.looseObject({
      adapter: z.string(),
      ok: z.boolean(),
      used: z.boolean(),
      models: z.number().optional(),
      error: z.string().optional(),
    }),
  ),
  checks: z.array(z.looseObject({ status: z.string(), check: z.string() })),
});

describe("ofs doctor: where the state lives", () => {
  it("prints the folder in use and that OFS_HOME chose it, first", async () => {
    const home = machine();
    const run = await cli(["doctor", "--no-sessions"], { home });
    expect(run.out.split("\n")[0]).toBe(`ok    home: ${home} (from OFS_HOME)`);
    const report = parseJson(
      reportSchema,
      (await cli(["doctor", "--no-sessions", "--json"], { home })).out,
    );
    expect(report.home).toEqual({ path: home, from: "OFS_HOME" });
  });

  it("prints the default folder when OFS_HOME is not set", async () => {
    // The default is `~/.ofs`, so this test gives the process a home directory of its own
    // (the suite's setup points it at a throwaway one that no test may use).
    const userHome = temp("userhome");
    // os.homedir() reads HOME on POSIX and USERPROFILE on Windows.
    const before = process.env["HOME"];
    const beforeProfile = process.env["USERPROFILE"];
    process.env["HOME"] = userHome;
    process.env["USERPROFILE"] = userHome;
    let out = "";
    try {
      const env = personEnv();
      delete env["OFS_HOME"];
      await runCli(
        ["doctor", "--no-sessions"],
        { stdout: (t) => void (out += t), stderr: () => undefined },
        { env, interactive: true },
      );
    } finally {
      if (before === undefined) delete process.env["HOME"];
      else process.env["HOME"] = before;
      if (beforeProfile === undefined) delete process.env["USERPROFILE"];
      else process.env["USERPROFILE"] = beforeProfile;
    }
    expect(out.split("\n")[0]).toBe(
      `ok    home: ${join(userHome, ".ofs")} (the default; set OFS_HOME to put it elsewhere)`,
    );
  });
});

describe("ofs doctor: the sign-in check", () => {
  it("reports an adapter that opens a session, with the models it offers", async () => {
    const stateDir = temp("state");
    const home = machine({ stateDir });
    await registerFactory(home);
    const run = await cli(["doctor"], { home });
    expect(run.code).toBe(0);
    expect(run.out).toMatch(
      /^ok {4}sign-in mock: signed in and usable \(2 models offered\)$/m,
    );
    // Nothing was spent: a session was opened and no prompt was sent.
    const files = readdirSync(stateDir);
    expect(files).toHaveLength(1);
    const session = parseJson(
      z.looseObject({ prompts: z.array(z.string()), cost: z.number() }),
      readFileSync(
        join(stateDir, present(files[0], "the session file")),
        "utf8",
      ),
    );
    expect([session.prompts, session.cost]).toEqual([[], 0]);
  });

  it("fails (exit 1) for an adapter a registered factory needs and that refuses", async () => {
    const home = machine();
    await registerFactory(home, "mock-signed-out");
    const run = await cli(["doctor", "--json"], { home });
    expect(run.code).toBe(1);
    const report = parseJson(reportSchema, run.out);
    expect(report.ok).toBe(false);
    expect(report.sessions).toEqual([
      { adapter: "mock", ok: true, models: 2, used: true },
      {
        adapter: "mock-signed-out",
        ok: false,
        used: true,
        error: expect.stringContaining("is not signed in"),
      },
    ]);
    // One adapter's failure does not stop the others.
    expect(
      report.checks.filter((c) => c.check.startsWith("sign-in ")),
    ).toHaveLength(2);
  });

  it("warns only for an adapter no registered factory uses", async () => {
    const home = machine({
      roles: { reviewer: { adapter: "mock-signed-out", model: "mock-small" } },
    });
    await registerFactory(home);
    const run = await cli(["doctor"], { home });
    expect(run.code).toBe(0);
    expect(run.out).toContain("warn  sign-in mock-signed-out: Agent");
    expect(run.out).toContain("(no registered factory uses it)");
    expect(run.out).toContain("all checks passed");
  });

  it("skips it with --no-sessions and opens no session at all", async () => {
    const stateDir = temp("state");
    const home = machine({ stateDir });
    await registerFactory(home, "mock-signed-out");
    const run = await cli(["doctor", "--no-sessions", "--json"], { home });
    expect(run.code).toBe(0);
    const report = parseJson(reportSchema, run.out);
    expect(report.sessions).toEqual([]);
    expect(report.checks.find((c) => c.check === "sign-in")?.["detail"]).toBe(
      "not checked (--no-sessions)",
    );
    expect(readdirSync(stateDir)).toEqual([]);
  });
});

describe("ofs doctor: the queues of heavy commands", () => {
  it("names the limits, and every queue only a factory names", async () => {
    const home = machine();
    const dir = writeFactory(temp("factory"), {
      name: "doc-factory",
      repositories: [],
      checkQueue: "browser",
    });
    expect((await cli(["register", dir], { home })).code).toBe(0);
    const run = await cli(["doctor", "--no-sessions"], { home });
    expect(run.code).toBe(0);
    expect(run.out).toContain(
      "ok    queues: heavy commands at a time — none declared, so heavy: 2",
    );
    expect(run.out).toContain(
      "warn  queues: named by a factory and not declared here, so 1 at a time: browser (set limits.queues in config.yaml)",
    );
  });

  it("names the limit of each queue the machine declares", async () => {
    const home = machine();
    const config = defaultConfig();
    config.defaultHarness = "mock";
    config.limits.queues = { heavy: 3, browser: 1 };
    writeConfig(config, { OFS_HOME: home });
    const run = await cli(["doctor", "--no-sessions"], { home });
    expect(run.out).toContain(
      "ok    queues: heavy commands at a time — heavy: 3, browser: 1",
    );
    expect(run.out).not.toContain("warn  queues:");
  });
});
