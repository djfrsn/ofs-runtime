/**
 * `GET /api/measure` over the fixture home: one row per scorer with the state of its agreement
 * record, its pass rate and its last verdicts; the benchmark runs, newest first; the run it shows
 * with its cells, its chart and the judge's cost apart; and that it refuses anything but a GET on
 * its own loopback Host, and survives a run file it cannot read.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { COST_NOT_REPORTED } from "../../src/numbers/index.js";
import { MARKUP_SCRIPT } from "../../src/ui/fixture/make-fixture-home.js";
import type { Json } from "../../src/model/types.js";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  idOf,
  itemAt,
  objectOf,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const measure = (query = ""): Promise<MeasureResponse> =>
  json<MeasureResponse>(port, `/api/measure${query}`);
const scorerOf = (m: MeasureResponse, slug: string) =>
  m.scorers.find((s) => s.slug === slug);

/** What the judge of a hand-written trial said. */
interface HandWrittenJudge {
  validated: boolean;
  label?: string;
  passed?: boolean;
  notRun?: string;
  usage?: { costUsd: number };
}

/** A passing trial of configuration "one" on task "only", as a benchmark report records it. */
const handWrittenTrial = (trialNo: number, judge: HandWrittenJudge) => ({
  configuration: "one",
  task: "only",
  trial: trialNo,
  outcome: "pass",
  ran: true,
  checks: [],
  judge,
  turns: 1,
  usage: {},
  repos: [],
  gateAnswers: [],
  errors: [],
});

describe("GET /api/measure: the scorers", () => {
  it("gives one row per scorer of each factory, with its state, its pass rate and its verdicts", async () => {
    const m = await measure();
    expect(m.now).toBe("2026-03-08T15:00:00.000Z");
    expect(m.factories.map((f) => f.name)).toEqual([
      "storefront",
      "docs-site",
      "release-train",
    ]);
    // Only the docs factory has scorers; both of them judged the same two tasks.
    expect(m.scorers.map((s) => [s.factory.name, s.slug])).toEqual([
      ["docs-site", "clarity"],
      ["docs-site", "docs-quality"],
    ]);
    const quality = scorerOf(m, "docs-quality");
    expect(quality?.name).toBe("Docs quality");
    expect(quality?.verdicts).toBe(2);
    expect(quality?.passed).toBe(2);
    expect(quality?.passRate).toBe(1);
    expect(quality?.last).toHaveLength(2);
    expect(quality?.last[0]?.target).toBe("worker implementer");
    expect(quality?.last[0]?.label).toBe("solid");
    expect(quality?.last[0]?.reason).toMatch(/correct/);
    expect(quality?.last.map((v) => v.taskId).toSorted()).toEqual(
      [
        fixture.manifest.tasks["proof"],
        fixture.manifest.tasks["proofSecond"],
      ].toSorted(),
    );
    // Newest first.
    expect((quality?.last[0]?.at ?? "") >= (quality?.last[1]?.at ?? "")).toBe(
      true,
    );
  });

  it("calls a scorer validated only with an agreement record that passes, and says why either way", async () => {
    const m = await measure();
    const quality = scorerOf(m, "docs-quality");
    expect(quality?.validated).toBe(true);
    expect(quality?.state).toMatch(/meets the thresholds/);
    expect(quality?.agreement).toMatchObject({
      n: 1,
      agreement: 1,
      minSamples: 1,
      minAgreement: 0.5,
    });
    // Kappa is undefined for one pair: reported as null, never as a zero.
    expect(quality?.agreement?.kappa).toBeNull();

    const clarity = scorerOf(m, "clarity");
    expect(clarity?.verdicts).toBe(2);
    expect(clarity?.validated).toBe(false);
    expect(clarity?.agreement).toBeUndefined();
    expect(clarity?.state).toMatch(/no agreement record/);
    expect(clarity?.state).toContain("ofs score agreement");
  });

  it("checks the record’s numbers against its thresholds again, whatever the file claims", async () => {
    const file = join(
      fixture.manifest.home,
      "factories",
      fixture.manifest.factories.docs.id,
      "scorers",
      "docs-quality",
      "agreement.json",
    );
    const parsed: Json = JSON.parse(readFileSync(file, "utf8"));
    const real = objectOf(parsed, file);
    try {
      // The same rubric, but no pair behind it — and a file that claims to be validated anyway.
      writeFileSync(
        file,
        JSON.stringify({
          ...real,
          n: 0,
          agreement: null,
          kappa: null,
          validated: true,
        }),
      );
      const quality = scorerOf(await measure(), "docs-quality");
      expect(quality?.validated).toBe(false);
      expect(quality?.state).toMatch(/does not meet the thresholds/);
      expect(quality?.agreement).toMatchObject({ n: 0, agreement: null });
      // A record with no thresholds in it cannot validate anything either.
      writeFileSync(file, JSON.stringify({ ...real, thresholds: {} }));
      expect(scorerOf(await measure(), "docs-quality")?.state).toMatch(
        /names no thresholds/,
      );
      // Nor can one that does not say which rubric it was computed under.
      const { rubricDigest: _digest, ...noRubric } = real;
      writeFileSync(file, JSON.stringify(noRubric));
      expect(scorerOf(await measure(), "docs-quality")?.state).toMatch(
        /record does not say which rubric/,
      );
    } finally {
      writeFileSync(file, JSON.stringify(real));
    }
    // Put back as it was, the scorer is validated again.
    expect(scorerOf(await measure(), "docs-quality")?.validated).toBe(true);
  });

  it("a score that does not say which rubric it was made under leaves its scorer unvalidated", async () => {
    // Appended as another tool might have written it: a verdict with no rubricDigest. The
    // agreement record can no longer be tied to the scorer's latest score, so it validates nothing.
    const entry = ui.home.factories().find((f) => f.name === "docs-site");
    if (!entry) throw new Error("docs-site");
    const taskId = idOf(fixture.manifest.tasks, "proof");
    const writer = Store.open(
      { name: entry.name, root: entry.path },
      { env: fixture.env },
    );
    try {
      writer.append(
        taskId,
        [
          {
            type: "score.recorded",
            payload: {
              scorer: "Docs quality",
              slug: "docs-quality",
              target: { kind: "worker", name: "implementer" },
              label: "solid",
              score: 1,
              passingScore: 0.75,
              passed: true,
              reason: "No rubric recorded.",
              validated: true,
              attempts: 1,
            },
          } as never,
        ],
        { runId: rootRunId(taskId) },
      );
    } finally {
      writer.close();
    }
    const quality = scorerOf(await measure(), "docs-quality");
    expect(quality?.verdicts).toBe(3);
    expect(quality?.validated).toBe(false);
    expect(quality?.state).toMatch(/latest score does not say which rubric/);
    // The verdict itself is still shown, and still marked unvalidated like every other.
    expect(quality?.last[0]?.reason).toBe("No rubric recorded.");
  });
});

describe("GET /api/measure: the benchmark runs", () => {
  it("lists the runs newest first and shows the newest one as configurations by task", async () => {
    const m = await measure();
    expect(m.runs.length).toBeGreaterThanOrEqual(1);
    expect(m.runs[0]?.suite).toBe("Smoke");
    expect(m.runs[0]?.factory.name).toBe("docs-site");
    expect(m.runs[0]?.problem).toBeUndefined();
    expect(m.runProblem).toBeUndefined();
    const run = m.run;
    if (!run) throw new Error("the newest run is not shown");
    expect(run.runId).toBe(m.runs[0]?.runId);
    expect(run.suite.slug).toBe("smoke");
    expect(run.target).toBe("worker implementer");
    expect(run.configurations.map((c) => c.name)).toEqual([
      "careful",
      "thrifty",
      "fast",
    ]);
    expect(run.tasks.map((t) => t.slug)).toEqual(["hello", "greeting"]);
    // One cell per configuration and task, each with its trials.
    expect(run.cells).toHaveLength(6);
    expect(run.cells.every((c) => c.trials.length === 1)).toBe(true);
    const cell = (configuration: string, task: string) =>
      run.cells.find(
        (c) => c.configuration === configuration && c.task === task,
      )?.trials[0];
    expect(cell("careful", "hello")).toMatchObject({
      outcome: "pass",
      ran: true,
      costUsd: 0.0177,
      judge: "pass, unvalidated",
    });
    expect(cell("thrifty", "greeting")).toMatchObject({
      outcome: "fail",
      ran: true,
      costUsd: 0.0061,
      judge: "fail, unvalidated",
    });
    // The cell the provider refused did not run, and says why.
    const notRun = cell("fast", "greeting");
    expect(notRun?.ran).toBe(false);
    expect(notRun?.outcome).toBe("error");
    expect(notRun?.reason).toMatch(
      /the adapter reported an error on every turn/,
    );
    // The provider's message is passed through as it was written, markup and all; the page shows it as text.
    expect(notRun?.reason).toContain(MARKUP_SCRIPT);
    // A cost no adapter reported is null, never a zero.
    expect(cell("fast", "hello")?.costUsd).toBeNull();
  });

  it("sums each configuration as the report does, and never reports an unreported cost as zero", async () => {
    const run = (await measure()).run;
    if (!run) throw new Error("no run");
    const by = (name: string) =>
      run.configurations.find((c) => c.name === name);
    expect(by("careful")).toMatchObject({
      pass: 2,
      fail: 0,
      codePassRate: 1,
      ran: 2,
      costReported: 2,
    });
    expect(by("careful")?.costUsd).toBeCloseTo(0.0391, 6);
    expect(by("thrifty")).toMatchObject({
      pass: 1,
      fail: 1,
      codePassRate: 0.5,
    });
    expect(by("thrifty")?.costUsd).toBeCloseTo(0.0135, 6);
    expect(by("careful")?.overrides).toBe("implementer: fixture-careful");
    // The configuration whose adapter reported nothing: no cost at all, not zero dollars.
    expect(by("fast")?.costUsd).toBeNull();
    expect(by("fast")?.costReported).toBe(0);
    expect(by("fast")?.ran).toBe(1);
  });

  it("keeps the judge cost apart from the configurations, as the report of ofs bench does", async () => {
    const run = (await measure()).run;
    if (!run) throw new Error("no run");
    expect(run.judgeModel).toBe("fixture-judge");
    expect(run.judge.verdicts).toBe(5);
    expect(run.judge.costReported).toBe(5);
    expect(run.judge.costUsd).toBeCloseTo(0.021, 6);
    // The judge's cost is in none of the configurations' sums.
    const configured = run.configurations.reduce(
      (sum, c) => sum + (c.costUsd ?? 0),
      0,
    );
    expect(configured).toBeCloseTo(0.0526, 6);
  });

  it("draws a point per configuration that reported a cost and lists the others under the chart", async () => {
    const run = (await measure()).run;
    if (!run) throw new Error("no run");
    expect(run.chart.points.map((p) => p.configuration)).toEqual([
      "careful",
      "thrifty",
    ]);
    expect(run.chart.points[1]).toMatchObject({ passRate: 0.5, ran: 2 });
    expect(run.chart.points[1]?.costUsd).toBeCloseTo(0.0135, 6);
    expect(run.chart.omitted).toEqual([
      { configuration: "fast", reason: COST_NOT_REPORTED },
    ]);
  });

  it("shows the run asked for, reports one it does not know, and refuses an id that is not one", async () => {
    const m = await measure();
    const runId = itemAt(m.runs, 0).runId;
    const asked = await measure(`?run=${runId}`);
    expect(asked.run?.runId).toBe(runId);
    expect(asked.runProblem).toBeUndefined();
    const unknown = await measure("?run=b-nosuchrun");
    expect(unknown.run).toBeUndefined();
    expect(unknown.runProblem).toEqual({
      runId: "b-nosuchrun",
      message: "no benchmark run of this id under any registered factory",
    });
    expect((await http(port, "/api/measure?run=../../etc")).status).toBe(400);
    expect((await http(port, "/api/measure?run=")).status).toBe(200);
  });
});

describe("GET /api/measure: the benchmark runs", () => {
  it("counts a judge verdict by its label, and its cost over the turns that reported one", async () => {
    // A run of its own, written by hand: one trial whose judge gave a label and whose adapter
    // reported nothing, and one whose judge gave no label but whose turn cost money. The verdict
    // count follows the labels; the cost follows the turns that reported one.
    const report = {
      schemaVersion: 1,
      runId: "b-judgecount",
      factory: "docs-site",
      suite: {
        slug: "synthetic",
        name: "Synthetic",
        target: { kind: "worker", worker: "implementer" },
      },
      trialsPerTask: 2,
      // Older than the fixture's own run, so it never becomes the one shown by default.
      startedAt: "2026-01-01T00:00:00.000Z",
      endedAt: "2026-01-01T00:01:00.000Z",
      configurations: [{ name: "one", overrides: [], selected: true }],
      tasks: [
        { slug: "only", title: "The only task", selected: true, checks: 1 },
      ],
      trials: [
        handWrittenTrial(1, { validated: false, label: "pass", passed: true }),
        handWrittenTrial(2, {
          validated: false,
          notRun: "the judge gave no valid label",
          usage: { costUsd: 0.0009 },
        }),
      ],
      summary: [
        {
          configuration: "one",
          overrides: [],
          trials: 2,
          ran: 2,
          pass: 2,
          fail: 0,
          judgeOnly: 0,
          needsHuman: 0,
          error: 0,
          notRun: 0,
          codePassRate: 1,
          judge: { passed: 1, judged: 1, rate: 1, validated: false },
          meanDurationMs: 10,
          tokens: { input: 0, output: 0, reported: 0 },
          cost: { usd: 0, reported: 0 },
        },
      ],
    };
    const dir = join(
      fixture.manifest.home,
      "factories",
      fixture.manifest.factories.docs.id,
      "bench",
      "runs",
      "b-judgecount",
    );
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "report.json"), JSON.stringify(report));
    const run = (await measure("?run=b-judgecount")).run;
    if (!run) throw new Error("the run written for this test is not shown");
    // One label, so one verdict — even though that trial's judge reported no usage at all.
    expect(run.judge.verdicts).toBe(1);
    // And the turn that cost money is counted, even though it gave no label.
    expect(run.judge.costReported).toBe(1);
    expect(run.judge.costUsd).toBeCloseTo(0.0009, 6);
    // It is listed, but the fixture's own run is still the one shown by default.
    expect((await measure()).runs.some((r) => r.runId === "b-judgecount")).toBe(
      true,
    );
    expect((await measure()).run?.suite.slug).toBe("smoke");
    rmSync(dir, { recursive: true, force: true });
  });

  it("answers only GET, and only on its own loopback Host", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const r = await http(port, "/api/measure", { method });
      expect(r.status, method).toBe(405);
      expect(r.headers["allow"]).toBe("GET");
    }
    for (const host of [
      "evil.example",
      `evil.example:${port}`,
      `127.0.0.1:${port + 1}`,
    ]) {
      expect((await http(port, "/api/measure", { host })).status, host).toBe(
        403,
      );
    }
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
      expect((await http(port, "/api/measure", { host })).status, host).toBe(
        200,
      );
    }
  });

  it("carries no path of this machine", async () => {
    const body = JSON.stringify(await measure());
    expect(body).not.toContain(fixture.manifest.home);
    expect(body).not.toMatch(/\/Users\/|\/home\/[a-z]/);
  });

  it("a run file it cannot read is listed with the reason, and the readable run is still shown", async () => {
    // Written after the other tests: the broken run joins the list the route already answered for.
    const dir = join(
      fixture.manifest.home,
      "factories",
      fixture.manifest.factories.docs.id,
      "bench",
      "runs",
      "b-brokenrun",
    );
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "report.json"),
      '{"schemaVersion": 1, "runId": "b-brokenrun"',
    );
    const m = await measure();
    const broken = m.runs.find((r) => r.runId === "b-brokenrun");
    expect(broken?.problem).toMatch(/cannot be read/);
    expect(broken?.problem).not.toContain(fixture.manifest.home);
    expect(broken?.configurations).toBe(0);
    // The newest run whose report reads is still the one shown.
    expect(m.run?.suite.slug).toBe("smoke");
    expect(m.scorers.length).toBeGreaterThan(0);
    // Asking for the broken run says why, and answers 200 all the same.
    const asked = await measure("?run=b-brokenrun");
    expect(asked.run).toBeUndefined();
    expect(asked.runProblem?.runId).toBe("b-brokenrun");
    expect(asked.runProblem?.message).toMatch(/cannot be read/);
    // A report that parses but is not a report at all is reported too, never guessed at.
    writeFileSync(join(dir, "report.json"), '"a string"');
    expect(
      (await measure()).runs.find((r) => r.runId === "b-brokenrun")?.problem,
    ).toMatch(/is not a benchmark report/);
    // A run folder with no report file at all names no path of this machine either.
    rmSync(join(dir, "report.json"));
    const gone = (await measure()).runs.find((r) => r.runId === "b-brokenrun");
    expect(gone?.problem).toBe(
      "the report file of this run (report.json) cannot be opened",
    );
    expect(JSON.stringify(gone)).not.toMatch(
      /\/Users\/|\/home\/[a-z]|\/private\//,
    );
  });
});
