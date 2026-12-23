/** The facts a policy may require, each from a log alone, and the "always a person" rules over a diff. */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { requiredFacts } from "../../src/autonomy/facts.js";
import { firstNever } from "../../src/autonomy/never.js";
import type { RequireFact } from "../../src/autonomy/types.js";
import {
  newEvent,
  type NewEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import type { DiffStats } from "../../src/review/risk.js";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-facts-")));
const store = Store.open(
  { name: "facts", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
/** Whether the fact holds on a log of these events, and what it says. */
function fact(name: RequireFact, events: NewEvent[]) {
  n += 1;
  const taskId = `t-fact${String(n).padStart(3, "0")}`;
  const stored = store.append(taskId, events, { runId: rootRunId(taskId) });
  const [found] = requiredFacts([name], stored);
  if (found === undefined) throw new Error("no fact");
  return found;
}

const text = { sha256: "0".repeat(64), size: 0 };
const at = (stage: string) => ({ stage });

const check = (passed: boolean, attempt = 1) =>
  newEvent(
    "check.ran",
    {
      visit: 1,
      attempt,
      name: "test",
      command: "npm test",
      passed,
      exitCode: passed ? 0 : 1,
      timedOut: false,
      durationMs: 1,
      output: text,
    },
    at("implement"),
  );

describe("checks-passed-first-run", () => {
  it("holds only when checks ran and none ever failed", () => {
    const name = "checks-passed-first-run";
    expect(fact(name, [check(true), check(true)]).holds).toBe(true);
    expect(fact(name, [check(false), check(true, 2)])).toMatchObject({
      holds: false,
      detail: "1 of 2 check runs failed, the first one in stage implement",
    });
    expect(fact(name, []).holds).toBe(false);
  });
});

describe("no-rework", () => {
  it("does not hold once a stage was entered twice", () => {
    const visit = (stage: string, count: number) =>
      newEvent("visit.counted", { visit: count, maxVisits: 3 }, at(stage));
    const once = [visit("implement", 1), visit("review", 1)];
    expect(fact("no-rework", once).holds).toBe(true);
    expect(
      fact("no-rework", [...once, visit("implement", 2), visit("review", 1)]),
    ).toMatchObject({
      holds: false,
      detail: "stage implement was entered 2 times",
    });
  });
});

describe("review-approved", () => {
  const risk = newEvent(
    "risk.computed",
    {
      visit: 1,
      tier: "medium",
      mechanicalTier: "medium",
      declaredTier: null,
      modelTier: null,
      reasons: [],
    },
    at("review"),
  );
  const result = (verdict: string, visit = 1, more = {}) =>
    newEvent(
      "output.accepted",
      { visit, attempt: 1, outputs: { verdict, findings: [], ...more } },
      at("review"),
    );
  const commit = (stage: string) =>
    newEvent(
      "workspace.committed",
      {
        visit: 1,
        repository: "example-test/app",
        dir: "app",
        commit: "b".repeat(40),
        paths: [],
        pathCount: 0,
      },
      at(stage),
    );

  it("takes the last review of every review stage, on the change as it is", () => {
    const holds = (events: NewEvent[]) => fact("review-approved", events).holds;
    expect(holds([commit("implement"), risk, result("approved")])).toBe(true);
    expect(
      holds([risk, result("changes_requested"), result("approved", 2)]),
    ).toBe(true);
    expect(holds([risk, result("changes_requested")])).toBe(false);
    expect(holds([risk])).toBe(false);
    expect(holds([])).toBe(false);
    expect(holds([risk, result("approved"), commit("implement")])).toBe(false);
  });

  it("a review the runtime skipped for low risk is no approval", () => {
    const skipped = newEvent(
      "review.skipped",
      { visit: 1, tier: "low", reason: "low risk" },
      at("review"),
    );
    expect(
      fact("review-approved", [
        risk,
        skipped,
        result("approved", 1, { skipped: true }),
      ]),
    ).toMatchObject({
      holds: false,
      detail: "review stage review was skipped",
    });
  });
});

describe("criteria-proven", () => {
  const HEAD = "b".repeat(40);
  const plan = newEvent(
    "proof.plan.recorded",
    {
      visit: 1,
      planDigest: "9".repeat(64),
      gate: "approve-plan",
      approve: ["approve"],
      plan: {
        criteria: ["AC1", "AC2"].map((id) => ({
          id,
          text: id,
          proof: { type: "command", run: "true" },
        })),
      },
      unproven: [],
      commands: [],
    },
    at("plan"),
  );
  const approved = newEvent(
    "proof.plan.approved",
    {
      planDigest: "9".repeat(64),
      planStage: "plan",
      planVisit: 1,
      gateId: "g-aaaaaa",
      gate: "approve-plan",
      choice: "approve",
      by: "human",
    },
    at("plan"),
  );
  const evidence = (
    criterion: string,
    status: PayloadMap["proof.evidence.collected"]["status"],
  ) =>
    newEvent(
      "proof.evidence.collected",
      {
        visit: 1,
        attempt: 1,
        planDigest: "9".repeat(64),
        criterion,
        text: criterion,
        type: "command",
        status,
        reason: "scripted",
        repository: "example-test/app",
        baseCommit: "a".repeat(40),
        headCommit: HEAD,
        runs: [],
        files: [],
      },
      at("implement"),
    );
  const ended = (headCommit: string) =>
    newEvent("stage.ended", { visit: 1, headCommit }, at("implement"));
  const both = [evidence("AC1", "passed"), evidence("AC2", "passed")];
  const holds = (events: NewEvent[]) => fact("criteria-proven", events).holds;

  it("holds when the runtime proved every criterion of the approved plan", () => {
    expect(holds([plan, approved, ...both, ended(HEAD)])).toBe(true);
  });

  it.each([
    ["there is no plan", []],
    ["the plan is not approved", [plan, ...both]],
    [
      "a criterion has no evidence",
      [plan, approved, evidence("AC1", "passed")],
    ],
    [
      "a criterion failed",
      [plan, approved, evidence("AC1", "passed"), evidence("AC2", "failed")],
    ],
    [
      "a proof's test file was changed",
      [
        plan,
        approved,
        ...both,
        newEvent(
          "proof.tamper.flagged",
          {
            visit: 1,
            attempt: 1,
            criterion: "AC1",
            repository: "example-test/app",
            file: "test/a.test.js",
            change: "modified",
            baseCommit: "a".repeat(40),
            headCommit: HEAD,
          },
          at("implement"),
        ),
      ],
    ],
    [
      "work was committed after the evidence",
      [plan, approved, ...both, ended("c".repeat(40))],
    ],
  ] satisfies Array<[string, NewEvent[]]>)(
    "does not hold when %s",
    (_name, events) => {
      expect(holds(events)).toBe(false);
    },
  );
});

const diff = (...paths: string[]): DiffStats => ({
  available: true,
  files: paths.map((path) => ({ path, added: 5, removed: 5 })),
});

describe("never rules", () => {
  it.each([
    "package.json",
    "app/pnpm-lock.yaml",
    "requirements-dev.txt",
    "Cargo.lock",
    "go.mod",
    "service/build.gradle.kts",
    "src/App.csproj",
    ".gitmodules",
  ])("dependencyChange matches %s", (path) => {
    expect(
      firstNever([{ dependencyChange: true }], diff("src/a.ts", path), []),
    ).toEqual({ rule: "rule 1", reason: `dependency file ${path} changed` });
  });

  it("dependencyChange: false matches a change without a dependency file", () => {
    const rules = [{ dependencyChange: false }];
    expect(firstNever(rules, diff("src/a.ts"), [])).toBeDefined();
    expect(firstNever(rules, diff("package.json"), [])).toBeUndefined();
  });

  it("a rule matches only when every condition it sets holds", () => {
    const rules = [
      { paths: ["src/**"], minDiffLines: 20, dependencyChange: true },
    ];
    expect(firstNever(rules, diff("src/a.ts", "src/b.ts"), [])).toBeUndefined();
    expect(firstNever(rules, diff("src/a.ts"), [])).toBeUndefined();
    expect(firstNever(rules, diff("src/a.ts", "go.sum"), [])).toEqual({
      rule: "rule 1",
      reason:
        "src/a.ts matches src/**; 20 changed lines >= 20; dependency file go.sum changed",
    });
  });
});
