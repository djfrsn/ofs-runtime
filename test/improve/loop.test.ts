/**
 * The follow-up evals on real logs (the CLI with the scripted fake agent, no model): a review
 * loop is one pattern and the proposing agent is given the reviewer's output of each visit; a
 * denied tool call groups by tool and place and its path appears in no pattern; a roll-up can be
 * proposed on, with a problem of every member.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FactoryImproveReport } from "../../src/improve/read.js";
import type { Pattern } from "../../src/improve/patterns.js";
import { casesOf, proposalRequest } from "../../src/improve/request.js";
import {
  cli,
  fakeDrivers,
  present,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import { LOOP_NAME, loopRules, writeLoopFactory } from "./loop-helpers.js";

const temp = useTemp();
/** A path planted in a denied tool call: it must reach no pattern id, key or label. */
const PLANTED = "/planted/abs-ZQ7/agent/tool-results";
const COMMANDS = ["cat a.txt", "rm -rf b", "sed -n 1p 'c d.txt'"];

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
                command: COMMANDS[i]!,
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

/** The request of the task that would propose for the pattern. */
const requestFor = (pattern: Pattern): string =>
  proposalRequest(pattern, { earlier: [], prefix: "factory/" });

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
});

describe("the request for a proposal on a real loop log", () => {
  it("holds the reviewer's accepted output of each visit that sent the work back", async () => {
    const { home } = await setup();
    const loop = present(
      (await report(home)).patterns.find((p) => p.key.kind === "rework"),
      "the loop",
    );
    const request = requestFor(loop);
    expect(request).toContain("4 signals from 3 tasks");
    expect(request).toContain("in `factory/` of its repository");
    for (const visit of [1, 2])
      expect(request).toContain(
        `  > review's accepted output (visit ${visit}): { "approved": false, "findings": "visit ${visit}: the error message is missing" }`,
      );
    expect(request).toContain("edge taken: The reviewer asked for changes.");
    expect(request.match(/review's accepted output/g)).toHaveLength(4);
  });

  it("holds a problem of every member of a roll-up, and each is a case", async () => {
    const { home } = await setup();
    const roll = present(
      (await report(home)).patterns.find((p) => p.rollup),
      "the roll-up",
    );
    expect(roll.rollup?.members).toHaveLength(5);
    const request = requestFor(roll);
    for (const c of COMMANDS) expect(request).toContain(`  > ${c}`);
    expect(request).toContain(`  > Read ${PLANTED}/r0x9q.txt (1 - 5000)`);
    const cases = casesOf(roll);
    expect(cases.map((c) => c.event).toSorted()).toEqual(
      roll.eventIds.toSorted(),
    );
    expect(JSON.stringify(cases)).not.toContain("/planted");
  });
});
