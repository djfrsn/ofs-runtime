/**
 * `ofs run --effort` against a real ACP agent process (the scripted mock agent of
 * `test/harness/fixtures/mock-agent.ts`, through the runtime's own driver): the level the task
 * asked for is selected on the session, and one the agent does not offer fails the task with the
 * list it offers. No model and no network: the agent is a script.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import {
  defaultConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { cli, makeRepo, parseJson, useTemp } from "./helpers.js";

const temp = useTemp();

/** What the mock agent writes about one session; only the fields this test reads. */
const MockSession = z.looseObject({
  prompts: z.array(z.string()),
  config: z.record(z.string(), z.string()),
});

/** The sessions the mock agent recorded in its state directory. */
function sessionsOf(stateDir: string): Array<z.output<typeof MockSession>> {
  return readdirSync(stateDir).map((name) =>
    parseJson(MockSession, readFileSync(join(stateDir, name), "utf8")),
  );
}

/**
 * A one-stage factory whose implementer declares the role `worker`, so the machine's mapping
 * (and the level the task asks for) decide what it runs on. The stage prompt scripts the agent.
 */
function writeAgentFactory(dir: string): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write(
    "factory.yaml",
    stringify({
      schemaVersion: "0.2.0",
      name: "effort-factory",
      repositories: [{ owner: "example-test", name: "app" }],
      workerDefaults: { harness: { type: "mock", model: "mock-small" } },
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: {
            worker: "implementer",
            prompt: `Make the change.\n@result ${JSON.stringify({
              status: "done",
              outputs: { summary: "done" },
            })}\n`,
            outputs: "A summary.",
            "x-ofs": { maxAttempts: 1 },
            to: "end",
          },
        },
      },
    }),
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements.\nx-role: worker\n---\nYou implement changes.\n",
  );
  return dir;
}

/** A home with the mock agent as the adapter of the role `worker`, and the factory registered. */
async function registered(): Promise<{
  home: string;
  repo: string;
  stateDir: string;
}> {
  const home = temp("home");
  const stateDir = temp("mock-state");
  const config: MachineConfig = defaultConfig();
  config.adapters = {
    mock: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { MOCK_STATE_DIR: stateDir },
      capabilities: {
        loadSession: true,
        mcp: { stdio: true, http: true, sse: false },
        modelSelection: true,
        reasoningLevel: true,
        permissionRequests: true,
        hooks: [],
      },
      modelVia: { configOptions: ["model"], category: "model" },
      reasoningVia: { configOptions: ["effort"], category: "thought_level" },
      systemPrompt: "prompt",
      sessionMeta: {},
      mode: "ask",
    },
  };
  config.roles = { worker: { adapter: "mock", model: "mock-small" } };
  writeConfig(config, { OFS_HOME: home });
  const factory = writeAgentFactory(temp("factory"));
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example-test/app.git",
  );
  const reg = await cli(
    ["register", factory, "--checkout", `example-test/app=${repo}`],
    { home },
  );
  expect(reg.code, reg.err + reg.out).toBe(0);
  return { home, repo, stateDir };
}

describe("ofs run --effort against a real agent", () => {
  it("selects the level the task asked for on the worker's session", async () => {
    const { home, repo, stateDir } = await registered();
    // Named, so that the worker's session is the only one: no model is asked for a title.
    const ask = ["run", "Add a greeting.", "--name", "Greet"];
    const run = await cli([...ask, "--effort", "high"], { home, cwd: repo });
    expect(run.code, run.err).toBe(0);
    const sessions = sessionsOf(stateDir);
    expect(sessions).toHaveLength(1);
    // The level the agent ended up with is the one `--effort` named. (The model is not in the
    // record: the session already opened on `mock-small`, so nothing had to set it.)
    expect(sessions[0]?.config).toMatchObject({ effort: "high" });
    expect(sessions[0]?.prompts.join("\n")).toContain("Make the change.");
  });

  // No list of levels lives in the runtime, so a word the agent does not know is caught here —
  // the same error a model it does not offer gets, with what it does offer.
  it("fails the task with the levels the agent offers when it does not offer the one asked for", async () => {
    const { home, repo } = await registered();
    const run = await cli(["run", "Add a greeting.", "--effort", "ultra"], {
      home,
      cwd: repo,
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("does not offer reasoning level `ultra`");
    expect(run.err).toContain("It offers: low, high.");
  });
});
