/**
 * The invariant: a person who has ONE supported agent set up (Claude Code, Codex or OpenCode)
 * and nothing else can run a factory with every default, and writes nothing but the home's env
 * file to say which (decisions 940, 772 and -2).
 *
 * The static part is `one-harness-defaults.test.ts`. This is the smoke test: once per built-in
 * harness, the sample factory of the README's quickstart from the request to its end, through
 * the runner, on a `PATH` that holds `node`, `npm`, `git` and `sh` only, without the providers'
 * keys or a GitHub token, with a `fetch` that refuses, and a home whose `.env` holds that
 * agent's lines. The machine config names no harness and maps no role. The scripted fake agent
 * plays every turn and the mock ACP agent stands in where `ofs doctor` opens a session (the
 * config's `adapters` entry is that stand-in), so no model is called.
 *
 * What it cannot show: that the real agent signs in on such a machine or takes its variable as
 * a credential; that the real agent offers the default models; what a process the runtime
 * starts does on the network (only this process's `fetch` is watched).
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { cli, parseJson } from "./helpers.js";
import {
  AGENTS,
  CLAUDE_CODE,
  demoApp,
  doctorSchema,
  homeWith,
  mock,
  MODELS,
  oneAgentEnv,
  ranOn,
  runSample,
  sampleFactory,
  temp,
  variableOf,
  type Agent,
} from "./one-harness-kit.js";

describe.concurrent("a machine with one agent only", () => {
  it("the built-in harnesses are those the smoke test runs on", () => {
    expect(Object.keys(builtinAdapters()).toSorted()).toEqual(AGENTS);
  });

  // The folder of links is how the other programs are kept off PATH; Windows has no such links
  // without a privilege, and the static checks and the doctor cases below run there.
  it.skipIf(process.platform === "win32").each(AGENTS)(
    "with %s alone, named by one line of the env file: ofs doctor calls the machine ready, and the sample factory runs from the request to its end",
    async (agent) => {
      const { calls, created } = await runSample(homeWith([agent]), [agent]);
      // Every turn was a turn of the one agent, review included, and every stage had one.
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set([agent]),
      );
      const [plan = "", implement = "", review = "", report = ""] =
        MODELS[agent];
      expect(ranOn(calls)).toEqual([
        ["plan", agent, plan],
        ["implement", agent, implement],
        ["review", agent, review],
        ["report", agent, report],
      ]);
      // The task says which harness the machine chose, and which variable said so.
      expect(created).toEqual({
        type: agent,
        source: "detected",
        by: variableOf(agent),
      });
    },
  );

  it.skipIf(process.platform === "win32")(
    "with claude-code and codex set up, the change is made on the first and reviewed on the other",
    async () => {
      const agents: Agent[] = ["claude-code", "codex"];
      const { calls, created } = await runSample(homeWith(agents), agents);
      expect(ranOn(calls)).toEqual([
        ["plan", "claude-code", "sonnet"],
        ["implement", "claude-code", "opus"],
        ["review", "codex", "gpt-6.3-astra"],
        ["report", "claude-code", "sonnet"],
      ]);
      expect(created?.type).toBe("claude-code");
    },
  );

  it.skipIf(process.platform === "win32")(
    "with a key for codex and no codex program, the key chooses nothing: claude-code reviews its own change and ofs doctor says why",
    async () => {
      const home = homeWith(["claude-code"], ["claude-code", "codex"]);
      const { calls } = await runSample(home, ["claude-code"]);
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set(["claude-code"]),
      );
      const doctor = await cli(["doctor", "--offline"], {
        home,
        env: oneAgentEnv(),
      });
      expect(doctor.out).toContain(
        "not used, codex: CODEX_API_KEY is set, but codex-acp not found on PATH",
      );
    },
  );

  it("with codex signed in by its own login and no variable, ofs doctor says not ready and names the line of the env file", async () => {
    // Nothing says which agent is set up, so the first of the order is tried: Claude Code,
    // whose adapter is there (it is part of the package) with nobody signed in.
    const home = temp("home");
    const config = defaultConfig();
    config.adapters = {
      [CLAUDE_CODE]: mock({ MOCK_AUTH: "required" }),
      codex: mock({ MOCK_STATE_DIR: temp("state") }),
    };
    writeConfig(config, { OFS_HOME: home });
    const repo = demoApp();
    // No program of another agent on PATH, whatever the machine that runs the test has.
    const opts = { home, env: { PATH: temp("empty") } };
    const registered = await cli(
      ["register", sampleFactory(), "--checkout", `example/demo-app=${repo}`],
      opts,
    );
    expect(registered.code, registered.out + registered.err).toBe(0);

    const doctor = await cli(["doctor", "--json"], opts);
    expect(doctor.code).toBe(1);
    const report = parseJson(doctorSchema, doctor.out);
    const failed = report.checks.filter((c) => c.status === "fail");
    expect(failed.map((c) => c.check)).toEqual([`sign-in ${CLAUDE_CODE}`]);
    expect(failed[0]?.detail).toContain(
      `one signed-in agent is enough, and codex is installed here: write OFS_HARNESSES=codex in ${join(home, ".env")}`,
    );

    // A name that is no agent of this machine is a failure that says which names are.
    writeFileSync(join(home, ".env"), "OFS_DEFAULT_HARNESS=codx\n");
    const typo = await cli(["doctor", "--offline"], opts);
    expect(typo.code).toBe(1);
    expect(typo.out).toContain(
      "harness: codx (OFS_DEFAULT_HARNESS names it): not an adapter of this machine, which has claude-code, codex, opencode, antigravity",
    );

    // An agent that is named and not installed fails too, and no other agent does.
    writeFileSync(join(home, ".env"), "OFS_DEFAULT_HARNESS=antigravity\n");
    const absent = await cli(["doctor", "--offline", "--json"], opts);
    expect(absent.code).toBe(1);
    expect(
      parseJson(doctorSchema, absent.out).checks.filter(
        (c) => c.status === "fail",
      ),
    ).toEqual([
      {
        status: "fail",
        check: "adapter antigravity",
        detail: "agy not found on PATH",
      },
    ]);

    // A home an older version registered in names claude-code in its config: the hint says so.
    const older = { ...opts, home: temp("home") };
    writeConfig(config, { OFS_HOME: older.home });
    appendFileSync(
      join(older.home, "config.yaml"),
      "defaultHarness: claude-code\n",
    );
    await cli(
      ["register", sampleFactory(), "--checkout", `example/demo-app=${repo}`],
      older,
    );
    expect((await cli(["doctor"], older)).out).toContain(
      "set `defaultHarness: codex` in the machine config, or remove that line and write OFS_HARNESSES=codex in ",
    );

    // That one line, and the machine is ready.
    writeFileSync(join(home, ".env"), "OFS_HARNESSES=codex\n");
    const after = await cli(["doctor", "--json"], opts);
    expect(after.code, after.out).toBe(0);
    const ready = parseJson(doctorSchema, after.out);
    expect(ready.sessions.map((s) => s.adapter)).toEqual(["codex"]);
    expect(ready.checks.find((c) => c.check === "config")?.detail).toContain(
      "harness: codex (detected: OFS_HARNESSES is set)",
    );
  });
});
