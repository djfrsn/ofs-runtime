/**
 * When a scorer is trusted (docs/measure.md, "When a scorer is validated"): on the tasks its judge
 * failed, for the rubric and the model the labels are on; and what `ofs score` prints until then.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createScoreCommand } from "../../src/cli/commands/score.js";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  agreementFile,
  findScorer,
  scoreTask,
  type MeasureDeps,
} from "../../src/measure/index.js";
import { recordLabels } from "../../src/measure/label-write.js";
import { labelSamples } from "../../src/measure/labels.js";
import { talliesOf, standingOf } from "../../src/measure/standing.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { Command } from "commander";
import { useTempHome } from "../exec/helpers.js";
import { loadBenchFactory } from "./helpers.js";
import { completedTasks } from "./scorer-setup.js";

const SLUG = "change-quality";
const COST = 0.02;
const REASON = "the tests do not reach the change";

/** `tasks` tasks of the bench factory, the first `failed` of them failed by the judge. */
async function scored(tasks: number, failed: number) {
  const factory = await loadBenchFactory();
  const store = Store.open(factory);
  const ids = await completedTasks(factory, store, tasks);
  await score(factory, store, ids, new Set(ids.slice(0, failed)));
  return { factory, store, ids };
}

async function score(
  factory: EffectiveFactory,
  store: Store,
  ids: readonly string[],
  failed: ReadonlySet<string>,
) {
  const driver = new FakeAgent((turn) => ({
    result: {
      label: failed.has(turn.taskId) ? "wrong" : "solid",
      reason: REASON,
    },
    usage: { costUsd: COST },
  }));
  for (const taskId of ids) await scoreTask({ factory, store, taskId, driver });
}

/** The person's labels: the judge's own, but for the first `differ` failed and `passes` passed. */
function human(
  factory: EffectiveFactory,
  store: Store,
  { differ = 0, passes = 0 } = {},
) {
  const samples = labelSamples(store, findScorer(factory, SLUG));
  const failed = samples.filter(({ judge }) => !judge.passed);
  const passed = samples.filter(({ judge }) => judge.passed);
  return Object.fromEntries([
    ...failed.map(({ taskId }, at) => [
      taskId,
      at < differ ? "solid" : "wrong",
    ]),
    ...passed.map(({ taskId }, at) => [
      taskId,
      at < passes ? "wrong" : "solid",
    ]),
  ]);
}

interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs `ofs score …` over the factory, its judge answering as `judge` says. */
async function cli(
  factory: EffectiveFactory,
  argv: string[],
  judge: (call: number) => string = () => "solid",
): Promise<Ran> {
  const out: Ran = { code: 0, stdout: "", stderr: "" };
  let calls = 0;
  const deps: MeasureDeps = {
    async openFactory() {
      const store = Store.open(factory);
      return {
        factory,
        store,
        checkouts: {},
        createDriver: () =>
          new FakeAgent(() => {
            calls += 1;
            return {
              result: { label: judge(calls), reason: REASON },
              usage: { costUsd: COST },
            };
          }),
        close: async () => store.close(),
      };
    },
  };
  const program = new Command("ofs").exitOverride();
  createScoreCommand(deps).register(program, {
    io: {
      stdout: (t) => void (out.stdout += t),
      stderr: (t) => void (out.stderr += t),
    },
    setExitCode: (code) => void (out.code = code),
    options: {},
  });
  await program.parseAsync(["score", ...argv], { from: "user" });
  return out;
}

const home = useTempHome();

/** Gives the labels as a person does, from a file; what the command said of it. */
async function labelled(
  factory: EffectiveFactory,
  labels: Record<string, string>,
) {
  const file = join(home.home, "labels.json");
  writeFileSync(file, JSON.stringify(labels));
  const ran = await cli(factory, ["agreement", SLUG, "--labels", file]);
  expect(ran.stderr).toBe("");
  return ran.stdout;
}

describe("a scorer earns trust on the tasks it failed", () => {
  it("agreement on every passed task and on half of the failed ones is not enough, and both counts are shown", async () => {
    const { factory, store } = await scored(20, 10);
    await labelled(factory, human(factory, store, { differ: 5 }));
    const { stdout } = await cli(factory, ["list"]);
    expect(stdout).toContain(
      `${SLUG} (Change quality): not validated: you agree on 5 of 10 tasks the judge failed, and 80% is needed\n`,
    );
    expect(stdout).toContain(
      "\n  you agree on 5 of 10 tasks the judge failed and on 10 of 10 it passed\n",
    );
    store.close();
  });

  it("agreement on eight of ten failed ones is, with the count beside the word; the passed ones decide nothing", async () => {
    const { factory, store } = await scored(20, 10);
    const said = await labelled(
      factory,
      human(factory, store, { differ: 2, passes: 6 }),
    );
    expect(said).toContain("Change quality: validated\n");
    const { stdout } = await cli(factory, ["list"]);
    expect(stdout).toContain(
      "validated, you agree on 8 of 10 tasks the judge failed and on 4 of 10 it passed",
    );
    // A label on the same side of the passing score agrees; the very label is reported beside it.
    const scorer = findScorer(factory, SLUG);
    const near = human(factory, store);
    for (const { taskId, judge } of labelSamples(store, scorer))
      if (!judge.passed) near[taskId] = "unverified";
    const record = recordLabels({ store, scorer, human: near, channel: "cli" });
    expect(record).toMatchObject({
      failed: { n: 10, agreed: 10 },
      agreement: 0.5,
      validated: true,
    });
    store.close();
  });

  it("with four failed tasks among the labels it says how many are missing, though all agree", async () => {
    const { factory, store } = await scored(20, 4);
    await labelled(factory, human(factory, store));
    const { stdout } = await cli(factory, ["list", "--json"]);
    expect(JSON.parse(stdout)).toMatchObject([
      {
        slug: SLUG,
        validated: false,
        reason: "6 more labels needed on tasks the judge failed (4 of 10)",
        agreement: { n: 20, failed: { n: 4, agreed: 4 } },
        labelled: 20,
        minSamples: 20,
      },
    ]);
    store.close();
  });

  it("labels added later count: trust is lost when they bring the agreement under the limit", async () => {
    const { factory, store } = await scored(20, 10);
    await labelled(factory, human(factory, store, { differ: 2 }));
    const more = await completedTasks(factory, store, 2);
    await score(factory, store, more, new Set(more));
    // Only the two new ones are in the file: the twenty there are stay in the record.
    const said = await labelled(
      factory,
      Object.fromEntries(more.map((id) => [id, "solid"])),
    );
    expect(said).toContain(
      "not validated: you agree on 8 of 12 tasks the judge failed",
    );
    const { stdout } = await cli(factory, ["list"]);
    expect(stdout).toContain("not validated: you agree on 8 of 12");
    store.close();
  });
});

describe("trust is in one rubric and in the models the labels are on", () => {
  it("a changed rubric and a changed model each end trust, and the status says which", async () => {
    const { factory, store } = await scored(20, 10);
    await labelled(factory, human(factory, store));
    const reasonOf = () => {
      const scorer = findScorer(factory, SLUG);
      const { validation } = standingOf(
        store.paths,
        scorer,
        talliesOf(store).get(SLUG),
      );
      return validation.validated ? "validated" : validation.reason;
    };
    expect(reasonOf()).toBe("validated");
    const file = factory.loaded.scorers[SLUG];
    if (file === undefined) throw new Error("missing scorer");
    const { body, data } = file;
    file.body = `${body}\nAlso check the commit message.\n`;
    expect(reasonOf()).toBe(
      "the rubric or labels changed since the agreement record",
    );
    file.body = body;
    file.data = { ...data, model: "another-model" };
    expect(reasonOf()).toBe(
      "the judge's model changed since the agreement record (now another-model; the labels are on claude-haiku-4-5)",
    );
    file.data = data;
    expect(reasonOf()).toBe("validated");
    store.close();
  });

  it("where the runtime picks the model the record counts each, and a verdict of another one is not validated", async () => {
    const factory = await loadBenchFactory();
    delete factory.loaded.factory.data["scorerDefaults"];
    const store = Store.open(factory);
    const ids = await completedTasks(factory, store, 21);
    const driver = new FakeAgent((turn) => ({
      result: { label: ids.indexOf(turn.taskId) < 10 ? "wrong" : "solid" },
    }));
    const scoreWith = (taskId: string, model: string) =>
      scoreTask({
        factory,
        store,
        taskId,
        driver,
        judges: [{ adapter: "codex", model, family: "openai" }],
      });
    for (const [at, id] of ids.slice(0, 20).entries())
      await scoreWith(id, at % 4 === 0 ? "judge-a" : "judge-b");
    const scorer = findScorer(factory, SLUG);
    const record = recordLabels({
      store,
      scorer,
      human: human(factory, store),
      channel: "cli",
    });
    expect(record.validated).toBe(true);
    expect(record.models.toSorted((a, b) => a.n - b.n)).toEqual([
      { model: "judge-a", n: 5 },
      { model: "judge-b", n: 15 },
    ]);
    const [last = ""] = ids.slice(20);
    expect(await scoreWith(last, "judge-c")).toMatchObject([
      {
        validated: false,
        validation: {
          reason: expect.stringContaining("the judge's model changed"),
        },
      },
    ]);
    store.close();
  });

  it("a record from before the rule validates nothing, and the status says why", async () => {
    const { factory, store } = await scored(20, 10);
    await labelled(factory, human(factory, store));
    const file = agreementFile(store.paths, SLUG);
    const {
      failed: _f,
      passed: _p,
      models: _m,
      ...old
    } = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...old, schemaVersion: 1 }));
    const { stdout } = await cli(factory, ["list"]);
    expect(stdout).toContain(
      "not validated: the agreement record is from before agreement was counted on the tasks the judge failed: run `ofs score agreement` again",
    );
    // The labels are kept, so the record is made again without a file.
    expect((await cli(factory, ["agreement", SLUG])).stdout).toContain(
      "Change quality: validated",
    );
    store.close();
  });
});

describe("ofs score while the scorer is not validated", () => {
  it("prints that the task was graded, the count, the cost and the labels done, and no grade", async () => {
    const { factory, store, ids } = await scored(3, 1);
    const [first = ""] = ids;
    for (const argv of [
      [first],
      [first, "--json"],
      [first, "--force"],
      ["list"],
      ["list", "--json"],
    ]) {
      const { stdout } = await cli(factory, argv, () => "wrong");
      expect(stdout).not.toMatch(/"?wrong|solid|"passed"|"score"/);
      expect(stdout).not.toContain(REASON);
    }
    const { stdout } = await cli(factory, [first]);
    expect(stdout).toContain(
      "Change quality on worker implementer: graded; the grade is hidden until the scorer is validated (already scored",
    );
    expect(stdout).toContain("not validated: no agreement record yet");
    expect(stdout).toContain(
      "3 tasks graded, cost $0.0800, $0.0200 on average over 4 judge calls, 0 of 20 labels done",
    );
    // The log itself is complete.
    expect(
      store.events(first).findLast((e) => e.type === "score.recorded"),
    ).toMatchObject({ payload: { label: "wrong", reason: REASON } });
    store.close();
  });

  it("the agreement of a scorer that is not validated names no verdict of the judge, as text or as JSON", async () => {
    const { factory, store } = await scored(3, 1);
    const scorer = findScorer(factory, SLUG);
    recordLabels({
      store,
      scorer,
      human: human(factory, store),
      channel: "cli",
    });
    const { stdout } = await cli(factory, ["agreement", SLUG, "--json"]);
    expect(stdout).not.toMatch(/"pairs"|wrong|solid/);
    expect(JSON.parse(stdout)).toMatchObject({ n: 3, validated: false });
    store.close();
  });
});

describe("ofs score repeat", () => {
  it("says first how many calls it makes and what they cost so far, then how many labels were the same", async () => {
    const { factory, store } = await scored(12, 0);
    const { code, stdout } = await cli(factory, ["repeat", SLUG], (call) =>
      call <= 9 ? "solid" : "wrong",
    );
    expect(code).toBe(0);
    expect(stdout).toBe(
      "Change quality: 10 judge calls (more when an answer has to be asked for again). So far: cost $0.2400, $0.0200 on average over 12 judge calls\nthe same label twice on 9 of 10 tasks\n",
    );
    const again = store.allEvents().filter((e) => e.type === "score.repeated");
    expect(new Set(again.map(({ taskId }) => taskId)).size).toBe(10);
    // Each in a conversation of its own, and no score: a task is still scored once.
    const sessions = store
      .allEvents()
      .flatMap((e) =>
        e.type === "turn.completed" && e.payload.kind === "judge"
          ? [e.payload.sessionKey]
          : [],
      );
    expect(new Set(sessions).size).toBe(22);
    expect(
      store.allEvents().filter((e) => e.type === "score.recorded"),
    ).toHaveLength(12);
    store.close();
  });

  it("under eight of ten the status says that the rubric is unclear, and nothing is stopped", async () => {
    const { factory, store } = await scored(10, 0);
    const ran = await cli(factory, ["repeat", SLUG], (call) =>
      call <= 7 ? "solid" : "wrong",
    );
    expect(ran.code).toBe(0);
    const { stdout } = await cli(factory, ["list"]);
    expect(stdout).toContain("the same label twice on 7 of 10 tasks");
    expect(stdout).toContain(
      "the rubric is unclear: the judge gave the same label on fewer than 8 of 10 tasks. Change the rubric before anybody labels",
    );
    expect((await cli(factory, ["list", "--json"])).stdout).toContain(
      '"rubricUnclear": true',
    );
    store.close();
  });

  it("stopped before its end it goes on where it was; a whole one starts again", async () => {
    const { factory, store } = await scored(10, 0);
    await expect(
      cli(factory, ["repeat", SLUG], (call) => {
        if (call === 5) throw new Error("the provider is gone");
        return "solid";
      }),
    ).resolves.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("the provider is gone"),
    });
    expect((await cli(factory, ["list"])).stdout).toContain(
      "the same label twice on 4 of 4 tasks (stopped after 4 of 10; run ofs score repeat again to go on)",
    );
    const rest = await cli(factory, ["repeat", SLUG]);
    expect(rest.stdout).toContain(
      "6 judge calls, the ones left of a run that was stopped after 4",
    );
    expect(rest.stdout).toContain("the same label twice on 10 of 10 tasks");
    const repeated = () =>
      store.allEvents().filter((e) => e.type === "score.repeated").length;
    expect(repeated()).toBe(10);
    expect((await cli(factory, ["repeat", SLUG])).stdout).toContain(
      "Change quality: 10 judge calls (",
    );
    expect(repeated()).toBe(20);
    store.close();
  });

  it("refuses a scorer with fewer than ten scored tasks, and calls no judge", async () => {
    const { factory, store } = await scored(3, 0);
    const ran = await cli(factory, ["repeat", SLUG], () => {
      throw new Error("the judge was asked");
    });
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(
      "scored 3 tasks as it is now, and 10 are needed to judge a second time",
    );
    store.close();
  });
});
