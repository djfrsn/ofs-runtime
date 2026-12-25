/**
 * Recording a check from the control room (docs/ui.md, "Acting from the page"): `POST
 * /api/act/task/qa` leaves the record `ofs qa` leaves but for where it came from, is guarded as
 * the other acts are, and the read of a task has the checks.
 */
import { describe, expect, it } from "vitest";
import { START_PATH, Started } from "../../src/app/act.js";
import { QA_PATH, QaActed } from "../../src/app/act-qa.js";
import type {
  NumbersResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import { useTemp } from "../runtime/helpers.js";
import { LANDED, qaHome } from "../runtime/qa-helpers.js";
import { json } from "../ui/helpers.js";
import { AGENT, declare, PERSON, refusal, room, send } from "./act-helpers.js";

const temp = useTemp();
const FINDING = {
  what: "the save button does nothing",
  severity: "high",
  category: "regression",
};
const CHECK = { result: "returned", findings: [FINDING] };
const FLAGS = [
  "--found",
  FINDING.what,
  "--severity",
  FINDING.severity,
  "--category",
  FINDING.category,
];

describe("AC7: a check from the control room", () => {
  it("leaves the record of the command but for where it came from, and the read of the task has it", async () => {
    const h = await qaHome(temp, "act-qa");
    const id = await h.finished(LANDED);
    const r = await room(h.home);
    const numbers = async () =>
      (await json<NumbersResponse>(r.port, "/api/numbers?range=all")).total;
    const before = await numbers();
    expect((await h.run(["qa", id, "returned", ...FLAGS])).code).toBe(0);
    const sent = await r.act(QA_PATH, { task: LANDED, ...CHECK });
    expect(sent.status, sent.body).toBe(200);
    expect(QaActed.parse(JSON.parse(sent.body))).toMatchObject({
      task: { id, status: "completed" },
      cycle: 2,
    });
    const [typed, clicked] = await h.checks(id);
    expect(clicked).toEqual({
      ...typed,
      cycle: 2,
      channel: "control-room",
      interactive: false,
      actor: { kind: "person", name: "sam", via: "control-room" },
    });
    const { task } = await json<TaskResponse>(r.port, `/api/task/${id}`);
    expect(task.qa).toMatchObject([{ cycle: 1 }, { cycle: 2, ...CHECK }]);
    // AC1: the task counts as it did, among those done autonomously and those that needed a hand.
    const after = await numbers();
    expect(after.clean).toEqual(before.clean);
    expect(after.hands).toEqual(before.hands);
    expect(before.clean.of).toBe(1);
  });

  it("refuses what the command refuses, with the command for a terminal, and writes nothing", async () => {
    const h = await qaHome(temp, "act-qa-no");
    const id = await h.finished(LANDED);
    const r = await room(h.home);
    const empty = await r.act(QA_PATH, { task: id, result: "returned" });
    expect(empty.status).toBe(422);
    expect(refusal(empty)).toMatchObject({
      command: `ofs qa ${id} returned`,
    });
    expect(refusal(empty).error).toContain("at least one finding");
    const unknown = await r.act(QA_PATH, { task: "e".repeat(40), ...CHECK });
    expect(unknown.status).toBe(404);
    expect(
      (await r.act(QA_PATH, { task: id, ...CHECK, cycle: 4 })).status,
    ).toBe(400);
    expect(await h.checks(id)).toEqual([]);
  });

  it("refuses the callers the other acts refuse, and records a declared delegate as itself", async () => {
    const h = await qaHome(temp, "act-qa-who");
    const id = await h.finished(LANDED);
    const body = { task: id, ...CHECK };
    const r = await room(h.home);
    expect((await r.act(QA_PATH, body, "not-the-token")).status).toBe(403);
    const elsewhere = await send(
      r.port,
      "POST",
      QA_PATH,
      {
        Origin: "http://evil.example",
        "Content-Type": "application/json",
      },
      JSON.stringify(body),
    );
    expect(elsewhere.status).toBe(403);
    const reading = await room(h.home, PERSON, { readOnly: true });
    expect((await reading.act(QA_PATH, body)).status).toBeGreaterThanOrEqual(
      400,
    );
    expect(await h.checks(id)).toEqual([]);
    declare(h.home, { "foreman-bot": { commands: [] } });
    const bot = await room(h.home, AGENT);
    const sent = await bot.act(QA_PATH, body);
    expect(sent.status, sent.body).toBe(200);
    expect(await h.checks(id)).toMatchObject([
      { by: "delegate", delegate: "foreman-bot", channel: "control-room" },
    ]);
  });
});

describe("AC6 and AC8: a task for a problem, from the control room", () => {
  it("starts with a check and with a cause, and leaves the same link", async () => {
    const h = await qaHome(temp, "act-qa-fix");
    const id = await h.finished(LANDED);
    const r = await room(h.home);
    const fixed = await r.act(QA_PATH, { task: id, ...CHECK, fix: true });
    expect(fixed.status, fixed.body).toBe(200);
    const { fix } = QaActed.parse(JSON.parse(fixed.body));
    const bug = await r.act(START_PATH, {
      factory: h.factory,
      request: "saving fails",
      causedBy: LANDED,
    });
    expect(bug.status, bug.body).toBe(200);
    const started = Started.parse(JSON.parse(bug.body)).task.id;
    expect(await h.checks(id)).toMatchObject([
      { cycle: 1, fix },
      { cycle: 2, fix: started, findings: [{ what: "saving fails" }] },
    ]);
    for (const one of [fix, started]) {
      const { task } = await json<TaskResponse>(r.port, `/api/task/${one}`);
      expect(task).toMatchObject({
        status: "queued",
        causedBy: { task: id, commit: LANDED },
      });
    }
    const refused = await r.act(START_PATH, {
      factory: h.factory,
      request: "another",
      causedBy: started,
    });
    expect(refused.status).toBe(422);
    expect(refusal(refused).error).toContain("has not finished");
    expect(await h.tasks()).toHaveLength(3);
  });
});
