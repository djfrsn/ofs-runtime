/**
 * The grades of a scorer that is not validated and a proposal that is a task (docs/improve.md,
 * "Judges"): they are in no request and in no `improvement.asked`, and once a scorer has lost its
 * trust, in nothing that shows a proposal that was made from them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { writeAgreement } from "../../src/measure/agreement.js";
import { JUDGE_READS } from "../../src/measure/judge-reads.js";
import { effectiveScorers } from "../../src/measure/scorers.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { ImproveChangeResponse } from "../../src/ui/server/api/improve-change-types.js";
import type { EventsPageResponse } from "../../src/ui/server/api-types.js";
import { room } from "../app/act-helpers.js";
import { present, useTemp } from "../runtime/helpers.js";
import { proposalFactory, proposes } from "../runtime/proposal-kit.js";

const temp = useTemp("file");

const REASON = "It repeats the code of the neighbour.";
const SCORER =
  "---\nname: Quality\nstages: [implement]\nlabels:\n  - {value: good, score: 1}\n  - {value: bad, score: 0}\npassingScore: 0.5\nx-improve: true\n---\nIs the change good?\n";
const RULES: FakeRule[] = [
  { kind: "stage", stage: "propose", reply: proposes() },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "written first" },
      { files: { "ledger.js": "export const count = 1;\n" } },
    ),
  },
];

/** The kit of proposals with a scorer, three failing grades of two tasks, and its record. */
async function judged() {
  const t = await proposalFactory(temp, {
    rules: RULES,
    prepare: (dir) => {
      mkdirSync(join(dir, "scorers/quality"), { recursive: true });
      writeFileSync(join(dir, "scorers/quality/scorer.md"), SCORER);
    },
  });
  const runtime = openRuntime({ env: t.env, now: t.now });
  const { effective, store } = await runtime.prepare(t.factory);
  const scorer = present(effectiveScorers(effective)[0], "the scorer");
  const { paths } = store;
  await runtime.close();
  const grade = (times: number) =>
    t.wrote(
      () =>
        Array.from({ length: times }, () => ({
          type: "score.recorded" as const,
          context: { model: "judge-large" },
          payload: {
            scorer: "Quality",
            slug: "quality",
            target: { kind: "stage" as const, name: "implement" },
            label: "bad",
            score: 0,
            passingScore: 0.5,
            passed: false,
            reason: REASON,
            // What the event says of the scorer decides nothing.
            validated: true,
            rubricDigest: scorer.rubricDigest,
            attempts: 1,
          },
        })),
      "completed",
    );
  const graded = [await grade(2), await grade(1)];
  /** A record whose person agrees on that many of ten failed tasks. */
  const labelled = (agreed: number) =>
    writeAgreement(paths, {
      schemaVersion: 2,
      scorer: "Quality",
      slug: "quality",
      rubricDigest: scorer.rubricDigest,
      judgeReads: JUDGE_READS,
      passingScore: scorer.passingScore,
      models: [{ model: "judge-large", n: 20 }],
      n: 20,
      failed: { n: 10, agreed },
      passed: { n: 10, agreed: 10 },
      agreement: 1,
      kappa: 1,
      thresholds: scorer.validation,
      validated: true,
      computedAt: "2026-03-04T10:00:00.000Z",
      pairs: [],
      unmatched: [],
    });
  return {
    t,
    labelled,
    tasks: graded.map(({ taskId }) => taskId),
    grades: graded.flatMap(({ events }) => events.map(({ id }) => id)),
  };
}

/** The pattern of the failing grades in the report; undefined when there is none. */
async function pattern(t: Awaited<ReturnType<typeof judged>>["t"]) {
  const { out } = await t.ok("improve", "--report", "--json");
  const report: { patterns: { id: string; key: { kind: string } }[] } =
    JSON.parse(out);
  return report.patterns.find(({ key }) => key.kind === "judge-failed")?.id;
}

const requestOf = (log: readonly OfsEvent[]): string => {
  const created = log.find((e) => e.type === "task.created");
  return created?.type === "task.created" ? created.payload.request : "";
};

it("a scorer that is not validated has no grade in a request or in what was asked", async () => {
  const { t, labelled, tasks, grades } = await judged();
  labelled(7);
  expect(await pattern(t)).toBeUndefined();
  const id = await t.ask();
  const log = t.log(id);
  const [asked] = t.eventsOf(id, "improvement.asked");
  expect(asked?.payload.cases).toHaveLength(3);
  expect(requestOf(log)).toContain("check-failed unit");
  const stored = JSON.stringify(log);
  for (const hidden of [REASON, "judge", ...tasks, ...grades])
    expect(stored).not.toContain(hidden);
  // Nothing else is left to propose for.
  expect((await t.ok("improve")).out).toContain(
    "every candidate already has an open proposal",
  );
});

it("a proposal shows the grades it was made from only while they are trusted", async () => {
  const { t, labelled, tasks, grades } = await judged();
  labelled(8);
  const group = present(await pattern(t), "the pattern of the grades");
  const started: { task: { id: string } } = JSON.parse(
    (await t.ok("improve", "--pattern", group, "--json")).out,
  );
  const { id } = started.task;
  await t.ok("start", "--drain");
  const shown = await t.shown(id);
  expect(shown.asked.cases.map(({ event }) => event).toSorted()).toEqual(
    grades.toSorted(),
  );
  expect((await t.ok("log", id, "--json")).out).toContain(REASON);
  await t.ok("answer", await t.gateOf(id), "approve");
  const change = present(
    t.eventsOf(id, "improvement.approved")[0],
    "the approval",
  ).payload.task;

  labelled(7);
  // The stored logs are complete.
  expect(requestOf(t.log(id))).toContain(REASON);
  expect(JSON.stringify(t.log(change))).toContain(REASON);

  const server = await room(t.home);
  const get = async (path: string) => {
    const sent = await server.get(path);
    expect(sent.status, sent.body).toBe(200);
    return sent.body;
  };
  const of = `factory=${t.factory.id}`;
  const page = await get(`/api/improve/change/${id}?${of}`);
  const one: ImproveChangeResponse = JSON.parse(page);
  expect(one).toMatchObject({ cases: [], hiddenSignals: 3 });
  const events = await get(`/api/task/${id}/events?limit=1000`);
  const listed: EventsPageResponse = JSON.parse(events);
  const asked = listed.events.find((e) => e.type === "improvement.asked");
  expect(asked?.payload).toMatchObject({ cases: [], evidence: [] });

  const shows = (text: string) => ({
    reason: text.includes(REASON),
    grade: text.includes("judge-failed quality"),
    tasks: tasks.filter((task) => text.includes(task)),
  });
  const nothing = { reason: false, grade: false, tasks: [] };
  // Every read of the proposal and of the task that makes its change.
  const said = {
    page,
    events,
    list: await get(`/api/improve?${of}`),
    task: await get(`/api/task/${id}`),
    change: await get(`/api/task/${change}/events?limit=1000`),
    improveList: (await t.ok("improve", "list", "--json")).out,
    improveShow: (await t.ok("improve", "show", id)).out,
    improveShowJson: (await t.ok("improve", "show", id, "--json")).out,
    show: (await t.ok("show", id)).out,
    showJson: (await t.ok("show", id, "--json")).out,
    log: (await t.ok("log", id)).out,
    logJson: (await t.ok("log", id, "--json")).out,
    changeLog: (await t.ok("log", change, "--json")).out,
  };
  for (const [where, text] of Object.entries(said))
    expect({ where, ...shows(text) }).toEqual({ where, ...nothing });
  for (const text of [page, said.improveList, said.improveShowJson])
    for (const event of grades) expect(text).not.toContain(event);
  // The prompt of the agent's turn is there, with a notice in the place of each grade.
  expect(said.logJson).toContain("## Propose one improvement");
  expect(said.logJson).toContain("- (hidden until the scorer is validated)");
  expect(said.improveShow).toContain(
    "3 signals, 3 hidden: grades of a scorer that is not validated",
  );

  // Trusted again, they are there again.
  labelled(8);
  expect((await t.shown(id)).asked.cases).toHaveLength(3);
  expect((await t.ok("log", id, "--json")).out).toContain(REASON);
});
