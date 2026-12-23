/**
 * What the parts of an autonomy policy are given, from answers of the shapes the server will have
 * (`src/ui/server/api/autonomy-types.ts`). No server gives them yet: these are made up.
 */
import { expect, test } from "vitest";
import {
  isReady,
  keptClosed,
  metersOf,
  noPersonOf,
  panelOf,
  readAssessments,
  readPolicy,
  recordedFor,
  replayOf,
  rowsOf,
  sourceText,
  statsOf,
  stepsOf,
} from "./autonomy-read.ts";
import {
  ENFORCED,
  NOW,
  POLICY,
  POLICY_ENFORCING,
  POLICY_MISSED,
  SHADOW,
  SHADOW_SPLIT,
  SHADOW_STOPPED,
  TASK_ASSESSMENTS,
} from "./seed-autonomy.ts";

const one = (view: unknown) => {
  const [read] = readAssessments({ assessments: [view] });
  if (read === undefined) throw new Error("not read");
  return read;
};
const policy = (view: unknown) => {
  const read = readPolicy(view);
  if (read === undefined) throw new Error("not read");
  return read;
};

test("every made-up answer is read whole, and an assessment this version cannot read is left out alone", () => {
  expect(readAssessments(TASK_ASSESSMENTS)).toEqual(
    TASK_ASSESSMENTS.assessments,
  );
  expect(readPolicy(POLICY)).toEqual(POLICY);
  expect(readPolicy(POLICY_MISSED)).toEqual(POLICY_MISSED);
  expect(
    readAssessments({ assessments: [SHADOW, { ...SHADOW, says: "maybe" }, 3] }),
  ).toHaveLength(1);
  expect(readAssessments({ assessments: "none" })).toEqual([]);
  expect(readAssessments(undefined)).toEqual([]);
  expect(readPolicy({ ...POLICY, mode: "off" })).toBeUndefined();
});

test("of a task's assessments, an open gate shows the one that only recorded, and the stages the ones that kept a gate closed", () => {
  const all = readAssessments(TASK_ASSESSMENTS);
  expect(recordedFor(all, "ship")?.mode).toBe("shadow");
  expect(recordedFor(all, "plan")).toBeUndefined();
  expect(keptClosed(all).map(({ mode }) => mode)).toEqual(["enforce"]);
  // One that only recorded never reads as a gate nobody was asked at.
  expect(keptClosed([one(SHADOW)])).toEqual([]);
});

test("the steps of an assessment where all agree: every fact holds, and each vote is a card with how long it took", () => {
  const steps = stepsOf(one(SHADOW), "full");
  expect(steps.map(({ name, state }) => [name, state])).toEqual([
    ["Preconditions", "pass"],
    ["Always a person", "pass"],
    ["Judge", "pass"],
  ]);
  expect(steps[0]?.facts).toHaveLength(4);
  expect(steps[2]?.chip).toEqual({
    text: "3 of 3 no-person",
    says: "no-person",
  });
  expect(steps[2]?.votes?.map(({ name, took }) => [name, took])).toEqual([
    ["Vote 1", "4.1s"],
    ["Vote 2", "3.8s"],
    ["Vote 3", "4.4s"],
  ]);
});

test("a step that sends the change to a person says so, and the steps after it were not asked", () => {
  const stopped = stepsOf(one(SHADOW_STOPPED), "full");
  expect(stopped.map(({ state }) => state)).toEqual([
    "pass",
    "person",
    "skipped",
  ]);
  expect(stopped[1]?.facts.filter(({ holds }) => !holds)).toEqual([
    {
      name: "dependencyChange",
      holds: false,
      words: "package.json changed: one dependency added",
    },
  ]);
  expect(stopped[2]).toMatchObject({ how: "not asked", facts: [] });
  expect(panelOf(one(SHADOW_STOPPED))).toMatchObject({
    says: "person",
    note: "Stopped at step 2 (dependencyChange): the later steps were not asked.",
  });

  const split = panelOf(one(SHADOW_SPLIT));
  expect(split.steps.map(({ state }) => state)).toEqual([
    "pass",
    "pass",
    "person",
  ]);
  expect(split.steps[2]?.chip).toEqual({
    text: "2 of 3 no-person",
    says: "person",
  });
  expect(split.note).toContain("2 of 3 no-person");
});

test("the panel of a gate that still opens counts the answers the policy has and needs", () => {
  expect(panelOf(one(SHADOW))).toMatchObject({
    scorer: "no-person-needed",
    gate: "ship",
    says: "no-person",
    labelled: 14,
    needed: 20,
    missLimit: 5,
  });
});

test("the card of a gate the policy kept closed says when, by how many votes, and under which record", () => {
  const card = noPersonOf(one(ENFORCED), NOW);
  expect(card).toMatchObject({
    gate: "ship",
    votes: "3 of 3 votes",
    ago: "6m ago",
    labelled: 23,
    misses: 0,
    digest: "a3f91c",
  });
  // Each vote is a line here, and the judge's line says how they went and which model.
  expect(card.steps[2]).toMatchObject({ how: "3 of 3 no-person · haiku-5.5" });
  expect(card.steps[2]?.facts.map(({ name }) => name)).toEqual([
    "vote 1",
    "vote 2",
    "vote 3",
  ]);
  expect(card.steps[2]?.votes).toBeUndefined();
});

test("the numbers of a record, and whether it lets the policy keep a gate closed", () => {
  const shadow = policy(POLICY);
  expect(isReady(shadow)).toBe(false);
  expect(statsOf(shadow, NOW)).toEqual([
    {
      label: "Labelled samples",
      value: "14",
      unit: "/ 20",
      note: "6 more answers to a ship gate",
    },
    {
      label: "Misses",
      value: "0",
      good: "0% of 9 no-person calls",
      note: "limit 5% for enforce",
    },
    {
      label: "Agreement",
      value: "86%",
      note: "12 of 14 labels match the policy",
    },
    {
      label: "Policy digest",
      value: "a3f91c",
      mono: true,
      note: "changed 12d ago · editing resets the record",
    },
  ]);
  expect(
    metersOf(shadow).map(({ said, share, limit, chip }) => [
      said,
      share,
      limit,
      chip?.text,
    ]),
  ).toEqual([
    ["14 of 20", 70, 100, "6 to go"],
    ["0 of 9 no-person calls", 1, 5, "Within limit"],
  ]);
  expect(
    metersOf(shadow, "small").map(({ label, said }) => [label, said]),
  ).toEqual([
    ["Labelled answers", "14 / 20"],
    ["Misses", "0 of 9"],
  ]);

  expect(isReady(policy(POLICY_ENFORCING))).toBe(true);
  // Enough answers, and too many of them misses: not ready, and it says which number is over.
  const missed = policy(POLICY_MISSED);
  expect(isReady(missed)).toBe(false);
  expect(statsOf(missed, NOW)[1]?.good).toBeUndefined();
  expect(metersOf(missed).map(({ tone, chip }) => [tone, chip?.text])).toEqual([
    [undefined, "Enough"],
    ["fail", "Over the limit"],
  ]);
});

test("the rows of a record: a miss only where the policy said no person, and an older policy's row is marked", () => {
  const rows = rowsOf(policy(POLICY), NOW);
  expect(
    rows.map(({ by, says, answer, miss, older }) => [
      by,
      says,
      answer,
      miss,
      older,
    ]),
  ).toEqual([
    ["Judge · 3 of 3", "no-person", "ship", false, undefined],
    ["Judge · 3 of 3", "no-person", "ship", false, undefined],
    ["Step 1 · no-rework", "person", "rework", null, undefined],
    ["Step 2 · dependencyChange", "person", "ship", null, undefined],
    ["Judge · 3 of 3", "no-person", "ship", false, undefined],
    ["Judge · 2 of 3", "person", "rework", null, undefined],
    ["Step 2 · factory/**", "person", "ship", null, undefined],
    ["Judge · 3 of 3", "no-person", "rework", true, "7c2e04"],
  ]);
  expect(rows[0]?.when).toBe("3h ago");
  expect(new Set(rows.map(({ id }) => id)).size).toBe(rows.length);
  // A gate nobody has answered yet is no miss and no agreement.
  expect(rowsOf(policy(POLICY_MISSED), NOW)[1]).toMatchObject({ miss: null });
  expect(rowsOf(policy(POLICY_MISSED), NOW)[1]?.answer).toBeUndefined();
});

test("a replay says how many would have gone on alone and what sent the others; none where it never ran", () => {
  expect(replayOf(policy(POLICY), NOW)).toEqual({
    tasks: 31,
    wouldSkip: 12,
    when: "Last replay 1h ago · digest a3f91c",
    note: "Of the 19: step 1 sent 11 (7 for no-rework), step 2 sent 8 (5 for dependencyChange). The 12 still need the judge's votes.",
  });
  expect(replayOf(policy(POLICY_MISSED), NOW)).toBeUndefined();
});

test("where a setting is written is a file's name and a line, never a folder of this machine", () => {
  expect(sourceText({ file: "factory.yaml", line: 83 })).toBe(
    "factory.yaml:83",
  );
  expect(
    sourceText({ file: "/home/someone/factory/factory.yaml", line: 7 }),
  ).toBe("factory.yaml:7");
});
