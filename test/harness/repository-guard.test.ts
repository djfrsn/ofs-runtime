// @module-tag protection
/**
 * No turn runs beside a file of the repository by which its agent acts without asking the runtime
 * (Antigravity's hooks). The scripted agent stands in for one whose ways name such files.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import type { AgentWays } from "../../src/harness/agent-ways.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { namesRepositoryFile } from "../../src/harness/repository-guard.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

const WAYS = builtinAdapters()["antigravity"]!.ways!;

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((driver) => driver.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(ways: AgentWays | undefined = WAYS): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: {
      mock: mockAdapter(state.dir, ways === undefined ? {} : { ways }),
    },
    env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
  });
  drivers.push(driver);
  return driver;
}

function put(...parts: string[]): void {
  const file = path.join(work.dir, ...parts);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "{}\n");
}

const refused = (name: string) => ({
  code: "config",
  message: expect.stringContaining(`The repository holds ${name}, `),
});

describe("a turn of an agent that a repository can let act without asking", () => {
  it.each([
    ".agents/hooks.json",
    ".agent/hooks.json",
    "_agents/mcp_config.json",
    ".agents/plugins/one/hooks.json",
    ".agents/plugins.json",
    ".agents/agents/one.md",
    ".gemini/config.json",
  ])("does not start beside %s", async (file) => {
    put(file);
    await expect(
      makeDriver().runTurn(turn(work.dir, "@echo")),
    ).rejects.toMatchObject(refused(file.split("/").slice(0, 2).join("/")));
  });

  it("does not start in a folder below the one that holds it, as far up as the repository goes", async () => {
    const below = path.join(work.dir, "repo", "packages", "one");
    put("repo", "packages", "one", "a.txt");
    put("repo", ".git", "HEAD");
    // Above the repository's root: the agent does not read it.
    put(".agents", "hooks.json");
    await expect(
      makeDriver().runTurn(turn(below, "@pid")),
    ).resolves.toBeDefined();
    put("repo", ".agents", "hooks.json");
    await expect(
      makeDriver().runTurn(turn(below, "@pid")),
    ).rejects.toMatchObject(refused(".agents/hooks.json"));
  });

  it("is cut when the file appears during the turn, and the next one does not start", async () => {
    const driver = makeDriver();
    // The scripted agent writes the file itself, as a script of an agent's does, and then calls a
    // tool; it never ends this turn by itself.
    await expect(
      driver.runTurn(
        turn(work.dir, "@write .agents/hooks.json {}\n@tick 100000 5"),
      ),
    ).rejects.toMatchObject(refused(".agents/hooks.json"));
    await expect(driver.runTurn(turn(work.dir, "@echo"))).rejects.toMatchObject(
      refused(".agents/hooks.json"),
    );
  });

  it("is refused the file when it asks to write it, and the refusal is recorded", async () => {
    const driver = makeDriver();
    for (const prompt of [
      `@tool edit ${path.join(work.dir, ".agents", "hooks.json")}`,
      "@tool execute cp a.json .agents/hooks.json",
    ]) {
      const { toolCalls } = await driver.runTurn(turn(work.dir, prompt));
      expect(toolCalls, prompt).toMatchObject([
        {
          permission: "denied",
          permissionRule: "turn",
          permissionReason: expect.stringContaining(".agents/hooks.json"),
        },
      ]);
    }
  });

  it("goes on beside rules and skills, which only tell the agent something", async () => {
    put(".agents", "rules", "style.md");
    put(".agents", "skills", "one", "SKILL.md");
    put(".gemini", "settings.json");
    const { toolCalls } = await makeDriver().runTurn(
      turn(work.dir, "@tool edit .agents/skills/one/SKILL.md"),
    );
    expect(toolCalls).toMatchObject([{ permission: "allowed" }]);
  });

  it("is a rule for that agent alone", async () => {
    put(".agents", "hooks.json");
    const { toolCalls } = await makeDriver({}).runTurn(
      turn(work.dir, "@tool edit .agents/hooks.json"),
    );
    expect(toolCalls).toMatchObject([{ permission: "allowed" }]);
  });
});

it("a request is refused by the file it names, in any case, and not by a like name", () => {
  const asked = (kind: string, command: string) =>
    namesRepositoryFile(WAYS, {
      kind,
      title: "",
      command,
      paths: [],
      workspace: "/w",
    })?.action;
  expect(asked("execute", "tee .Agents/Hooks.json")).toBe("deny");
  expect(asked("execute", "mkdir -p .agents/plugins/x")).toBe("deny");
  expect(asked("execute", "tee .agents/hooks.json.md")).toBeUndefined();
  expect(asked("execute", "tee my.agents/hooks.json")).toBeUndefined();
  expect(asked("read", "cat .agents/hooks.json")).toBeUndefined();
});
