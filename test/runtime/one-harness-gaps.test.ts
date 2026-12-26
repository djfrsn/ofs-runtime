/**
 * Two machines the variables of an agent do not describe (decisions 775 and -2):
 * agents signed in by their own login, which the person lists in `OFS_HARNESSES`, and a machine
 * whose only credential is an API key written in the home's env file. Each runs the sample
 * factory as `one-harness.test.ts` does, with the scripted agent and no model call.
 */
import { describe, expect, it } from "vitest";
import { buildAgentEnv, stripFor } from "../../src/harness/env.js";
import { builtinAdapters } from "../../src/harness/adapters.js";
import { withEnvFile } from "../../src/exec/home.js";
import { cli } from "./helpers.js";
import { homeWith, ranOn, runSample } from "./one-harness-kit.js";

const KEY = "ANTHROPIC_API_KEY=made-up-for-the-test\n";
const TOKEN = "CLAUDE_CODE_OAUTH_TOKEN=made-up-for-the-test\n";

/** `ofs doctor`'s line for the Claude Code adapter on a home whose env file is `file`. */
// No folder of links here (`oneAgentEnv`), so these run on Windows too: the test process starts
// without any agent's variable (`no-default-home.ts`), and `ofs doctor --offline` starts nothing.
async function adapterLine(
  file: string,
  env: NodeJS.ProcessEnv = {},
): Promise<string> {
  const home = homeWith(["claude-code"], [], file);
  const doctor = await cli(["doctor", "--offline"], { home, env });
  expect(doctor.out).not.toContain("made-up-for-the-test");
  return (
    doctor.out.split("\n").find((l) => l.includes("adapter claude-code")) ?? ""
  );
}

/** What the Claude Code agent's process is started with on that home, by name. */
function agentNames(file: string): string[] {
  const env = withEnvFile({ OFS_HOME: homeWith(["claude-code"], [], file) });
  const adapter = builtinAdapters()["claude-code"];
  if (adapter === undefined) throw new Error("no claude-code preset");
  return Object.keys(buildAgentEnv(env, { strip: stripFor(adapter, env) }));
}

describe.skipIf(process.platform === "win32")(
  "agents no variable shows",
  () => {
    it("with claude-code and codex signed in by their own logins and listed in OFS_HARNESSES, the change is reviewed on codex", async () => {
      const agents = ["claude-code", "codex"] as const;
      const home = homeWith(agents, [], "OFS_HARNESSES=claude-code,codex\n");
      const { calls, created } = await runSample(
        home,
        agents,
        "detected: OFS_HARNESSES is set",
      );
      expect(ranOn(calls)).toEqual([
        ["plan", "claude-code", "sonnet"],
        ["implement", "claude-code", "opus"],
        ["review", "codex", "gpt-6.3-astra"],
        ["report", "claude-code", "sonnet"],
      ]);
      expect(created).toEqual({
        type: "claude-code",
        source: "detected",
        by: "OFS_HARNESSES",
      });
    });

    it("with an API key in the env file as the only credential, claude-code is set up and ofs doctor names the key and its billing", async () => {
      const home = homeWith(["claude-code"], [], KEY);
      const { checks, created } = await runSample(
        home,
        ["claude-code"],
        "detected: ANTHROPIC_API_KEY is set",
      );
      expect(created?.by).toBe("ANTHROPIC_API_KEY");
      expect(
        checks.find((c) => c.check === "adapter claude-code")?.detail,
      ).toContain(
        "credential: ANTHROPIC_API_KEY, an API key: metered billing, not a subscription",
      );
      // The key reaches the agent: it is the credential.
      expect(agentNames(KEY)).toContain("ANTHROPIC_API_KEY");
    });
  },
);

describe("a key beside another credential", () => {
  it("is removed as before when a subscription token is set too, and ofs doctor says which is used", async () => {
    expect(await adapterLine(KEY + TOKEN)).toContain(
      "credential: CLAUDE_CODE_OAUTH_TOKEN; ANTHROPIC_API_KEY set and not passed to the agent",
    );
    const names = agentNames(KEY + TOKEN);
    expect(names).toContain("CLAUDE_CODE_OAUTH_TOKEN");
    expect(names).not.toContain("ANTHROPIC_API_KEY");
  });

  it("is removed as before when it is only in the shell: a key left there never starts billing", async () => {
    const env = { ANTHROPIC_API_KEY: "made-up-for-the-test" };
    expect(await adapterLine("# nothing\n", env)).toContain(
      "credential: the agent's own sign-in (no variable is passed); ANTHROPIC_API_KEY set and not passed to the agent",
    );
  });

  it("is removed when the machine config sets stripEnv itself, whatever the env file holds", () => {
    const adapter = builtinAdapters()["claude-code"];
    const env = {
      ANTHROPIC_API_KEY: "x",
      OFS_ENV_FILE_NAMES: "ANTHROPIC_API_KEY",
    };
    expect(stripFor({ stripEnv: adapter?.stripEnv ?? [] }, env)).toEqual([
      "ANTHROPIC_AUTH_TOKEN",
    ]);
    expect(
      stripFor({ stripEnv: ["ANTHROPIC_API_KEY"], stripEnvSet: true }, env),
    ).toEqual(["ANTHROPIC_API_KEY"]);
  });
});
