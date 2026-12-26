// @module-tag protection
/**
 * A task leaves a gate only when its log holds the answer (decision 254, roadmap E5). Each
 * test writes the gate's row the way anything with write access to the state store can, and
 * expects the task not to move, to say why, and to continue once a person answers through
 * `ofs answer`.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ReadHome } from "../../src/runtime/read.js";
import type { TasksResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { personEnv, parseJson, useTemp, saysOf } from "./helpers.js";
import {
  atGate,
  readValue,
  tamper,
  Verification,
  type Scratch,
} from "./verify-helpers.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";

const temp = useTemp();

const Shown = z.object({
  status: z.string(),
  holds: z
    .array(
      z.object({
        kind: z.string(),
        message: z.string(),
        since: z.iso.datetime(),
        gateId: z.string().optional(),
      }),
    )
    .optional(),
  openGates: z.array(z.object({ id: z.string() })),
});

const count = (s: Scratch, type: string): number =>
  Number(
    readValue(
      s.db,
      `SELECT COUNT(*) FROM events WHERE task_id = '${s.taskId}' AND type = '${type}'`,
    ),
  );

/** The task did not move past the gate, the gate is open again, and every reader says why. */
async function expectHeld(s: Scratch, kind: string): Promise<void> {
  const resumed = await s.run(["resume", s.taskId]);
  expect(resumed.code, resumed.err).toBe(0);
  expect(resumed.out).toMatch(saysOf(s.taskId, "waits at a gate"));
  expect(resumed.out).toMatch(saysOf(s.taskId, "is held:"));
  expect(resumed.out).toContain(`ofs verify ${s.taskId}`);
  expect(resumed.out).not.toContain("gate ship resumed");
  expect(count(s, "gate.resumed")).toBe(0);
  expect(count(s, "gate.reopened")).toBe(1);
  expect(count(s, "stage.started")).toBe(1);
  expect(
    readValue(s.db, `SELECT status FROM gates WHERE id = '${s.gateId}'`),
  ).toBe("open");

  const shown = parseJson(
    Shown,
    (await s.run(["show", s.taskId, "--json"])).out,
  );
  expect(shown.status).toBe("waiting_gate");
  expect(shown.openGates.map((g) => g.id)).toEqual([s.gateId]);
  const [hold] = shown.holds ?? [];
  expect(hold?.kind).toBe("gate-reopened");
  expect(hold?.gateId).toBe(s.gateId);
  expect(hold?.since).toBe(
    readValue(
      s.db,
      `SELECT json_extract(body, '$.time') FROM events WHERE task_id = '${s.taskId}' AND type = 'gate.reopened'`,
    ),
  );
  expect(hold?.message).toContain(`gate ship (${s.gateId})`);
  expect(hold?.message).toContain(kind);
  expect(hold?.message).toContain(`ofs verify ${s.taskId}`);
  expect(hold?.message).toContain(`ofs answer ${s.gateId}`);

  const text = await s.run(["show", s.taskId]);
  expect(text.out).toContain("  held: the row of gate ship");
  // What differed is kept in the event, as `ofs verify` said it before the row was cleared.
  const log = await s.run(["log", s.taskId]);
  expect(log.out).toContain(
    `found: gate ${s.gateId} (stage implement, gate ship)`,
  );
  const listed = await s.run(["tasks"]);
  expect(listed.out).toContain("  held: the row of gate ship");

  // The rows and the log agree again: the reopening is in both.
  const verified = parseJson(
    Verification,
    (await s.run(["verify", s.taskId, "--json"])).out,
  );
  expect(verified.differences).toEqual([]);
}

/** A person answers through the human channel; the task then continues to its end. */
async function expectAnswerContinues(s: Scratch): Promise<void> {
  const answered = await s.run(["answer", s.gateId, "approve"]);
  expect(answered.code, answered.err).toBe(0);
  expect(answered.out).toMatch(saysOf(s.taskId, "completed"));
  const shown = parseJson(
    Shown,
    (await s.run(["show", s.taskId, "--json"])).out,
  );
  expect(shown.holds).toBeUndefined();
}

describe("a gate row answered with no gate.answered event", () => {
  it("does not let the task continue; the gate opens again and a person answers it", async () => {
    const s = await atGate(temp, "row-only");
    tamper(s.db, [
      `UPDATE gates SET status = 'answered', answer_choice = 'approve', answered_by = 'someone',
         answered_via = 'cli', answered_at = 1 WHERE id = '${s.gateId}'`,
    ]);

    await expectHeld(s, "gate-answered-without-event");
    // Asking again changes nothing: the gate is open, so the task waits.
    const again = await s.run(["resume", s.taskId]);
    expect(again.code).toBe(0);
    expect(count(s, "gate.reopened")).toBe(1);
    await expectAnswerContinues(s);
  });
});

describe("a gate row whose answer differs from its event", () => {
  it("does not let the task continue on another choice", async () => {
    const s = await atGate(temp, "row-differs");
    const answered = await s.run(["answer", s.gateId, "reject", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
    tamper(s.db, [
      `UPDATE gates SET answer_choice = 'approve' WHERE id = '${s.gateId}'`,
    ]);

    await expectHeld(s, "gate-answer-differs");
    await expectAnswerContinues(s);
  });

  it("does not let the task continue on another text", async () => {
    const s = await atGate(temp, "row-text");
    const answered = await s.run([
      "answer",
      s.gateId,
      "approve",
      "--text",
      "ship it",
      "--no-run",
    ]);
    expect(answered.code, answered.err).toBe(0);
    tamper(s.db, [
      `UPDATE gates SET answer_text = 'a note nobody wrote' WHERE id = '${s.gateId}'`,
    ]);

    await expectHeld(s, "gate-answer-differs");
  });
});

describe("an answer through the human channel", () => {
  it("lets the task continue in a new process", async () => {
    const s = await atGate(temp, "answer-resume");
    const answered = await s.run(["answer", s.gateId, "approve", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
    // Every `ofs` call opens its own runtime: this is a later process.
    const resumed = await s.run(["resume", s.taskId]);
    expect(resumed.code, resumed.err).toBe(0);
    expect(resumed.out).toContain("gate ship resumed");
    expect(resumed.out).toMatch(saysOf(s.taskId, "completed"));
    expect(count(s, "gate.reopened")).toBe(0);
  });
});

describe("the control room's API", () => {
  it("carries the hold of a task whose gate was opened again", async () => {
    const s = await atGate(temp, "row-api");
    tamper(s.db, [
      `UPDATE gates SET status = 'answered', answer_choice = 'approve' WHERE id = '${s.gateId}'`,
    ]);
    expect((await s.run(["resume", s.taskId])).code).toBe(0);

    const home = new ReadHome({ env: personEnv({ OFS_HOME: s.home }) });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const list = await json<TasksResponse>(server.port, "/api/tasks");
      const row = list.tasks.find((t) => t.id === s.taskId);
      expect(row?.holds?.[0]?.kind).toBe("gate-reopened");
      expect(row?.holds?.[0]?.message).toContain(`ofs verify ${s.taskId}`);
    } finally {
      await server.close();
      home.close();
    }
  });
});
