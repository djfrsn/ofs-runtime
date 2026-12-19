/**
 * The follow-up evals on real logs (the CLI with the scripted fake agent, no model): a review
 * loop is one pattern and the session sees the reviewer's output of each visit; a denied tool
 * call groups by tool and place and its path appears in no pattern; a roll-up can be proposed on
 * and dismissing it uses its members' signals.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { FactoryImproveReport } from "../../src/improve/read.js";
import type { ProposalRecord } from "../../src/improve/records.js";
import type { TurnRequest } from "../../src/model/types.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { LOOP_NAME, loopRules, writeLoopFactory } from "./loop-helpers.js";

const temp = useTemp();
/** A path planted in a denied tool call: it must reach no pattern id, key or label. */
const PLANTED = "/planted/abs-ZQ7/agent/tool-results";
const COMMANDS = ["cat a.txt", "rm -rf b", "sed -n 1p 'c d.txt'"];

const IMPROVE: FakeRule = {
  kind: "stage",
  stage: "improve",
  reply: reply.done(
    {
      summary: "Ask the implementer for the error message up front.",
      changes: [
        {
          file: "workers/implementer/worker.md",
          why: "the reviewer kept asking for it",
          prevents: "the review loop",
        },
      ],
    },
    {
      files: {
        "workers/implementer/worker.md":
          "---\ndescription: Implements changes.\n---\nYou implement changes. Always add an error message and a test.\n",
      },
    },
  ),
};

async function setup(): Promise<{ home: string; tasks: string[] }> {
  const home = temp("home");
  const factory = writeLoopFactory(join(temp("plain"), "factory"));
  expect((await cli(["register", factory], { home })).code).toBe(0);
  const tasks: string[] = [];
  for (const [i, rounds] of [1, 1, 2].entries()) {
    const rules = loopRules({
      rounds,
      implementCalls: (visit, cwd) =>
        visit === 1
          ? [
              {
                kind: "read",
                title: `Read ${cwd}/src/app.ts`,
                permission: "denied",
              },
              {
                kind: "read",
                title: `Read ${PLANTED}/r${i}x9q.txt (1 - 5000)`,
                permission: "denied",
              },
              {
                kind: "execute",
                title: "Terminal",
                command: COMMANDS[i] as string,
                permission: "denied",
              },
            ]
          : [],
    });
    const run = await cli(["run", `request ${i}`, "--factory", LOOP_NAME], {
      home,
      driverFactory: fakeDrivers(rules).factory,
    });
    expect(run.code, run.err).toBe(0);
    tasks.push(taskIdFrom(run.out));
  }
  return { home, tasks };
}

async function report(home: string): Promise<FactoryImproveReport> {
  const r = await cli(
    ["improve", "--report", "--json", "--factory", LOOP_NAME],
    { home },
  );
  expect(r.code, r.err).toBe(0);
  return JSON.parse(r.out) as FactoryImproveReport;
}

async function improve(
  home: string,
  pattern: string,
): Promise<{ record: ProposalRecord; prompt: string }> {
  const drivers = fakeDrivers([IMPROVE]);
  const r = await cli(
    ["improve", "--json", "--factory", LOOP_NAME, "--pattern", pattern],
    { home, driverFactory: drivers.factory },
  );
  expect(r.code, r.err).toBe(0);
  const calls = drivers.calls().filter((c) => c.meta.stage === "improve");
  return {
    record: (JSON.parse(r.out) as { proposal: ProposalRecord }).proposal,
    prompt: (calls[0] as TurnRequest).prompt,
  };
}

describe("improve on a real loop log", () => {
  it("one pattern per loop, tool denials by tool and place, and a roll-up of the stage", async () => {
    const { home, tasks } = await setup();
    const r = await report(home);
    const rows = r.patterns.map((p) => [
      p.label,
      p.count,
      p.taskIds,
      p.candidate,
      p.why ?? null,
    ]);
    expect(rows.slice(0, 2)).toEqual([
      [
        "permission denied, every kind together (stage implement) [roll-up of 5 patterns]",
        9,
        tasks,
        true,
        "rollup",
      ],
      [
        "work sent back: review -> implement (stage review)",
        4,
        tasks,
        true,
        "threshold",
      ],
    ]);
    // Ties are ordered by id. A read in the task's own workspace (its real path) is inside.
    expect(rows.slice(2, 4).toSorted()).toEqual([
      [
        "permission denied: tool Read, inside the workspace (stage implement, worker implementer)",
        3,
        tasks,
        true,
        "threshold",
      ],
      [
        "permission denied: tool Read, outside the workspace (stage implement, worker implementer)",
        3,
        tasks,
        true,
        "threshold",
      ],
    ]);
    expect(rows.slice(4).toSorted()).toEqual([
      [
        "permission denied: cat (stage implement, worker implementer)",
        1,
        [tasks[0]],
        false,
        null,
      ],
      [
        "permission denied: rm (stage implement, worker implementer)",
        1,
        [tasks[1]],
        false,
        null,
      ],
      [
        "permission denied: sed (stage implement, worker implementer)",
        1,
        [tasks[2]],
        false,
        null,
      ],
    ]);
    expect(
      r.patterns.some((p) => p.label.startsWith("stage entered again")),
    ).toBe(false);
    // The text report lists a roll-up's largest members with their counts.
    const text = await cli(["improve", "--report", "--factory", LOOP_NAME], {
      home,
    });
    expect(text.out).toMatch(
      /\[roll-up of 5 patterns\]\n {6}tasks: .*\n {6}largest: permission denied: tool Read, (inside|outside) the workspace \(3\); permission denied: tool Read, (inside|outside) the workspace \(3\); permission denied: \w+ \(1\)/,
    );
  });

  it("a planted path is in no pattern id, key or label, in the text or the JSON report; only in signals under `target`", async () => {
    const { home } = await setup();
    const text = await cli(["improve", "--report", "--factory", LOOP_NAME], {
      home,
    });
    expect(text.code).toBe(0);
    expect(text.out).not.toContain("/planted");
    const json = await cli(
      ["improve", "--report", "--json", "--factory", LOOP_NAME],
      { home },
    );
    const parsed = JSON.parse(json.out) as FactoryImproveReport;
    // The path is in the log's signals (so the test means something) ...
    expect(json.out).toContain(PLANTED);
    // ... only under a signal's `target`.
    const withoutTargets = JSON.stringify(parsed, (k, v: unknown) =>
      k === "target" ? undefined : v,
    );
    expect(withoutTargets).not.toContain("/planted");
    const targets = parsed.patterns
      .flatMap((p) => p.signals)
      .map((s) => s.target ?? "");
    expect(targets.filter((t) => t.includes(PLANTED))).toHaveLength(6); // 3 in their pattern, 3 again in the roll-up
  });

  it("the loop's session gets the reviewer's accepted output of each visit that sent the work back", async () => {
    const { home } = await setup();
    const loop = (await report(home)).patterns.find(
      (p) => p.key.kind === "rework",
    );
    const { record, prompt } = await improve(home, loop?.id as string);
    expect(record.state).toBe("open");
    expect(prompt).toContain(
      "work sent back: review -> implement (stage review): 4 signals from 3 tasks",
    );
    expect(prompt).toContain(
      `review's accepted output (visit 1): { "approved": false, "findings": "visit 1: the error message is missing" }`,
    );
    expect(prompt).toContain(
      `review's accepted output (visit 2): { "approved": false, "findings": "visit 2: the error message is missing" }`,
    );
    expect(prompt).toContain("edge taken: The reviewer asked for changes.");
    expect(prompt.match(/review's accepted output/g)).toHaveLength(4);
  });

  it("a roll-up can be proposed on; the session sees every member; dismissing it uses the members too", async () => {
    const { home } = await setup();
    const roll = (await report(home)).patterns.find((p) => p.rollup);
    const { record, prompt } = await improve(home, roll?.id as string);
    expect(record.pattern).toMatchObject({
      id: roll?.id,
      why: "rollup",
      count: 9,
    });
    expect(record.pattern.rollup?.members).toHaveLength(5);
    for (const c of COMMANDS) expect(prompt).toContain(`target: ${c}`);
    expect(prompt).toContain(`target: Read ${PLANTED}/r0x9q.txt (1 - 5000)`);
    expect(prompt).toContain("This is a roll-up of 5 patterns");
    // While it is open its members count as having a proposal: the next pick is the loop, not a member.
    const open = await report(home);
    for (const id of record.pattern.rollup?.members ?? [])
      expect(open.openProposals[id]).toEqual([record.id]);
    const next = fakeDrivers([IMPROVE]);
    const picked = await cli(["improve", "--json", "--factory", LOOP_NAME], {
      home,
      driverFactory: next.factory,
    });
    expect(
      (JSON.parse(picked.out) as { proposal: ProposalRecord }).proposal.pattern
        .key.kind,
    ).toBe("rework");
    expect(
      (
        await cli(["improve", "dismiss", record.id, "--factory", LOOP_NAME], {
          home,
        })
      ).code,
    ).toBe(0);
    const after = await report(home);
    expect(after.excluded.used).toBe(9);
    expect(after.patterns.map((p) => p.key.kind)).toEqual(["rework"]);
  });
});
