// @module-tag ordinary
/**
 * A visit in which several workers ran, two of them of one name and one whose only turn failed:
 * the conversation of each (`GET /api/task/<id>/visit/<n>/conversation?worker=`), who the task's
 * answer names, and the same in `ofs show`.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import type { ConversationResponse } from "../../src/ui/server/api/conversation-types.js";
import { cli } from "../runtime/helpers.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { appendWorkers } from "./several-workers.js";

let fixture: Fixture;
let ui: Running;
let task: string;
/** The place of the visit with several workers among the task's visits. */
let several: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  task = idOf(fixture.manifest.tasks, "running");
  appendWorkers(ui.home, fixture.env, task);
  several = (await detail()).stageVisits.length;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const detail = async () =>
  (await json<TaskResponse>(ui.server.port, `/api/task/${task}`)).task;
const path = (search: string, n: number | "all" = several) =>
  `/api/task/${task}/visit/${n}/conversation${search}`;
const talk = async (search = "", n?: number) =>
  (await json<ConversationResponse>(ui.server.port, path(search, n))).turns;

const WORKERS = [
  {
    name: "reviewer",
    session: "reviewer:a",
    adapter: "test",
    model: "m-1",
    turns: 2,
    turnsBegun: 2,
  },
  {
    name: "reviewer",
    again: 2,
    session: "reviewer:b",
    adapter: "test",
    model: "m-2",
    turns: 1,
    turnsBegun: 1,
  },
  {
    name: "docs",
    session: "docs:a",
    adapter: "test",
    model: "m-3",
    turns: 0,
    turnsBegun: 1,
  },
];

it("names every worker of a visit with its model and its turns", async () => {
  const visit = (await detail()).stageVisits.at(-1);
  expect(visit?.workers).toEqual(WORKERS);
  expect(visit).toMatchObject({ turns: 3, turnsBegun: 4 });
});

it("gives the turns of one worker only, in their order (AC1)", async () => {
  const whole = await talk();
  expect(whole.map(({ worker }) => worker)).toEqual([
    1,
    2,
    3,
    1,
    // The turn that chose the way on is of none of them.
    undefined,
  ]);
  for (const place of [1, 2, 3])
    expect(await talk(`?worker=${place}`)).toEqual(
      whole.filter(({ worker }) => worker === place),
    );
  expect(whole[2]).toMatchObject({
    turn: { running: false },
    notKept: { why: "not-completed" },
    entries: [],
  });
});

it("answers about a visit with one worker as before", async () => {
  const whole = await talk("", several - 1);
  expect(whole.length).toBeGreaterThan(0);
  expect(whole.every((turn) => !("worker" in turn))).toBe(true);
  expect(await talk("?worker=1", several - 1)).toEqual(whole);
});

it("refuses a worker that is none", async () => {
  const status = async (search: string, n?: "all") =>
    (await http(ui.server.port, path(search, n))).status;
  expect(await status("?worker=4")).toBe(404);
  expect(await status("?worker=0")).toBe(400);
  expect(await status("?worker=reviewer")).toBe(400);
  expect(await status("?worker=1", "all")).toBe(400);
});

it("ofs show says the workers of a visit in the same terms", async () => {
  const home = fixture.env["OFS_HOME"];
  if (home === undefined) throw new Error("the fixture has no home");
  const shown = await cli(["show", task], { home, cwd: home });
  expect(shown.out).toContain(
    [
      "    review, visit 1: reviewer on test/m-1, 2 turns",
      "    review, visit 1: reviewer 2 on test/m-2, 1 turn",
      "    review, visit 1: docs on test/m-3, 1 turn, 0 completed",
      "",
    ].join("\n"),
  );
  const said = await cli(["show", task, "--json"], { home, cwd: home });
  const { stageVisits }: { stageVisits: unknown[] } = JSON.parse(said.out);
  expect(stageVisits.at(-1)).toEqual({
    stage: "review",
    visit: 1,
    workers: WORKERS,
  });
});
