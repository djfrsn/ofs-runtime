/**
 * `GET /api/plugin-measures`, over the five tasks of `spend-home.ts` and a plugin whose values for
 * them are written here: each number, its change, day, split and tasks against what is worked out
 * by hand from those values. No plugin process runs: the route reads what the host stored.
 *
 * The clock is Sunday 2026-03-08 15:00 UTC. Of the tasks a, c and d ended in the last 7 days, b
 * in the 7 before them, and e still runs.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DELIVERY_RULE,
  ExtensionStore,
} from "../../src/plugins/extension-store.js";
import type {
  MeasureDeclaration,
  MeasureRecord,
} from "../../src/plugins/protocol.js";
import {
  disablePlugin,
  enablePlugin,
  installPlugin,
  uninstallPlugin,
  writeLastRun,
} from "../../src/plugins/store.js";
import { contributionsAnswer } from "../../src/ui/server/api/contributions-types.js";
import { pluginMeasuresAnswer } from "../../src/ui/server/api/plugin-measures-types.js";
import { writePlugin } from "../plugins/helpers.js";
import { useTemp } from "../runtime/helpers.js";
import {
  FIXTURE_HOOK_MS,
  http,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { writeSpendHome } from "./spend-home.js";

const temp = useTemp();
const ID = "example.output";

const MEASURES: readonly MeasureDeclaration[] = [
  {
    id: `${ID}/lines`,
    label: "Lines",
    about: "Lines that were written.",
    unit: "count",
    aggregate: "sum",
    group: "Output",
    splits: ["worker", "model"],
    stack: "Work",
  },
  {
    id: `${ID}/first-time`,
    label: "Right the first time",
    about: "Tasks that were not sent back.",
    unit: "share",
    aggregate: "share",
    better: "up",
    group: "Output",
  },
  {
    id: `${ID}/wait`,
    label: "Wait",
    about: "How long the task waited.",
    unit: "duration",
    aggregate: "median",
    better: "down",
    group: "Waiting",
  },
];

let fixture: Fixture;
let ui: Running;
let factory: string;
let ids: Awaited<ReturnType<typeof writeSpendHome>>["ids"];

type Letter = keyof typeof ids;

const measured = (
  measure: string,
  task: Letter,
  day: string,
  says: { value: number } | { unknown: string },
): MeasureRecord => ({
  record: "measure",
  measure: `${ID}/${measure}`,
  task: ids[task],
  time: `2026-${day}T10:00:00.000Z`,
  ...says,
});

/** Keeps the records as those of one answered delivery. */
function keep(records: readonly MeasureRecord[]): void {
  const store = ExtensionStore.open(factory, fixture.env);
  try {
    const delivered = { cursor: "c", events: 1, ms: 1, skipped: [] };
    store.commit(ID, delivered, records);
  } finally {
    store.close();
  }
}

beforeEach(async () => {
  fixture = await makeFixture();
  ({ factory, ids } = await writeSpendHome(fixture));
  const { env } = fixture;
  installPlugin(
    writePlugin(temp("p"), ID, "", {
      name: "Output",
      permissions: ["metrics:contribute"],
    }),
    env,
  );
  enablePlugin(ID, { id: factory, name: "spend-shaped" }, env);
  writeLastRun(
    ID,
    factory,
    {
      at: "2026-03-08T14:00:00.000Z",
      registered: { events: [], jobs: [], views: [], measures: MEASURES },
    },
    env,
  );
  keep([
    measured("lines", "a", "03-03", { value: 10 }),
    measured("lines", "b", "02-25", { value: 4 }),
    measured("lines", "c", "03-04", { value: 6 }),
    // d ended and has no record; e is not known yet, and says why.
    measured("lines", "e", "03-06", { unknown: "the task still runs" }),
    measured("first-time", "a", "03-03", { value: 0 }),
    measured("first-time", "c", "03-04", { value: 1 }),
    measured("wait", "a", "03-03", { value: 60_000 }),
  ]);
  ui = await serve(fixture);
}, FIXTURE_HOOK_MS);

afterEach(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const path = (more = "", group = "Output") =>
  `/api/plugin-measures?factory=${factory}&plugin=${ID}&group=${group}${more}`;
const status = async (at: string) => (await http(ui.server.port, at)).status;

async function read(more = "", group = "Output") {
  const reply = await http(ui.server.port, path(more, group));
  expect(reply.status, reply.body).toBe(200);
  // No answer names a folder of the machine.
  expect(reply.body).not.toContain(fixture.dir);
  return pluginMeasuresAnswer.parse(JSON.parse(reply.body));
}

async function groupsListed() {
  const reply = await http(
    ui.server.port,
    `/api/contributions?factory=${factory}`,
  );
  const { plugins } = contributionsAnswer.parse(JSON.parse(reply.body));
  return plugins.find(({ id }) => id === ID)?.enabled?.groups;
}

const total = (values: readonly (number | null)[]) =>
  values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

describe("the numbers of a group", () => {
  it("has the number of the range, the one before it and how many tasks had no value", async () => {
    const answer = await read();
    expect(answer).toMatchObject({
      plugin: { id: ID, name: "Output" },
      group: "Output",
      state: "fresh",
      step: "day",
      workers: ["implementer", "reporter", "reviewer"],
    });
    const [lines, first] = answer.measures;
    // Without d, which ended and has no record, and e, which is not known yet.
    expect(lines).toMatchObject({ value: 16, counted: 2, without: 2 });
    expect(lines?.previous).toEqual({ value: 4, counted: 1, without: 0 });
    expect(first).toMatchObject({ value: 0.5, counted: 2, without: 1 });
    // b ended in the week before, and has no record of it: no number, and no zero.
    expect(first?.previous).toEqual({ value: null, counted: 0, without: 1 });
    expect(answer.measures).toHaveLength(2);
    expect(await groupsListed()).toEqual(["Output", "Waiting"]);
    const waiting = await read("", "Waiting");
    expect(waiting.measures.map(({ value }) => value)).toEqual([60_000]);
  });

  it("counts a value that was replaced once, in the number, its day, its split and its tasks", async () => {
    keep([measured("lines", "c", "03-05", { value: 30 })]);
    const { measures, behind } = await read(
      `&split=worker&measure=${ID}/lines`,
    );
    const [lines] = measures;
    expect(lines).toMatchObject({ value: 40, counted: 2, without: 2 });
    expect(
      lines?.points
        .filter(({ value }) => value !== null)
        .map(({ day, value }) => [day, value]),
    ).toEqual([
      ["2026-03-03", 10],
      ["2026-03-05", 30],
    ]);
    expect(
      lines?.groups?.map(({ key, value, counted, without }) => [
        key,
        value,
        counted,
        without,
      ]),
    ).toEqual([
      ["implementer", 10, 1, 2],
      ["reporter", 30, 1, 0],
    ]);
    // The measure that has no split says so by having no groups.
    expect(measures[1]?.groups).toBeUndefined();
    expect(total(behind?.tasks.map(({ value }) => value) ?? [])).toBe(40);
  });

  it("lists the tasks behind a number, whose values add up to it, and why one has none", async () => {
    const { behind, measures } = await read(`&measure=${ID}/lines`);
    expect(behind?.tasks).toEqual([
      {
        task: ids.a,
        ticket: "X-gift",
        name: "Add a gift message field to checkout",
        standIn: true,
        at: "2026-03-03T10:00:00.000Z",
        value: 10,
      },
      {
        task: ids.c,
        name: "Round totals to the cent",
        standIn: true,
        at: "2026-03-04T10:00:00.000Z",
        value: 6,
      },
      {
        task: ids.e,
        name: "Index the search page",
        standIn: true,
        at: "2026-03-06T10:00:00.000Z",
        value: null,
        why: "the task still runs",
      },
      {
        task: ids.d,
        name: "Migrate the order table",
        standIn: true,
        at: "2026-03-05T10:00:00.000Z",
        value: null,
      },
    ]);
    expect(total(behind?.tasks.map(({ value }) => value) ?? [])).toBe(
      measures[0]?.value,
    );
    // Of one row of the split: its own tasks alone.
    const row = await read(`&split=worker&measure=${ID}/lines&row=implementer`);
    expect(row.behind?.tasks.map(({ task }) => task)).toEqual([
      ids.a,
      ids.e,
      ids.d,
    ]);
  });

  it("is narrowed to the tasks one automation started, and names those there are", async () => {
    const answer = await read("&automation=nightly&range=all");
    expect(answer).toMatchObject({
      automation: "nightly",
      automations: ["nightly"],
      workers: ["implementer", "reporter", "reviewer"],
    });
    // b alone: its 4 lines.
    expect(answer.measures[0]).toMatchObject({
      value: 4,
      counted: 1,
      without: 0,
    });
  });

  it("is narrowed to a worker's tasks, and has nothing before all time", async () => {
    const answer = await read("&worker=implementer&range=all");
    expect(answer.measures[0]).toMatchObject({
      value: 10,
      counted: 1,
      without: 2,
    });
    expect(answer.measures[0]?.previous).toBeUndefined();
  });
});

describe("a plugin that does not answer, or is gone", () => {
  it("keeps the numbers of one that is paused and says when it last answered", async () => {
    const { at } = await read();
    const store = ExtensionStore.open(factory, fixture.env);
    for (let failure = 0; failure < DELIVERY_RULE.failures; failure += 1)
      store.failed(ID, "did not answer", DELIVERY_RULE);
    expect(store.delivery(ID).pausedAt).toBeDefined();
    store.close();
    const paused = await read();
    expect(paused).toMatchObject({ state: "stale", at });
    expect(at).toBeDefined();
    expect(paused.measures[0]?.value).toBe(16);
  });

  it.each([
    ["disabled", () => disablePlugin(ID, factory, fixture.env)],
    ["uninstalled", () => uninstallPlugin(ID, fixture.env)],
  ])("has no group once it is %s, and the rest answers", async (_, remove) => {
    await remove();
    expect(await groupsListed()).toBeUndefined();
    expect(await status(path())).toBe(404);
    expect(await status(`/api/numbers?factory=${factory}`)).toBe(200);
  });
});

describe("what is asked for wrongly", () => {
  it("is refused", async () => {
    const of = `/api/plugin-measures?factory=${factory}&plugin=`;
    for (const [at, code] of [
      ["/api/plugin-measures", 400],
      ["/api/plugin-measures?factory=nope", 404],
      [`${of}example.none&group=Output`, 404],
      [`${of}..%2F..&group=Output`, 404],
      [path("", "None"), 404],
      [path("&range=year"), 400],
      [path("&split=repository"), 400],
      [path("&measure=nope"), 404],
      [path(`&measure=${ID}/first-time&split=worker&row=implementer`), 400],
    ] as const)
      expect(await status(at), at).toBe(code);
  });
});
