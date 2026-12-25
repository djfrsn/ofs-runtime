/**
 * What a scorer that is not validated said of a task is nowhere a person or an agent reads
 * (docs/measure.md, "Hidden until validated"): every answer of the control room's server about the
 * task, its events and the scorers, `ofs log`, `ofs show`, the tool of an agent and the published
 * events. Over the fixture home: Clarity is not validated and says "clear"; Docs quality is.
 */
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import { getTaskLogTool } from "../../src/mcp/tools.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { readPublished } from "../../src/published/read.js";
import type {
  EventsPageResponse,
  EventView,
} from "../../src/ui/server/api-types.js";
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

let fixture: Fixture;
let ui: Running;
let task: string;
beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  task = idOf(fixture.manifest.tasks, "proof");
}, FIXTURE_HOOK_MS);
afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const HIDDEN_REASON = "The page is short and direct.";
const SHOWN_REASON = "The change is correct and the check proves it.";
/** The label as an event or an answer of the judge has it. */
const HIDDEN_LABEL = /label\\*": ?\\*"clear\\*"|: clear \(/;

const events = async () =>
  (
    await json<EventsPageResponse>(
      ui.server.port,
      `/api/task/${task}/events?limit=1000`,
    )
  ).events;
const ofClarity = (event: EventView) =>
  JSON.stringify(event).includes("clarity");

async function printed(...args: string[]): Promise<string> {
  let out = "";
  const code = await runCli(
    args,
    { stdout: (t) => void (out += t), stderr: (t) => void (out += t) },
    { env: fixture.env, cwd: fixture.manifest.home, interactive: false },
  );
  expect(code, out).toBe(0);
  return out;
}

function hidesClarity(text: string): void {
  expect(text).not.toContain(HIDDEN_REASON);
  expect(text).not.toMatch(HIDDEN_LABEL);
}

describe("the grade of a scorer that is not validated", () => {
  it("is in the stored log, which is complete", () => {
    const db = new DatabaseSync(
      join(
        fixture.manifest.home,
        "factories",
        fixture.manifest.factories.docs.id,
        "state.db",
      ),
      { readOnly: true },
    );
    const log = JSON.stringify(
      db.prepare("SELECT body FROM events WHERE type = 'score.recorded'").all(),
    );
    db.close();
    expect(log).toContain(HIDDEN_REASON);
  });

  it("is in no list of the task's events, and in its place are the count, the cost and the labels", async () => {
    const all = await events();
    const text = JSON.stringify(all);
    hidesClarity(text);
    expect(text).toContain(SHOWN_REASON);
    const score = all.find((e) => e.type === "score.recorded" && ofClarity(e));
    expect(score?.payload).toMatchObject({
      slug: "clarity",
      hidden: {
        why: expect.stringContaining("no agreement record yet"),
        graded: 2,
        labelled: 0,
        needs: 20,
        cost: expect.stringMatching(/^cost \$0\.0084, \$0\.0042 on average/),
      },
    });
    for (const path of ["visit/all/activity?kind=turns,other,runtime,errors"]) {
      const answer = await http(ui.server.port, `/api/task/${task}/${path}`);
      expect(answer.status, answer.body).toBe(200);
      hidesClarity(answer.body);
    }
    // Every visit of the task, page by page.
    for (let n = 1; ; n += 1) {
      const answer = await http(
        ui.server.port,
        `/api/task/${task}/visit/${n}/events?limit=500&kind=turns,other,runtime,errors`,
      );
      if (answer.status === 404) break;
      hidesClarity(answer.body);
    }
  });

  it("is not in one event asked for by its id, nor in the text of the judge's answer", async () => {
    let judged = 0;
    for (const event of (await events()).filter(ofClarity)) {
      const one = `/api/task/${task}/event/${event.id}`;
      hidesClarity((await http(ui.server.port, one)).body);
      if (event.type !== "turn.completed") continue;
      judged += 1;
      const text = `/api/task/${task}/text/${event.id}?path=payload.reply`;
      expect((await http(ui.server.port, text)).body).toBe(
        "(hidden until the scorer is validated)",
      );
    }
    expect(judged).toBe(1);
  });

  it("is on no page's data: the scorers, the task, the metrics, the improvement report", async () => {
    const docs = fixture.manifest.factories.docs.id;
    for (const path of [
      `/api/measure?factory=${docs}`,
      `/api/task/${task}`,
      `/api/numbers?factory=${docs}`,
      `/api/improve?factory=${docs}`,
      `/api/label-walk?factory=${docs}&scorer=clarity`,
    ]) {
      const answer = await http(ui.server.port, path);
      expect(answer.status, `${path}: ${answer.body}`).toBe(200);
      hidesClarity(answer.body);
    }
  });

  it("is not in what the commands print, nor in what an agent or a plugin is given", async () => {
    const log = await printed("log", task);
    hidesClarity(log);
    expect(log).toContain(
      "score Clarity on worker implementer: graded; the grade is hidden: no agreement record yet",
    );
    expect(log).toContain("score Docs quality on worker implementer: solid");
    for (const args of [
      ["log", task, "--json"],
      ["show", task],
      ["show", task, "--json"],
      ["improve", "--report", "--factory", "docs-site", "--json"],
    ])
      hidesClarity(await printed(...args));
    const runtime = openRuntime({ env: fixture.env, onNotice: () => {} });
    try {
      const said = getTaskLogTool(
        { runtime, autoStart: {} },
        { task, tail: 200 },
      );
      hidesClarity(said.log);
      expect(said.log).toContain("Clarity on worker implementer: graded");
    } finally {
      await runtime.close();
    }
    const entry = ui.home.registered().find((e) => e.name === "docs-site");
    if (entry === undefined) throw new Error("no docs-site");
    const published = readPublished(entry, { limit: 1000, env: fixture.env });
    expect(published.length).toBeGreaterThan(0);
    hidesClarity(JSON.stringify(published));
    expect(JSON.stringify(published)).not.toContain(SHOWN_REASON);
  });

  it("hides a validated scorer's too once its record is gone, on the next reading", async () => {
    const record = join(
      fixture.manifest.home,
      "factories",
      fixture.manifest.factories.docs.id,
      "scorers/docs-quality/agreement.json",
    );
    rmSync(record);
    expect(JSON.stringify(await events())).not.toContain(SHOWN_REASON);
    expect(await printed("log", task)).not.toContain("solid (");
  });
});
