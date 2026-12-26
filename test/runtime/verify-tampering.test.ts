// @module-tag protection
/**
 * `ofs verify` against a tampered state store. Each test changes a scratch home the way anything
 * with write access to the store can — the runtime's own triggers keep the log append-only, so
 * the tests that delete a row drop the trigger first — and expects that one difference, with
 * what the rows hold, what the log leads to and the event that decides it.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseJson, taskIdFrom, useTemp } from "./helpers.js";
import {
  atGate,
  readValue,
  StoredPosition,
  tamper,
  Verification,
} from "./verify-helpers.js";

const temp = useTemp();

describe("a gate answered in the table only", () => {
  it("reports the row's answer, that the log leads to an open gate, and the event", async () => {
    const s = await atGate(temp, "gate-row");
    tamper(s.db, [
      `UPDATE gates SET status = 'answered', answer_choice = 'approve', answered_by = 'someone',
         answered_via = 'cli', answered_at = 1 WHERE id = '${s.gateId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("1 difference between its rows and its log");
    expect(out.out).toContain("[gate-answered-without-event]");
    expect(out.out).toContain(
      `gate ${s.gateId} (stage implement, gate ship) answer`,
    );
    expect(out.out).toContain(
      'the table holds answered, choice "approve", by "someone"',
    );
    expect(out.out).toContain(
      "the log leads to a gate that was opened and never answered",
    );
    expect(out.out).toContain(
      "the log holds no gate.answered event for this gate",
    );
    expect(out.out).toMatch(
      /the event that matters: seq \d+ gate\.opened \(e-/,
    );

    const json = await s.run(["verify", s.taskId, "--json"]);
    const [difference] = parseJson(Verification, json.out).differences;
    expect(difference?.kind).toBe("gate-answered-without-event");
    expect(difference?.gateId).toBe(s.gateId);
    expect(difference?.event?.type).toBe("gate.opened");
  });

  it("reports a row that only carries an answer, with its status still open", async () => {
    const s = await atGate(temp, "gate-choice-only");
    tamper(s.db, [
      `UPDATE gates SET answer_choice = 'approve' WHERE id = '${s.gateId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-answered-without-event]");
    expect(out.out).toContain('the table holds open, choice "approve"');
  });
});

describe("an answer in the log that the table does not hold", () => {
  it("reports a row still open against the gate.answered event", async () => {
    const s = await atGate(temp, "gate-open");
    const answered = await s.run(["answer", s.gateId, "approve", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
    tamper(s.db, [
      `UPDATE gates SET status = 'open', answer_choice = NULL, answer_text = NULL,
         answered_by = NULL, answered_via = NULL, answered_at = NULL WHERE id = '${s.gateId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-answer-not-in-table]");
    expect(out.out).toContain("the table holds open");
    expect(out.out).toContain('the log leads to answered, choice "approve"');
    expect(out.out).toMatch(
      /the event that matters: seq \d+ gate\.answered \(e-/,
    );
    expect(out.out).toContain(
      "the executor leaves the task waiting at a gate the person already answered",
    );
  });

  it("reports another choice in the row as a difference of the choice", async () => {
    const s = await atGate(temp, "gate-choice");
    expect(
      (await s.run(["answer", s.gateId, "approve", "--no-run"])).code,
    ).toBe(0);
    tamper(s.db, [
      `UPDATE gates SET answer_choice = 'reject' WHERE id = '${s.gateId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-answer-differs]");
    expect(out.out).toContain(
      `gate ${s.gateId} (stage implement, gate ship) answer choice: the table holds "reject", the log leads to "approve"`,
    );
  });

  it("reports other text in the row by length and digest, never the text", async () => {
    const s = await atGate(temp, "gate-text");
    const note = "the change looks right to me";
    const forged = "a note nobody wrote";
    expect(
      (await s.run(["answer", s.gateId, "approve", "--text", note, "--no-run"]))
        .code,
    ).toBe(0);
    tamper(s.db, [
      `UPDATE gates SET answer_text = '${forged}' WHERE id = '${s.gateId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-answer-differs]");
    expect(out.out).toContain("answer text: differs");
    expect(out.out).toContain(
      `the table holds ${forged.length} bytes, sha256 `,
    );
    expect(out.out).toContain(`the log leads to ${note.length} bytes, sha256 `);
    expect(out.out).not.toContain(note);
    expect(out.out).not.toContain(forged);

    const json = await s.run(["verify", s.taskId, "--json"]);
    const difference = parseJson(Verification, json.out).differences.find((d) =>
      d.field.endsWith("answer text"),
    );
    expect(difference?.digests?.table?.bytes).toBe(forged.length);
    expect(difference?.digests?.log?.bytes).toBe(note.length);
    expect(difference?.digests?.log?.sha256).toBe(
      createHash("sha256").update(note, "utf8").digest("hex"),
    );
    expect(json.out).not.toContain(note);
  });
});

describe("a status the events do not lead to", () => {
  it("names the status, the status the log leads to and the missing event", async () => {
    const s = await atGate(temp, "status");
    for (const [status, missing] of [
      ["completed", "task.completed"],
      ["failed", "task.failed"],
      ["cancelled", "task.cancelled"],
    ]) {
      tamper(s.db, [
        `UPDATE tasks SET status = '${status}' WHERE id = '${s.taskId}'`,
      ]);
      const out = await s.run(["verify", s.taskId]);
      expect(out.code).toBe(1);
      expect(out.out).toContain("[task-status]");
      expect(out.out).toContain(
        `status: the table holds "${status}", the log leads to "waiting_gate"`,
      );
      expect(out.out).toMatch(
        /the event that matters: seq \d+ step\.committed/,
      );
      expect(out.out).toContain(`the log holds no ${missing} event`);
    }
  });
});

describe("a position that is not the last committed step's", () => {
  it("reports both positions and the step that committed the log's one", async () => {
    const s = await atGate(temp, "position");
    const stored = parseJson(
      StoredPosition,
      readValue(s.db, `SELECT position FROM tasks WHERE id = '${s.taskId}'`),
    );
    const changed = JSON.stringify({
      stack: stored.stack,
      phase: { kind: "done" },
    });
    tamper(s.db, [
      `UPDATE tasks SET position = '${changed}' WHERE id = '${s.taskId}'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[task-position]");
    expect(out.out).toContain("position: differs");
    expect(out.out).toContain(
      "the table is at root: done, the log at root: wait implement",
    );
    expect(out.out).toMatch(/the event that matters: seq \d+ step\.committed/);
  });
});

describe("a row deleted from the log", () => {
  it("reports the missing sequence number and what the numbering cannot show", async () => {
    const s = await atGate(temp, "gap");
    // A turn is not part of the state the tables cache, so the gap is the only difference.
    const gap = Number(
      readValue(
        s.db,
        `SELECT MIN(seq) FROM events WHERE task_id = '${s.taskId}' AND type = 'turn.completed'`,
      ),
    );
    tamper(s.db, [
      "DROP TRIGGER events_no_delete",
      `DELETE FROM events WHERE seq = ${gap}`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("1 difference between its rows and its log");
    expect(out.out).toContain("[log-gap]");
    expect(out.out).toContain(`no event row with seq ${gap} (1 in all)`);
    expect(out.out).toMatch(
      /this task's events run from seq \d+ \(task\.created\) to seq \d+/,
    );
    expect(out.out).toContain(
      "the store numbers events per factory, so a missing number may be a row of another task of this factory, and a row deleted after this task's last event leaves no gap to find",
    );
  });

  it("reports a log that no longer rebuilds when its first event is gone", async () => {
    const s = await atGate(temp, "unrebuildable");
    tamper(s.db, [
      "DROP TRIGGER events_no_delete",
      `DELETE FROM events WHERE task_id = '${s.taskId}' AND type = 'task.created'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[log-unrebuildable]");
    expect(out.out).toContain("do not rebuild into a state");
    expect(out.out).toContain("a task log starts with task.created");
  });
});

describe("gate rows that the log does not back", () => {
  it("reports a row the log never opened and a gate whose row is gone", async () => {
    const s = await atGate(temp, "gate-rows");
    tamper(s.db, [
      `DELETE FROM gates WHERE id = '${s.gateId}'`,
      `INSERT INTO gates (id, task_id, stage, gate, prompt, expected_outputs, presented, mode, status, created_at)
         VALUES ('g-fake22', '${s.taskId}', 'implement', 'ship', 'Ship?', 'approve or reject', '', 'completion', 'open', 1)`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-not-in-log]");
    expect(out.out).toContain("gate g-fake22 (stage implement, gate ship) row");
    expect(out.out).toContain(
      "the log holds no gate.opened event with this id",
    );
    expect(out.out).toContain("[gate-not-in-table]");
    expect(out.out).toContain(
      `gate ${s.gateId} (stage implement, gate ship) row`,
    );
    expect(out.out).toContain("the runtime cannot see it any more");
  });

  it("reports a row moved to another gate of the stage", async () => {
    const s = await atGate(temp, "gate-name");
    tamper(s.db, [`UPDATE gates SET gate = 'other' WHERE id = '${s.gateId}'`]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[gate-opened-differs]");
    expect(out.out).toContain(
      'name: the table holds "other", the log leads to "ship"',
    );
  });
});

describe("visits and accepted outputs", () => {
  it("reports a changed visit count and changed outputs, the outputs by digest", async () => {
    const s = await atGate(temp, "stages");
    tamper(s.db, [
      `UPDATE visits SET count = 9 WHERE task_id = '${s.taskId}' AND stage = 'implement'`,
      `UPDATE stage_outputs SET outputs = '{"summary":"not what the agent said"}'
         WHERE task_id = '${s.taskId}' AND stage = 'implement'`,
    ]);

    const out = await s.run(["verify", s.taskId]);
    expect(out.code).toBe(1);
    expect(out.out).toContain("[stage-visits]");
    expect(out.out).toContain(
      'visits of stage implement: the table holds "9", the log leads to "1"',
    );
    expect(out.out).toMatch(/the event that matters: seq \d+ visit\.counted/);
    expect(out.out).toContain("[stage-outputs]");
    expect(out.out).toContain("accepted outputs of stage implement: differs");
    expect(out.out).not.toContain("not what the agent said");
    expect(out.out).not.toContain("wrote change.txt");
  });
});

describe("more than one task", () => {
  it("counts the tasks that differ and leaves the others out of the list", async () => {
    const s = await atGate(temp, "all");
    const second = await s.run([
      "run",
      "another change",
      "--factory",
      s.factory,
    ]);
    expect(second.code, second.err).toBe(0);
    const other = taskIdFrom(second.out);

    const clean = await s.run(["verify", "--all", "--factory", s.factory]);
    expect(clean.code, clean.out + clean.err).toBe(0);
    expect(clean.out).toContain(
      `verified 2 tasks of ${s.factory} (${s.factoryId})`,
    );
    expect(clean.out).toContain("none of the 2 tasks differs from its log");

    tamper(s.db, [
      `UPDATE tasks SET status = 'completed' WHERE id = '${s.taskId}'`,
    ]);
    const out = await s.run(["verify", "--all"]);
    expect(out.code).toBe(1);
    expect(out.out).toContain(
      `  ${s.factory} ${s.taskId}: 1 difference (task-status)`,
    );
    expect(out.out).not.toContain(other);
    expect(out.out).toContain(
      `1 of 2 tasks differ from their log; see one with: ofs verify ${s.taskId}`,
    );
  });
});
