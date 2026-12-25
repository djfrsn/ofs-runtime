/**
 * The cost of a turn after a gate answer, end to end: `ofs answer` builds another runtime than
 * `ofs run`, so the worker's session is loaded again, and the runtime's own driver has to read
 * the session's earlier total from the task's log. The agent is the scripted ACP agent.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { mockAdapterSetting } from "../harness/helpers.js";
import { cli, gateIdFrom, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

const Logged = z.object({
  type: z.string(),
  payload: z.looseObject({
    sessionKey: z.string().optional(),
    action: z.string().optional(),
    usage: z
      .looseObject({ costUsd: z.number(), sessionCostUsd: z.number() })
      .optional(),
  }),
});

const RESULT = `@result ${JSON.stringify({
  status: "done",
  outputs: { summary: "done" },
})}`;

/** Two stages of one worker, so of one conversation, with a gate between them. */
function writeCostFactory(dir: string): string {
  const files = {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "cost-resume",
      repositories: [],
      workerDefaults: { harness: { type: "mock", model: "mock-small" } },
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: {
            worker: "implementer",
            prompt: `Make the change.\n${RESULT}\n`,
            outputs: "A summary.",
            gates: {
              look: {
                prompt: "Go on?",
                outputs: "approve or reject",
                "x-ofs": { answers: ["approve", "reject"] },
              },
            },
            to: "polish",
          },
          polish: {
            worker: "implementer",
            prompt: `Polish the change.\n${RESULT}\n`,
            outputs: "A summary.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the factory.\n",
    "workers/implementer/worker.md":
      "---\ndescription: Implements.\n---\nYou implement changes.\n",
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

it("records a turn's own share after a gate answer loaded its session again", async () => {
  const home = temp("home");
  const config = defaultConfig();
  config.adapters = { mock: mockAdapterSetting(temp("mock-state")) };
  writeConfig(config, { OFS_HOME: home });
  const run = (...args: string[]) => cli(args, { home, cwd: home });
  const reg = await run("register", writeCostFactory(temp("factory")));
  expect(reg.code, reg.err + reg.out).toBe(0);

  const started = await run("run", "Change it.", "--factory", "cost-resume");
  expect(started.code, started.err).toBe(0);
  const answered = await run("answer", gateIdFrom(started.out), "approve");
  expect(answered.code, answered.err).toBe(0);

  const log = await run("log", taskIdFrom(started.out), "--json");
  const events = log.out
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => Logged.parse(JSON.parse(line)))
    .filter((e) => e.payload.sessionKey?.endsWith(":implementer"));
  const actions = events
    .filter((e) => e.type === "session.configured")
    .map((e) => e.payload.action);
  expect(actions).toEqual(["new", "load"]);
  const usages = events
    .filter((e) => e.type === "turn.completed")
    .map((e) => e.payload.usage);
  expect(usages).toHaveLength(2);
  expect(usages[1]?.sessionCostUsd).toBeCloseTo(0.02, 9);
  expect(usages[1]?.costUsd).toBeCloseTo(0.01, 9);
});
