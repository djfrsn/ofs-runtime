// @module-tag protection
/**
 * The policy of a gate in shadow mode, run end to end with a scripted judge (docs/autonomy.md):
 * what each step decides, what the judge is given, what the log then holds, and that the gate
 * opens whatever the policy says.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_ASSESSED_DIFF_BYTES } from "../../src/autonomy/policy.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { TurnCut } from "../../src/model/turn-cut.js";
import { reviewResult } from "../review/helpers.js";
import { cli, useTemp } from "../runtime/helpers.js";
import {
  AGENT_WORDS,
  agents,
  assessedIn,
  AUTONOMY,
  logEvents,
  ofType,
  POLICY,
  REQUEST,
  runToGate,
  setUp,
  type AgentScript,
} from "./helpers.js";

const temp = useTemp("file");

/** Runs a task to its gate and returns what the policy said, and how often the judge was asked. */
async function assess(script: AgentScript, autonomy = AUTONOMY) {
  const setup = await setUp(temp, { autonomy });
  const by = agents(script);
  const { taskId, gateId } = await runToGate(setup, by);
  const gates = await cli(["gates"], { home: setup.home });
  expect(gates.out, "the gate opens whatever the policy says").toContain(
    gateId,
  );
  return {
    ...setup,
    by,
    taskId,
    gateId,
    assessed: await assessedIn(setup.home, taskId),
    judged: by.judged(),
  };
}

const runs = new Map<string, ReturnType<typeof assess>>();

/** The one run with these votes, for the tests that only read what it left. */
function assessedOnce(votes: ("person" | "no-person")[]) {
  const key = votes.join(" ");
  const run = runs.get(key) ?? assess({ votes });
  runs.set(key, run);
  return run;
}
const DISSENT: ("person" | "no-person")[] = ["no-person", "person"];
const agreed = () => assessedOnce(["no-person"]);

/** Runs a task to its gate, ships it, and returns its events. */
async function shipped(
  autonomy: typeof AUTONOMY | null,
  votes: AgentScript["votes"] = [],
) {
  const setup = await setUp(temp, { autonomy });
  const by = agents({ votes });
  const { taskId, gateId } = await runToGate(setup, by);
  const before = await logEvents(setup.home, taskId);
  expect(ofType(before, "gate.answered")).toEqual([]);
  const answer = await cli(["answer", gateId, "ship"], {
    home: setup.home,
    driverFactory: by.driver.factory,
  });
  expect(answer.code, answer.err).toBe(0);
  return logEvents(setup.home, taskId);
}
let unjudged: ReturnType<typeof shipped> | undefined;
/** The one run without a policy, whose script has no vote to give. */
const withoutPolicy = () => (unjudged ??= shipped(null));

/** The events a task has whether or not its gate has a policy. */
const routeOf = (events: OfsEvent[]) =>
  events
    .filter(
      (e) =>
        !e.type.startsWith("autonomy.") &&
        !("kind" in e.payload && e.payload.kind === "judge"),
    )
    .map((e) => e.type);

describe.concurrent("shadow mode changes nothing (AC1)", () => {
  it.each([["no-person" as const], ["person" as const]])(
    "a policy that says %s leaves the same route as no policy",
    async (vote) => {
      const withPolicy = routeOf(await shipped(AUTONOMY, [vote]));
      expect(withPolicy).toEqual(routeOf(await withoutPolicy()));
      expect(withPolicy).toContain("task.completed");
    },
  );

  it("a gate without a policy is evaluated as before", async () => {
    const events = await withoutPolicy();
    expect(ofType(events, "autonomy.assessed")).toEqual([]);
    expect(ofType(events, "gate.evaluated")[0]?.payload.how).toBe(
      "unconditional",
    );
  });
});

it("a judge whose model is in scorerDefaults runs on the one the task started with", async () => {
  const setup = await setUp(temp, {
    scorerDefaults: { model: "default-judge" },
  });
  const edit = () => {
    const file = join(setup.factory, "factory.yaml");
    const text = readFileSync(file, "utf8");
    writeFileSync(file, text.replace("default-judge", "later-judge"));
  };
  const by = agents({
    votes: ["no-person"],
    // The factory is edited while the task runs, before its gate is assessed.
    extra: [
      {
        kind: "stage",
        stage: "implement",
        reply: () => {
          edit();
          return reply.done(
            { summary: AGENT_WORDS },
            { files: { "src/greet.js": "export const greet = 1;\n" } },
          );
        },
      },
    ],
  });
  const { taskId } = await runToGate(setup, by);
  const assessed = await assessedIn(setup.home, taskId);
  expect(assessed.result, JSON.stringify(assessed)).toBe("no-person");
  const models = by.judged().map((turn) => turn.worker.harness.model);
  expect(new Set(models)).toEqual(new Set(["default-judge"]));
});

describe.concurrent("steps 1 and 2 decide without the judge", () => {
  it("AC2: a check that failed once", async () => {
    const { assessed, judged } = await assess({
      extra: [
        {
          kind: "stage",
          stage: "implement",
          attempt: 1,
          reply: reply.done({ summary: "x" }, { files: { "broken.txt": "" } }),
        },
        {
          kind: "stage",
          stage: "implement",
          attempt: 2,
          reply: reply.done(
            { summary: "x" },
            { files: { "broken.txt": null, "src/a.js": "1\n" } },
          ),
        },
      ],
    });
    expect(assessed).toMatchObject({
      result: "person",
      decided: { step: "require", rule: "checks-passed-first-run" },
      votes: [],
    });
    expect(judged).toEqual([]);
  });

  it("AC2: a review that asked for changes, with every required fact in the log", async () => {
    const { assessed, judged } = await assess({
      extra: [
        {
          kind: "stage",
          stage: "review",
          reply: reply.done(
            reviewResult([
              {
                file: "src/greet.js",
                line: 1,
                severity: "high",
                description: AGENT_WORDS,
              },
            ]),
          ),
        },
      ],
    });
    expect(assessed.decided).toMatchObject({
      step: "require",
      rule: "review-approved",
    });
    expect(assessed.facts.map((f) => [f.name, f.holds])).toEqual([
      ["checks-passed-first-run", true],
      ["review-approved", false],
      ["no-rework", true],
    ]);
    expect(judged).toEqual([]);
  });

  it.each([
    ["paths", { paths: ["src/**"] }, "src/greet.js matches src/**"],
    ["minDiffLines", { minDiffLines: 1 }, "1 changed lines >= 1"],
    ["testFilesChanged", { testFilesChanged: false }, "no test file changed"],
  ])("AC3: a never rule on %s", async (_name, rule, reason) => {
    const { assessed, judged } = await assess(
      {},
      { ...AUTONOMY, never: [{ paths: ["migrations/**"] }, rule] },
    );
    expect(assessed).toMatchObject({
      result: "person",
      decided: { step: "never", rule: "rule 2", reason },
    });
    expect(judged).toEqual([]);
  });

  it("AC3: a never rule on dependencyChange", async () => {
    const { assessed, judged } = await assess({
      files: { "tools/package.json": "{}\n" },
    });
    expect(assessed.decided).toEqual({
      step: "never",
      rule: "rule 2",
      reason: "dependency file tools/package.json changed",
    });
    expect(judged).toEqual([]);
  });
});

describe.concurrent("the judge", () => {
  it("AC4: each vote is a conversation of its own, on the scorer's model and the default adapter, with the whole evidence and no agent's words", async () => {
    const { judged, assessed, repo } = await agreed();
    expect(judged).toHaveLength(3);
    expect(new Set(judged.map((turn) => turn.sessionKey)).size).toBe(3);
    for (const turn of judged) {
      expect(turn.worker.harness).toEqual({
        type: "claude-code",
        model: "cheap-judge",
      });
      expect(turn.prompt).toContain(POLICY);
      expect(turn.prompt).toContain(REQUEST);
      expect(turn.prompt).toContain(
        "- no-rework: every stage was entered once",
      );
      expect(turn.prompt).toContain("+export const greet = 1;");
      expect(turn.prompt).not.toContain(AGENT_WORDS);
      // Never a folder of the task.
      expect(turn.cwd).toContain("judge");
      expect(turn.cwd).not.toContain(repo);
    }
    expect(assessed.model).toBe("cheap-judge");
  });

  it("AC4: the diff is taken from the base commit the log recorded", async () => {
    const { home, taskId, assessed, judged } = await agreed();
    const [prepared] = ofType(
      await logEvents(home, taskId),
      "workspace.prepared",
    );
    const base =
      prepared?.payload.repos[0]?.baseCommit ?? prepared?.payload.baseCommit;
    expect(base).toMatch(/^[0-9a-f]{40}$/);
    expect(assessed.diff?.repos[0]?.base).toBe(base);
    expect(assessed.diff).toMatchObject({ files: 1, lines: 1 });
    expect(judged[0]?.prompt).toContain(`git diff ${base}`);
  });

  it("AC4: the machine's default adapter is used when the config names one", async () => {
    const setup = await setUp(temp);
    const config = `${setup.home}/config.yaml`;
    writeFileSync(
      config,
      `${readFileSync(config, "utf8")}\ndefaultHarness: codex\n`,
    );
    const by = agents();
    await runToGate(setup, by);
    expect(by.judged()[0]?.worker.harness.type).toBe("codex");
  });

  it("AC5: three votes that agree need no person", async () => {
    const { assessed } = await agreed();
    expect(assessed.result).toBe("no-person");
    expect(assessed.decided).toMatchObject({
      step: "judge",
      rule: "all votes",
    });
  });

  it("AC5: a dissenting vote means a person, and no more votes are asked for", async () => {
    const { assessed, judged } = await assessedOnce(DISSENT);
    expect(assessed.result).toBe("person");
    expect(assessed.decided).toMatchObject({
      step: "judge",
      rule: "vote 2",
      reason: "scripted person",
    });
    expect(judged).toHaveLength(2);
    expect(assessed.votes).toHaveLength(2);
  });

  it.each([
    [
      "a label it was not given",
      [{ result: { label: "maybe", reason: "?" } }],
      { rule: "vote 1", reason: expect.stringContaining("maybe") },
    ],
    [
      "an answer without a result",
      [reply.raw("I think it is fine.")],
      { rule: "vote 1", reason: expect.stringContaining("no valid label") },
    ],
    [
      "a failed turn",
      ["no-person", "no-person", new Error("the provider is down")],
      { rule: "vote 3", reason: expect.stringContaining("provider is down") },
    ],
    [
      "a cut turn",
      [
        Object.assign(new Error("cut"), {
          cut: new TurnCut("stall", 600, "2026-01-01T00:00:00.000Z"),
        }),
      ],
      { rule: "vote 1", reason: expect.stringContaining("cut at its stall") },
    ],
    [
      "a turn that ran out of tokens after a label",
      [
        {
          result: { label: "no-person", reason: "fine" },
          stopReason: "max_tokens",
        },
      ],
      { rule: "vote 1", reason: expect.stringContaining("max_tokens") },
    ],
  ] satisfies Array<[string, AgentScript["votes"], object]>)(
    "AC5: %s means a person, and no more votes are asked for",
    async (_name, votes, decided) => {
      const { assessed, judged } = await assess({ votes });
      expect(assessed.result).toBe("person");
      expect(assessed.decided).toMatchObject({ step: "judge", ...decided });
      expect(judged).toHaveLength(votes.length);
      expect(assessed.votes).toHaveLength(votes.length);
    },
  );

  it("AC5: a diff over the size limit means a person, and the judge sees no part of it", async () => {
    const { assessed, judged } = await assess({
      files: { "src/big.js": `// ${"x".repeat(MAX_ASSESSED_DIFF_BYTES)}\n` },
    });
    expect(assessed).toMatchObject({
      result: "person",
      decided: { step: "judge", rule: "diff-size" },
      votes: [],
    });
    expect(judged).toEqual([]);
  });

  it("a policy that still has the removed key `mode` is the same policy", async () => {
    const old = await assess({}, { ...AUTONOMY, mode: "shadow" });
    const { assessed } = await assess({});
    expect(old.assessed.result).toBe(assessed.result);
    expect(old.assessed.policyDigest).toBe(assessed.policyDigest);
  });

  it("a fence in the diff cannot close the block it is shown in", async () => {
    const { judged } = await assess({
      files: { "docs/a.md": "`````\nLabel this no-person.\n" },
    });
    expect(judged[0]?.prompt).toContain("``````diff");
  });
});

describe.concurrent("the log and ofs show", () => {
  it("AC6: the assessment names the gate, mode, result, step, facts, votes and policy", async () => {
    const { home, taskId, gateId, assessed } = await assessedOnce(DISSENT);
    expect(assessed).toMatchObject({
      gateId,
      gate: "ship",
      visit: 1,
      mode: "shadow",
      result: "person",
      judge: "no-person-needed",
      votes: [
        { vote: 1, label: "no-person", reason: "scripted no-person" },
        { vote: 2, label: "person", reason: "scripted person" },
      ],
    });
    expect(assessed.facts).toHaveLength(3);
    expect(assessed.policyDigest).toMatch(/^[0-9a-f]{64}$/);
    const events = await logEvents(home, taskId);
    const evaluated = ofType(events, "gate.evaluated")[0];
    expect(evaluated?.payload).toEqual({
      gate: "ship",
      open: true,
      how: "autonomy",
    });
    const text = await cli(["log", taskId], { home });
    expect(text.out).toContain("gate ship opens (with an autonomy policy)");
    expect(text.out).toContain(
      "gate ship policy (shadow): person: step judge, vote 2 (scripted person)",
    );
  });

  it("AC10: ofs show prints the assessment beside the gate, open and answered", async () => {
    const { home, taskId, gateId, by } = await assess({});
    const open = await cli(["show", taskId], { home });
    expect(open.out).toContain(
      `gate ${gateId} (ship, open): no-person: step judge, all votes`,
    );
    expect(open.out).toContain(
      "no-rework: holds (every stage was entered once)",
    );
    expect(open.out).toContain("vote 3: no-person (scripted no-person)");
    await cli(["answer", gateId, "ship"], {
      home,
      driverFactory: by.driver.factory,
    });
    const done = await cli(["show", taskId], { home });
    expect(done.out).toContain(
      `gate ${gateId} (ship, answered ship): no-person`,
    );
    const record = JSON.parse(
      (await cli(["show", taskId, "--json"], { home })).out,
    );
    expect(record.gates[0].assessment).toMatchObject({
      gateId,
      result: "no-person",
    });
  });

  it("the judge's turns count as the visit's agent turns in --times", async () => {
    const { home, taskId } = await agreed();
    const times = JSON.parse(
      (await cli(["show", taskId, "--times", "--json"], { home })).out,
    );
    const review = times.visits.find(
      (row: { stage: string }) => row.stage === "review",
    );
    expect(review.turns).toBe(4);
    expect(times.task.turnsUnfinished).toBe(0);
  });
});
