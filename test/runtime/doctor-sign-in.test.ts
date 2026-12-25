/**
 * What `ofs doctor` says of a sign-in that is over (docs/cli.md): the agent is asked with its own
 * command. The agent is the mock agent behind a script that answers `--cli auth status --json` as
 * Claude Code's documentation describes it; nothing real is started.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askSignIn } from "../../src/doctor/sign-in.js";
import { builtinAdapters } from "../../src/harness/adapters.js";
import {
  defaultConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { BESIDE } from "../helpers/beside.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { cli, present, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp("file");
afterEach(() => vi.unstubAllEnvs());

const PAST = "2026-01-02T03:04:05.000Z";
const FUTURE = "2999-01-02T03:04:05.000Z";

/** The sign-in line of a doctor whose agent answers `answer`, printed as it is. */
async function doctor(
  answer: string,
  options: { unused?: boolean; opens?: boolean } = {},
) {
  const home = temp("home");
  const dir = temp("agent");
  const asked = join(dir, "asked.json");
  const script = join(dir, "agent.mjs");
  writeFileSync(
    script,
    `import { writeFileSync } from "node:fs";
if (process.argv.includes("--cli")) {
  writeFileSync(${JSON.stringify(asked)}, JSON.stringify(process.argv.slice(2)));
  process.stdout.write(${JSON.stringify(answer)});
} else if (${options.opens === false}) process.exit(1);
else await import(${JSON.stringify(pathToFileURL(MOCK_AGENT).href)});
`,
  );
  const adapter = () => ({
    command: process.execPath,
    args: [script],
    env: { MOCK_STATE_DIR: temp("state") },
    capabilities: {
      modelSelection: true,
      permissionRequests: true,
      mcp: { stdio: true, http: false, sse: false },
    },
  });
  const config: MachineConfig = defaultConfig();
  config.adapters = { "claude-code": adapter(), other: adapter() };
  config.defaultHarness = options.unused === true ? "other" : "claude-code";
  if (options.unused === true)
    config.roles = {
      reviewer: { adapter: "claude-code", model: "mock-small" },
    };
  writeConfig(config, { OFS_HOME: home });
  const factory = writeFactory(temp("factory"), {
    name: "doc-factory",
    repositories: [],
  });
  expect((await cli(["register", factory], { home })).code).toBe(0);
  const run = await cli(["doctor"], { home });
  const line = (type: string) =>
    run.out.split("\n").find((l) => l.includes(` sign-in ${type}: `));
  return {
    code: run.code,
    line: present(line("claude-code"), "the sign-in line"),
    other: line("other"),
    asked: existsSync(asked) ? readFileSync(asked, "utf8") : undefined,
  };
}

const status = (fields: Record<string, string | null>) =>
  JSON.stringify({ loggedIn: true, authMethod: "claude.ai", ...fields });

describe("ofs doctor: a sign-in that is over", BESIDE, () => {
  it("fails, says that it has expired and names what to do", async () => {
    const found = await doctor(
      status({ loginExpiresAt: PAST, email: "someone@example.invalid" }),
    );
    expect(found.code).toBe(1);
    expect(found.line).toMatch(/^fail /);
    expect(found.line).toContain("the sign-in has expired");
    expect(found.line).toContain(PAST);
    expect(found.line).toContain("run: claude auth login");
    expect(found.line).not.toContain("someone");
    expect(found.asked).toBe('["--cli","auth","status","--json"]');
  });

  it("says so also when no session opens with it", async () => {
    const found = await doctor(status({ loginExpiresAt: PAST }), {
      opens: false,
    });
    expect(found.code).toBe(1);
    expect(found.line).toMatch(/^fail .*has expired.*run: claude auth login/);
  });

  it("only warns for an agent no factory uses, and asks no agent without such a command", async () => {
    const found = await doctor(status({ loginExpiresAt: PAST }), {
      unused: true,
    });
    expect(found.code).toBe(0);
    expect(found.line).toMatch(/^warn .*has expired.*no registered factory/);
    expect(found.other).toContain("whether it has expired is not known");
  });

  it("is ok with the date for one that lasts, and does not call it good", async () => {
    const found = await doctor(status({ loginExpiresAt: FUTURE }));
    expect(found.code).toBe(0);
    expect(found.line).toMatch(/^ok /);
    expect(found.line).toContain(`expects it to last until ${FUTURE}`);
    expect(found.line).toContain("whether it still works is not known");
  });

  it.each([
    ["gives no date", status({ loginExpiresAt: null })],
    [
      "uses a token of the environment instead",
      status({ authMethod: "oauth_token", loginExpiresAt: PAST }),
    ],
    ["does not know the command", "usage: agent\n"],
  ])("says that it is not known when the agent %s", async (_, answer) => {
    const found = await doctor(answer);
    expect(found.code).toBe(0);
    expect(found.line).toMatch(/^ok .*whether it has expired is not known/);
  });

  it("warns when the agent opens a session and says that nobody is signed in", async () => {
    const found = await doctor(
      JSON.stringify({ loggedIn: false, authMethod: "none" }),
    );
    expect(found.code).toBe(0);
    expect(found.line).toMatch(
      /^warn .*nobody is signed in.*run: claude auth login/,
    );
  });

  it("is not known, and no error of doctor, when no folder can be made for the question", async () => {
    const none = join(temp("temp"), "not-there");
    for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, none);
    const adapter = present(builtinAdapters()["claude-code"], "the preset");
    // Were it started all the same, this program would not be found.
    const asked = askSignIn({ ...adapter, command: join(none, "agent") }, {});
    await expect(asked).resolves.toEqual({ state: "unknown" });
  });
});
