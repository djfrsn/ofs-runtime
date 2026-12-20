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
import { getTask, listOpenGates } from "../../src/runtime/api.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type {
  InboxResponse,
  OverviewResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import { startUiServer } from "../../src/ui/server/server.js";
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

const temp = useTemp();

/** The note the readers of the last test all show. */
const EXPECTED = {
  by: "delegate",
  delegate: "foreman-bot",
  text: "checks green, reading the diff",
  at: new Date(BASE).toISOString(),
  stale: false,
};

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

    // A gate that is no longer open takes no note either.
    const late = await note(g, "too late", BASE + MINUTE);
    expect(late.code).toBe(2);
    expect(late.err).toContain("was already answered, and only an open gate");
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

    const env = personEnv({ OFS_HOME: g.home });
    const rt = openRuntime({ env, now: () => at });
    try {
      // `--json` of ofs inbox and ofs show, through the API both read.
      const [open] = listOpenGates(rt);
      expect(open?.note).toMatchObject({ ...EXPECTED, ageSeconds: 5 * 60 });
      expect(getTask(rt, g.taskId).openGates[0]?.note?.by).toBe("delegate");
      // The MCP gate record: `gateNote`, beside the standing `note` of that record (D-note-3).
      const record = agentGate(present(open, "the open gate"));
      expect(record.gateNote).toEqual(EXPECTED);
      expect(record.note).toContain("Only the human answers a gate");
    } finally {
      await rt.close();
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
      expect(inbox.open[0]?.note).toEqual(EXPECTED);
      const overview = await httpJson<OverviewResponse>(
        server.port,
        "/api/overview",
      );
      expect(overview.gates[0]?.note).toEqual(EXPECTED);
      const task = await httpJson<TaskResponse>(
        server.port,
        `/api/task/${g.taskId}`,
      );
      expect(task.task.openGates[0]?.note).toEqual(EXPECTED);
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
      }),
      verified.out,
    );
    expect(report.consistent).toBe(true);
    expect(report.differences).toEqual([]);
    // The three events are in the log the comparison read, and the note that stands is the last.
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
  });
});
