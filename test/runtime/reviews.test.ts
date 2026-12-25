/**
 * `ofs reviews` and `GET /api/factory/<id>/reviews`: first over a store with the logs of
 * `test/numbers/review-log.ts`, whose times and costs are known, then over a log the executor
 * wrote, where a reviewer and then a person at a gate send the work back.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import type { NewEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import {
  REVIEW_DEFINITIONS,
  type ReviewsReport,
} from "../../src/numbers/index.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { NumbersResponse } from "../../src/ui/server/api-types.js";
import { finding, GIFT, ReviewLog, TOTALS } from "../numbers/review-log.js";
import { registered, reviewResult, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { http, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/** What the command prints of `GIFT` and `TOTALS`, whose minutes and dollars it can be checked against. */
const PRINTED = `reviews of shop

Times are mean/median/slowest tenth, rounds and costs mean/median, counts
"times (tasks)"; – is no value. What each means: ofs reviews --help

reviews          reviews (tasks)  rounds a task  approved in the first
all reviews      4 (2)            2/2            1
claude-opus-5-5  3 (2)            1.5/1.5        1
gpt-5.6-luna     1 (1)            1/1            0
risk medium      3 (2)            1.5/1.5        1
risk high        1 (1)            1/1            0

high risk                reviews (tasks)
on the escalation        0
no escalation to run on  1 (1)

tasks made high by each rule, and what it matched
rule 2: 1 – 30 or more changed lines, src/pay/**

time of one review  first              later
all reviews         10.0m/10.0m/12.0m  5.0m/5.0m/6.0m
claude-opus-5-5     10.0m/10.0m/12.0m  4.0m/4.0m/4.0m
gpt-5.6-luna        –                  6.0m/6.0m/6.0m
risk medium         10.0m/10.0m/12.0m  4.0m/4.0m/4.0m
risk high           –                  6.0m/6.0m/6.0m

time per task    its reviews        of its time  to next review
all reviews      15.0m/15.0m/22.0m  31%/31%/40%  30.0m/30.0m/30.0m
claude-opus-5-5  12.0m/12.0m/16.0m  28%/28%/40%  30.0m/30.0m/30.0m
gpt-5.6-luna     6.0m/6.0m/6.0m     6%/6%/6%     –
risk medium      12.0m/12.0m/16.0m  28%/28%/40%  30.0m/30.0m/30.0m
risk high        6.0m/6.0m/6.0m     6%/6%/6%     –

cost             first review  later review   a task's reviews
all reviews      $0.30/$0.30   $0.10/$0.10    $0.35/$0.35
  estimated      –             ~$0.20/~$0.20  ~$0.20/~$0.20
claude-opus-5-5  $0.30/$0.30   $0.10/$0.10    $0.35/$0.35
gpt-5.6-luna     –             –              –
  estimated      –             ~$0.20/~$0.20  ~$0.20/~$0.20
risk medium      $0.30/$0.30   $0.10/$0.10    $0.35/$0.35
risk high        –             –              –
  estimated      –             ~$0.20/~$0.20  ~$0.20/~$0.20

sent back        by reviewer  after approval  by a gate  by other
all reviews      1 (1)        1 (1)           1 (1)      0
claude-opus-5-5  1 (1)        1 (1)           1 (1)      0
gpt-5.6-luna     0            0               0          0
risk medium      1 (1)        1 (1)           1 (1)      0
risk high        0            0               0          0

findings, and in brackets how many blocked
all reviews: 0 found late
  severity: high 1 (1), medium 1 (1), low 2 (0)
  category: no category 2 (0), criterion 1 (1), wrong-result 1 (1)
claude-opus-5-5: 0 found late
  severity: high 1 (1), medium 1 (1), low 2 (0)
  category: no category 2 (0), criterion 1 (1), wrong-result 1 (1)
gpt-5.6-luna: none
risk medium: 0 found late
  severity: high 1 (1), medium 1 (1), low 2 (0)
  category: no category 2 (0), criterion 1 (1), wrong-result 1 (1)
risk high: none
`;

/** The report in a text of JSON. */
const reportOf = (text: string): ReviewsReport => JSON.parse(text);

/** An event in the text of a log, which an older version may have written. */
const eventOf = (text: string): NewEvent => JSON.parse(text);

/** An edge of the stage `ship` that is taken after one answer at its gate. */
const answered = (stage: string, equals: string) => ({
  stage,
  when: `The answer was ${equals}.`,
  "x-ofs": { when: { gate: "ship", equals } },
});

/** A home with the factory `shop`, and a task for each log. */
async function shop(...logs: ReviewLog[]) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const files = writeFactory(join(temp("factory"), "shop"), {
    name: "shop",
    repositories: [],
  });
  const { factory } = await registerFactory(files, { env });
  const tasks: string[] = [];
  let at = 0;
  const runtime = openRuntime({ env, now: () => at });
  try {
    for (const { steps } of logs) {
      const { executor, store } = await runtime.prepare(factory);
      at = steps[0]?.at ?? 0;
      const { id } = executor.createTask("Add a gift message");
      tasks.push(id);
      for (const { at: time, type, payload, ...who } of steps.slice(1)) {
        at = time;
        store.append(id, [eventOf(JSON.stringify({ type, payload }))], {
          runId: rootRunId(id),
          ...who,
        });
      }
    }
  } finally {
    await runtime.close();
  }
  return { home, factory: factory.id, tasks };
}

const reviews = (home: string, ...flags: string[]) =>
  cli(["reviews", "--factory", "shop", ...flags], { home });

/** A task with one review at high risk. */
const high = (escalated: boolean, ...reasons: string[]) =>
  new ReviewLog()
    .work("implement")
    .review("approved", { minutes: 1, tier: "high", escalated, reasons });

/** What the control room answers for a path. */
async function read(home: string, path: string) {
  const readHome = new ReadHome({ env: personEnv({ OFS_HOME: home }) });
  const server = await startUiServer({
    home: readHome,
    port: 0,
    webRoot: PAGE_ROOT,
    now: Date.now,
    offsetMinutes: () => 0,
    pollMs: 100,
  });
  try {
    return await http(server.port, path);
  } finally {
    await server.close();
    readHome.close();
  }
}

describe("ofs reviews", () => {
  it("prints the total, then each model, then each tier, in 80 columns", async () => {
    const { home } = await shop(GIFT, TOTALS);
    const run = await reviews(home);
    expect(run.code, run.err).toBe(0);
    expect(run.out).toBe(PRINTED);
    for (const line of run.out.split("\n"))
      expect(line.length, line).toBeLessThanOrEqual(80);
  });

  it("--json holds the numbers with their tasks, and the control room answers the same", async () => {
    const { home, factory, tasks } = await shop(GIFT, TOTALS);
    const run = await reviews(home, "--json");
    const report = reportOf(run.out);
    expect(report.total.reviews).toEqual({
      count: 4,
      tasks: [...tasks].toSorted(),
    });
    expect(report.total.sentBackAfterApproval.byGate.tasks).toEqual([tasks[0]]);
    expect(report.definitions).toEqual(REVIEW_DEFINITIONS);
    const at = `/api/factory/${factory}/reviews`;
    const answer = await read(home, at);
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual(report);

    // What the Metrics page draws is the same object, narrowed as the page's other numbers are.
    const page = `/api/numbers?range=all&factory=${factory}`;
    const numbersOf = async (path: string): Promise<NumbersResponse> =>
      JSON.parse((await read(home, path)).body);
    expect(report.highRisk.escalationMissing.tasks).toEqual([tasks[0]]);
    expect((await numbersOf(page)).highRisk).toEqual(report.highRisk);
    const narrowed = await numbersOf(`${page}&worker=nobody`);
    expect(narrowed.highRisk?.reviews.count).toBe(0);

    const since = await reviews(home, "--json", "--since", "2026-03-03");
    const part = reportOf(since.out);
    expect(part.total.reviews.tasks).toEqual([tasks[1]]);
    const ranged = await read(home, `${at}?since=2026-03-03`);
    expect(JSON.parse(ranged.body)).toEqual(part);
  });

  it("says how many reviews at high risk ran on the escalation, and each rule's tasks, most first", async () => {
    const lines = "rule 1 (high) matched: 700 changed lines >= 400";
    const paths = "rule 2 (high) matched: src/pay/a.ts matches src/pay/**";
    const { home } = await shop(
      high(true, lines, paths),
      high(false, paths),
      high(false, "declared tier high raises the tier from low"),
    );
    const run = await reviews(home);
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain(`
high risk                reviews (tasks)
on the escalation        1 (1)
no escalation to run on  2 (2)

tasks made high by each rule, and what it matched
rule 2: 2 – src/pay/**
rule 1: 1 – 400 or more changed lines
no rule: 1
`);
    const { home: calm } = await shop(TOTALS);
    expect((await reviews(calm)).out).toContain("\nno review at high risk\n");
  });

  it("says that there is no review, in a range and in a factory that never ran", async () => {
    const { home, factory } = await shop(GIFT);
    const range = await reviews(home, "--since", "2026-03-20");
    expect([range.code, range.out]).toEqual([
      0,
      "no review in shop since 2026-03-20T00:00:00.000Z\n",
    ]);
    // The task finished in this range, after its last review: its time per task counts.
    const after = "2026-03-02T10:36:00.000Z";
    const rest = await reviews(home, "--since", after);
    expect(rest.out).toContain(
      `no review in shop since ${after}; what follows is of earlier reviews\n`,
    );
    expect(rest.out).toMatch(/^all reviews +22\.0m\/22\.0m\/22\.0m +22%/m);
    expect(rest.out).toMatch(/^all reviews +– +–$/m);
    const at = `/api/factory/${factory}/reviews`;
    expect((await read(home, `${at}?since=soon`)).status).toBe(400);
    expect((await read(home, "/api/factory/none/reviews")).status).toBe(404);

    const fresh = await shop();
    const never = await reviews(fresh.home);
    expect([never.code, never.out]).toEqual([0, "no review in shop\n"]);
    const empty = await read(
      fresh.home,
      `/api/factory/${fresh.factory}/reviews`,
    );
    expect(JSON.parse(empty.body)).toMatchObject({
      total: { reviews: { count: 0 }, time: { first: { mean: null } } },
      models: [],
    });
  });

  it("prints no zero for what the reviews of an older version do not say", async () => {
    const old = new ReviewLog()
      .work("implement")
      .review("changes_requested", {
        minutes: 1,
        findings: [finding(3, "high")],
      })
      .work("implement")
      .review("approved", { minutes: 1, findings: [finding(40, "high")] })
      .end();
    const { home } = await shop(old);
    const run = await reviews(home);
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain(
      "all reviews: – found late\n  severity: high 2 (–)\n  category: no category 2 (–)\n",
    );
  });

  it("refuses a --since that is no time, and its help says what each number means", async () => {
    const { home } = await shop();
    const wrong = await reviews(home, "--since", "soon");
    expect(wrong.code).toBe(2);
    expect(wrong.err).toContain("--since must be an ISO date or time");
    const help = await cli(["reviews", "--help"], { home });
    for (const text of Object.values(REVIEW_DEFINITIONS))
      expect(help.out).toContain(text);
  });
});

describe("ofs reviews over a log the executor wrote", () => {
  it("tells a task its reviewer sent back from one a person sent back after approval", async () => {
    const { home, repo, factory } = await registered(temp, ANTHROPIC_ONLY);
    // A stage of its own after the review, whose gate lets the change go or sends it back.
    const file = join(factory, "factory.yaml");
    const spec = parse(readFileSync(file, "utf8"));
    const { stages } = spec.blueprint;
    stages.review.to[1].stage = "ship";
    stages.ship = {
      worker: "foreman",
      prompt: "Say what would ship.",
      outputs: "A line.",
      gates: {
        ship: {
          prompt: "Ship it?",
          outputs: "approve or reject",
          "x-ofs": { answers: ["approve", "reject"] },
        },
      },
      to: [answered("implement", "reject"), answered("end", "approve")],
    };
    writeFileSync(file, stringify(spec));
    const asked = reviewResult([
      { file: "src/greet.js", line: 1, severity: "high", description: "no" },
    ]);
    let edges = 0;
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "review",
            visit: 1,
            reply: { result: { status: "done", outputs: asked } },
          },
          {
            kind: "edge",
            stage: "review",
            // The first review asked for changes; the others approved.
            reply: () => {
              edges += 1;
              return {
                result: { edge: edges === 1 ? 1 : 2, reason: "scripted" },
              };
            },
          },
          { kind: "stage", stage: "ship", reply: reply.done({ line: "all" }) },
        ],
      }),
    );
    const env = { home, cwd: repo, driverFactory: drivers.factory };
    const first = await cli(["run", "Add a greet function."], env);
    expect(first.code, first.err).toBe(0);
    const task = taskIdFrom(first.out);
    const back = await cli(["answer", gateIdFrom(first.out), "reject"], env);
    expect(back.code, back.err).toBe(0);
    const done = await cli(["answer", gateIdFrom(back.out), "approve"], env);
    expect(done.out).toContain("completed");

    const run = await cli(["reviews", "--json"], { home, cwd: repo });
    expect(run.code, run.err).toBe(0);
    const { total, models } = reportOf(run.out);
    const once = { count: 1, tasks: [task] };
    expect(total.reviews.count).toBe(3);
    expect(total.sentBackByReviewer).toEqual(once);
    expect(total.sentBackAfterApproval).toEqual({
      ...once,
      byGate: once,
      byOther: { count: 0, tasks: [] },
    });
    expect(total.time.first.count).toBe(1);
    expect(total.time.later.count).toBe(2);
    expect(total.time.perTask).toMatchObject(once);
    expect(models).toHaveLength(1);
  });
});
