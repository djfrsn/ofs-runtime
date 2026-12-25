/**
 * `ofs evidence` and the example factory end to end through the CLI, with the fake agent: the
 * plan gate shows every command, the person approves, the runtime proves the plan, and the sheet
 * is written from the log. A task without a plan gets a text summary.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  taskIdFrom,
  useTemp,
  saysOf,
} from "../runtime/helpers.js";
import { gitIn } from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/proof-factory", import.meta.url),
);

const PLAN: JsonObject = {
  "x-proof": {
    criteria: [
      {
        id: "c1",
        text: "value() returns 2",
        proof: {
          type: "test",
          run: "node --test value.test.mjs",
          files: ["value.test.mjs"],
        },
      },
      {
        id: "c2",
        text: "the whole suite passes",
        proof: { type: "command", run: "node --test" },
      },
    ],
  },
};

const RULES = [
  { kind: "edge" as const, stage: "plan", reply: reply.edge(1) },
  { kind: "stage" as const, stage: "plan", reply: reply.done(PLAN) },
  {
    kind: "stage" as const,
    stage: "implement",
    reply: reply.done(
      { summary: "value() returns 2" },
      {
        files: {
          "value.mjs": "export function value() {\n  return 2;\n}\n",
          "value.test.mjs":
            "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { value } from './value.mjs';\ntest('value', () => assert.equal(value(), 2));\n",
        },
      },
    ),
  },
];

async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "proof-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example-org/app.git",
  );
  writeFileSync(
    join(repo, "value.mjs"),
    "export function value() {\n  return 1;\n}\n",
  );
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "value");
  const drivers = fakeDrivers(RULES);
  expect(
    (
      await cli(
        ["register", factory, "--checkout", `example-org/app=${repo}`],
        { home },
      )
    ).code,
  ).toBe(0);
  return {
    home,
    repo,
    opts: { home, driverFactory: drivers.factory, cwd: repo },
  };
}

describe("ofs evidence", () => {
  it("validates the example factory", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("runs the example end to end and writes the sheet from the log", async () => {
    const { home, opts } = await setup();
    const run = await cli(["run", "Make value() return 2."], opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    // The person sees the whole plan, every command included, at the gate.
    expect(run.out).toContain(
      "c1 (test, must fail on the base commit and pass on the head commit): node --test value.test.mjs",
    );
    expect(run.out).toContain("c2 (command, on the head commit): node --test");
    expect(run.out).toContain("proof plan recorded: 2 criteria");

    const answered = await cli(
      ["answer", gateIdFrom(run.out), "approve"],
      opts,
    );
    expect(answered.out).toContain(
      "proof plan approved at gate approve-plan (approve)",
    );
    expect(answered.out).toContain("proof c1 (test): passed");
    expect(answered.out).toContain("proof c2 (command): passed");
    expect(answered.out).toMatch(saysOf(taskId, "completed"));

    const sheet = await cli(["evidence", taskId, "--no-open"], { home });
    expect(sheet.code).toBe(0);
    expect(sheet.out).toContain("2 of 2 criteria proven by the runtime");
    expect(sheet.out).not.toContain("opened");
    const path = /evidence sheet of task t-[a-z0-9]+: (.+)\n/.exec(
      sheet.out,
    )?.[1] as string;
    expect(path).toBe(
      join(
        home,
        "factories",
        /\((proof-factory-[0-9a-f]{8})\)/.exec(
          (await cli(["show", taskId], { home })).out,
        )?.[1] as string,
        "evidence",
        `${taskId}.html`,
      ),
    );
    const html = readFileSync(path, "utf8");
    expect(html).toContain("All 2 criteria proven by the runtime.");
    expect(html).toContain("No reviewer recorded.");

    const out = join(temp("out"), "sheet.html");
    const json = await cli(["evidence", taskId, "--out", out, "--json"], {
      home,
    });
    const parsed = JSON.parse(json.out) as {
      sheet: string;
      summary: { allProven: boolean; criteria: Array<{ status: string }> };
    };
    expect(parsed.sheet).toBe(out);
    expect(parsed.summary.allProven).toBe(true);
    expect(existsSync(out)).toBe(true);
  });

  it("prints a short summary for a task without a plan", async () => {
    const { home, opts } = await setup();
    // Starting at implement: no plan, so the evidence stage refuses to start.
    const run = await cli(
      ["run", "Skip the plan.", "--stage", "implement"],
      opts,
    );
    const taskId = taskIdFrom(run.out);
    expect(run.out).toContain(
      "collects evidence, but the task has no proof plan",
    );
    const r = await cli(["evidence", taskId, "--no-open"], { home });
    expect(r.code).toBe(0);
    expect(r.out).toBe(
      `task ${taskId}: no proof plan, so there is no evidence sheet\n  request: Skip the plan.\n  status: failed\n`,
    );
  });

  it("rejects an unknown task", async () => {
    const r = await cli(["evidence", "t-zzzzzz", "--no-open"], {
      home: temp("home"),
    });
    expect(r.code).toBe(2);
  });
});
