/**
 * What a note on a gate does **not** change — `ofs answer` behaves exactly as it did — and what
 * every reader shows of it: `ofs inbox`, `ofs show`, `ofs log`, `--json`, the MCP gate record, the
 * control room's API, and `ofs verify`, which has nothing of a note to compare (`D-note-1`).
 *
 * Writing a note is `gate-note.test.ts`. Every clock here is injected.
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { agentGate } from "../../src/mcp/records.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { getTask, listOpenGates } from "../../src/runtime/api.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type {
  InboxResponse,
  OverviewResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import { startUiServer } from "../../src/ui/server/server.js";
import { connect } from "../mcp/helpers.js";
import { json as httpJson, PAGE_ROOT } from "../ui/helpers.js";
import {
  atShipGate,
  BASE,
  clearNote,
  gateJson,
  MINUTE,
  note,
  noteAs,
  payloads,
} from "./gate-note-helpers.js";
import { parseJson, personEnv, present, useTemp } from "./helpers.js";
import { Verification } from "./verify-helpers.js";

const temp = useTemp();

/** The fields of a stored `gate.noted` event that the forgery below changes. */
const StoredNote = z.looseObject({
  id: z.string(),
  seq: z.number(),
  payload: z.looseObject({ gateId: z.string() }),
});

/**
 * Appends a `gate.noted` event naming `gateId`, straight into the state store: a copy of the
 * note this task does hold, with another gate id and a new event id. What a tamperer can write,
 * and the one way to put a note in a log that the runtime itself would have refused.
 */
function forgeNoteEvent(db: string, taskId: string, gateId: string): void {
  const handle = new DatabaseSync(db);
  try {
    const row = handle
      .prepare("SELECT body FROM events WHERE type = 'gate.noted' LIMIT 1")
      .get();
    const body = parseJson(StoredNote, String(row?.["body"]));
    const seq =
      Number(
        handle.prepare("SELECT MAX(seq) AS seq FROM events").get()?.["seq"],
      ) + 1;
    body.payload.gateId = gateId;
    body.id = "e-forgednote";
    body.seq = seq;
    handle
      .prepare(
        "INSERT INTO events (seq, id, task_id, type, body) VALUES (?, ?, ?, 'gate.noted', ?)",
      )
      .run(seq, body.id, taskId, JSON.stringify(body));
  } finally {
    handle.close();
  }
}

/** A note as an agent-facing record carries it: no age, since an agent is given the time. */
const mcpNote = z.object({
  by: z.string(),
  delegate: z.string().optional(),
  text: z.string(),
  at: z.string(),
  stale: z.boolean(),
});

/** The note the agent-facing record of the last test carries, which has no limit in it. */
const EXPECTED = {
  by: "delegate",
  delegate: "foreman-bot",
  text: "checks green, reading the diff",
  at: new Date(BASE).toISOString(),
  stale: false,
};

/**
 * The same note for a reader that keeps the record and shows it later: with the limit staleness
 * was decided against, which the control room's page reads its own clock against.
 */
const WITH_LIMIT = { ...EXPECTED, staleAfterSeconds: 30 * 60 };

describe("a note is not a lock", () => {
  it("leaves ofs answer exactly as it was, for another answerer, and the answer ends the note", async () => {
    const g = await atShipGate(temp, "notalock");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    expect((await noteAs(g, "verifying the branch")).code).toBe(0);

    // A person answers the gate a delegate noted, with the same words and the same record.
    const answered = await g.run(["answer", g.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(
      `answered gate ship (${g.gateId}) of task ${g.taskId} in ${g.factory}`,
    );
    expect(answered.out).toContain(`task ${g.taskId} completed`);
    const [answer] = await payloads(g, "gate.answered");
    expect(answer).toMatchObject({
      by: "human",
      channel: "cli",
      interactive: true,
      choice: "approve",
    });
    expect(answer?.["note"]).toBeUndefined();

    // The answered gate shows no note, and the note stays in the log.
    const shown = parseJson(
      z.looseObject({
        gates: z.array(
          z.looseObject({ gate: z.string(), note: z.unknown().optional() }),
        ),
      }),
      (await g.run(["show", g.taskId, "--json"])).out,
    );
    expect(shown.gates.find((x) => x.gate === "ship")?.note).toBeUndefined();
    expect(await payloads(g, "gate.noted")).toHaveLength(1);
  });
});

describe("the readers of a gate's note", () => {
  it("name it in ofs inbox, ofs show, ofs log and the records both the MCP server and the API send", async () => {
    const g = await atShipGate(temp, "readers");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    expect((await noteAs(g, EXPECTED.text)).code).toBe(0);
    const at = BASE + 5 * MINUTE;
    const line = `note: foreman-bot (delegate), 5m ago: ${EXPECTED.text}`;

    expect((await g.run(["inbox"], { now: at })).out).toContain(line);
    expect((await g.run(["show", g.taskId], { now: at })).out).toContain(line);
    expect((await g.run(["log", g.taskId])).out).toContain(
      `gate ship noted by foreman-bot (delegate) via cli: ${JSON.stringify(EXPECTED.text)}`,
    );

    // The commands themselves, not the API they read: `ofs inbox --json` prints the gates, and
    // `ofs show --json` the task with its gates, each carrying the note.
    const aged = { ...WITH_LIMIT, ageSeconds: 5 * 60 };
    const [listed] = parseJson(
      z.array(gateJson),
      (await g.run(["inbox", "--json"], { now: at })).out,
    );
    expect(listed?.note).toEqual(aged);
    const shownJson = parseJson(
      z.looseObject({ openGates: z.array(gateJson) }),
      (await g.run(["show", g.taskId, "--json"], { now: at })).out,
    );
    expect(shownJson.openGates[0]?.note).toEqual(aged);

    const env = personEnv({ OFS_HOME: g.home });
    const rt = openRuntime({ env, now: () => at });
    try {
      const [open] = listOpenGates(rt);
      expect(open?.note).toMatchObject(aged);
      expect(getTask(rt, g.taskId).openGates[0]?.note?.by).toBe("delegate");
      // The MCP gate record: `note` is the note, and the standing statement about who answers a
      // gate moved to `humanAnswersOnly` (D-note-3).
      const record = agentGate(present(open, "the open gate"));
      expect(record.note).toEqual(EXPECTED);
      expect(record.humanAnswersOnly).toContain(
        "Only the human answers a gate",
      );
    } finally {
      await rt.close();
    }

    // The MCP server's own answers, as an agent receives them: both tools that carry a gate send
    // the note. Neither of them can write one (`test/mcp/imports.test.ts`).
    const mcp = await connect({ home: g.home, now: () => at });
    try {
      const detail = parseJson(
        z.looseObject({ openGate: z.looseObject({ note: mcpNote }) }),
        (await mcp.call("get_task", { task: g.taskId })).text,
      );
      expect(detail.openGate.note).toEqual(EXPECTED);
      const gates = parseJson(
        z.looseObject({ openGates: z.array(z.looseObject({ note: mcpNote })) }),
        (await mcp.call("list_gates")).text,
      );
      expect(gates.openGates.map((x) => x.note)).toEqual([EXPECTED]);
    } finally {
      await mcp.close();
    }

    const home = new ReadHome({ env, now: () => at });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      now: () => at,
      offsetMinutes: () => 0,
    });
    try {
      const inbox = await httpJson<InboxResponse>(server.port, "/api/inbox");
      expect(inbox.open[0]?.note).toEqual(WITH_LIMIT);
      const overview = await httpJson<OverviewResponse>(
        server.port,
        "/api/overview",
      );
      expect(overview.gates[0]?.note).toEqual(WITH_LIMIT);
      const task = await httpJson<TaskResponse>(
        server.port,
        `/api/task/${g.taskId}`,
      );
      expect(task.task.openGates[0]?.note).toEqual(WITH_LIMIT);
    } finally {
      await server.close();
      home.close();
    }
  });

  it("ages the note by the control room's own clock on every one of its endpoints", async () => {
    const g = await atShipGate(temp, "clocks");
    expect((await note(g, "verifying the branch")).code).toBe(0);

    // The server's clock is past the limit, the stores' clock is not: every endpoint answers from
    // the server's clock, so the task page cannot say fresh while the inbox says stale.
    const env = personEnv({ OFS_HOME: g.home });
    const home = new ReadHome({ env, now: () => BASE + MINUTE });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      now: () => BASE + 31 * MINUTE,
      offsetMinutes: () => 0,
    });
    try {
      const inbox = await httpJson<InboxResponse>(server.port, "/api/inbox");
      const overview = await httpJson<OverviewResponse>(
        server.port,
        "/api/overview",
      );
      const task = await httpJson<TaskResponse>(
        server.port,
        `/api/task/${g.taskId}`,
      );
      const seen = [
        inbox.open[0]?.note,
        overview.gates[0]?.note,
        task.task.openGates[0]?.note,
      ];
      expect(seen.map((n) => n?.stale)).toEqual([true, true, true]);
      expect(seen.map((n) => n?.text)).toEqual(
        Array.from({ length: 3 }, () => "verifying the branch"),
      );
    } finally {
      await server.close();
      home.close();
    }
  });
});

describe("ofs verify and the note", () => {
  it("replays both events and reports nothing: no row holds a note", async () => {
    const g = await atShipGate(temp, "verify");
    expect((await note(g, "looking")).code).toBe(0);
    expect((await clearNote(g, BASE + MINUTE)).code).toBe(0);
    expect((await note(g, "looking again", BASE + 2 * MINUTE)).code).toBe(0);

    const verified = await g.run(["verify", g.taskId, "--json"]);
    expect(verified.code, verified.err).toBe(0);
    const report = parseJson(
      z.looseObject({
        consistent: z.boolean(),
        differences: z.array(z.unknown()),
        events: z.number(),
      }),
      verified.out,
    );
    expect(report.consistent).toBe(true);
    expect(report.differences).toEqual([]);
    // The three events are in the log the comparison read: its event count is the task's whole
    // log, and the rebuild it compares the rows against takes nothing from them (`D-note-1`).
    const log = await g.run(["log", g.taskId, "--json"]);
    expect(report.events).toBe(log.out.trim().split("\n").length);
    expect(await payloads(g, "gate.noted")).toHaveLength(2);
    expect(await payloads(g, "gate.note_cleared")).toHaveLength(1);
    const [open] = parseJson(
      z.array(gateJson),
      (await g.run(["inbox", "--json"], { now: BASE + 2 * MINUTE })).out,
    );
    expect(open?.note?.text).toBe("looking again");

    // No column of the gates table holds a note: the log is the only place it is kept (D-note-1).
    const db = new DatabaseSync(g.db, { readOnly: true });
    try {
      const columns = db
        .prepare("SELECT name FROM pragma_table_info('gates')")
        .all()
        .map((row) => String(row["name"]));
      expect(columns.length).toBeGreaterThan(5);
      expect(columns.filter((c) => c.includes("note"))).toEqual([]);
    } finally {
      db.close();
    }

    // The replay `ofs verify` compares the rows against folds the note events: the gate it
    // rebuilds from this log is open and carries the note that stands, with its own time.
    const home = new ReadHome({ env: personEnv({ OFS_HOME: g.home }) });
    try {
      const store = home.store(present(home.factories()[0], "the factory"));
      const events = store.events(g.taskId);
      expect(rebuildTaskState(events).gates).toMatchObject([
        {
          gate: "ship",
          status: "open",
          note: {
            by: "human",
            text: "looking again",
            at: new Date(BASE + 2 * MINUTE).toISOString(),
          },
        },
      ]);

      // And the withdrawal is folded too: the same log, cut after `gate.note_cleared`, rebuilds
      // into a gate that is open and carries no note at all.
      const cleared = events.findIndex((e) => e.type === "gate.note_cleared");
      expect(cleared).toBeGreaterThan(0);
      const [gate] = rebuildTaskState(events.slice(0, cleared + 1)).gates;
      expect(gate).toMatchObject({ gate: "ship", status: "open" });
      expect(gate?.note).toBeUndefined();
    } finally {
      home.close();
    }
  });

  it("reports a log that notes a gate it never opened: the replay reads the note events", async () => {
    const g = await atShipGate(temp, "forged");
    expect((await note(g, "looking")).code).toBe(0);

    // A `gate.noted` event for a gate this log never opened — what a process that writes the
    // store behind the runtime's back can leave. The replay cannot fold it, so `ofs verify`
    // reports the log, instead of comparing rows against a state it could not rebuild.
    forgeNoteEvent(g.db, g.taskId, "g-nosuch7");

    const verified = await g.run(["verify", g.taskId, "--json"]);
    expect(verified.code).toBe(1);
    const report = parseJson(Verification, verified.out);
    expect(report.consistent).toBe(false);
    const found = present(
      report.differences.find((d) => d.kind === "log-unrebuildable"),
      "the difference about the log",
    );
    expect(found.log).toContain(
      "the note of gate g-nosuch7 was written before it opened",
    );
  });
});
