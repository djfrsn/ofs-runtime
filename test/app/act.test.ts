// @module-tag protection
/**
 * The acting routes of the control room's server (docs/ui.md, "The acting routes"): who a server
 * acts as, by the environment it was started in; what it says a session may do at one gate; and
 * the record an answer leaves, which is the one `ofs answer` leaves but for its channel. Each
 * refusal of a request is in `act-refused.test.ts`. Nothing here calls a model.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANSWER_PATH,
  GATE_RIGHTS_PATH,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import { tokenAccess } from "../../src/app/server/access.js";
import { recordAnswer } from "../../src/app/server/act/answer.js";
import { logOf } from "../review/helpers.js";
import { personEnv } from "../runtime/helpers.js";
import { NEW, OLD, waiting } from "../runtime/rework-helpers.js";
import {
  AGENT,
  answers,
  atShipGate,
  declare,
  PERSON,
  refusal,
  rights,
  room,
  send,
} from "./act-helpers.js";

/** Every file of a home with the SHA-256 of its bytes, but for what SQLite writes while reading. */
function bytesOf(home: string): string[] {
  return readdirSync(home, { recursive: true, encoding: "utf8" })
    .filter((name) => !/-(?:shm|wal)$/.test(name))
    .toSorted()
    .map((name) => {
      const file = join(home, name);
      if (statSync(file).isDirectory()) return `${name}/`;
      const digest = createHash("sha256").update(readFileSync(file));
      return `${name} ${digest.digest("hex")}`;
    });
}

describe("who a control room acts as", () => {
  it("is the person who started it, and says what that person may answer, writing nothing", async () => {
    const g = await atShipGate("person");
    const r = await room(g.home);
    const before = bytesOf(g.home);
    const session = await r.session();
    expect(session.acts).toEqual({ kind: "person", name: "sam" });
    expect(session.token).toMatch(/^[\w-]{43}$/);
    expect(await rights(r, g.gateId)).toEqual({
      may: true,
      choices: ["approve", "reject"],
    });
    expect((await r.get(`${GATE_RIGHTS_PATH}/g-nosuch`)).status).toBe(404);
    expect((await r.get(`${GATE_RIGHTS_PATH}/..%2f..`)).status).toBe(404);
    expect(bytesOf(g.home)).toEqual(before);
    // Another start of the server makes another token.
    expect((await (await room(g.home)).session()).token).not.toBe(
      session.token,
    );
  });

  it("is the delegate OFS_ACTOR names when an agent started it, with the rights the config gives", async () => {
    const g = await atShipGate("delegate");
    const r = await room(g.home, AGENT);
    expect((await r.session()).acts).toEqual({
      kind: "delegate",
      name: "foreman-bot",
    });
    const undeclared = await rights(r, g.gateId);
    expect(undeclared).toMatchObject({ may: false });
    expect(JSON.stringify(undeclared)).toContain(
      'this machine declares no delegate \\"foreman-bot\\"',
    );
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    expect(await rights(r, g.gateId)).toEqual({
      may: true,
      choices: ["approve"],
    });
    declare(g.home, {
      "foreman-bot": { gates: [{ factory: "another", gate: "ship" }] },
    });
    expect(JSON.stringify(await rights(r, g.gateId))).toContain(
      "no rule of this delegate covers",
    );
  });

  it("gives a delegate no gate that only a person may answer", async () => {
    const g = await atShipGate("personal", {
      shipGateXOfs: "            answeredBy: person\n",
    });
    declare(g.home, {
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    const r = await room(g.home, AGENT);
    expect(JSON.stringify(await rights(r, g.gateId))).toContain(
      "so only a person may answer it",
    );
  });

  it("is nobody for an agent that names no delegate, and for a worker of a task", async () => {
    const g = await atShipGate("nobody");
    for (const [started, why] of [
      [{ CLAUDECODE: "1", OFS_ACTOR: "" }, "inside a coding agent"],
      [{ CLAUDECODE: "1", OFS_ACTOR: " \n " }, "inside a coding agent"],
      [{ OFS_AGENT_SESSION: "1", OFS_ACTOR: "foreman-bot" }, "never answers"],
    ] as const) {
      const r = await room(g.home, started);
      const session = await r.session();
      expect(session.acts.kind).toBe("none");
      expect(JSON.stringify(session.acts)).toContain(why);
      expect(await rights(r, g.gateId)).toMatchObject({ may: false });
      // Its token is for starting a task (act-start.test.ts): with it too, no gate is answered.
      expect(session.start).toEqual({ may: true });
      const sent = await r.answer({ gate: g.gateId, choice: "approve" });
      expect(sent.status).toBe(403);
      expect(refusal(sent).error).toContain(why);
    }
    // The refusal of the route itself, behind the token: the person-only sentence and the command.
    await expect(
      recordAnswer(
        personEnv({ OFS_HOME: g.home }),
        { kind: "none", reason: "nobody acts here" },
        { gate: g.gateId, choice: "approve" },
      ),
    ).rejects.toMatchObject({
      status: 403,
      message: "nobody acts here",
      command: `ofs answer ${g.gateId} approve`,
    });
    expect(await answers(g)).toEqual([]);
  });

  it("is nobody on a server started read-only, whose acting routes answer 403", async () => {
    const g = await atShipGate("readonly");
    const r = await room(g.home, PERSON, { readOnly: true });
    const session = await r.session();
    const reason = expect.stringContaining("--read-only");
    expect(session).toEqual({
      acts: { kind: "none", reason },
      start: { may: false, reason },
    });
    expect(await rights(r, g.gateId)).toMatchObject({ may: false });
    for (const method of ["POST", "GET", "PUT"]) {
      const sent = await send(r.port, method, ANSWER_PATH, {
        Origin: r.origin,
        "Content-Type": "application/json",
      });
      expect([method, sent.status]).toEqual([method, 403]);
      expect(refusal(sent).error).toContain("--read-only");
    }
    expect(await answers(g)).toEqual([]);
  });

  it("is nobody for whoever holds an access token: a hosted control room does not act yet", async () => {
    const g = await atShipGate("hosted");
    const digest = createHash("sha256").update("a-token").digest();
    const r = await room(g.home, PERSON, { access: tokenAccess(digest) });
    const bearer = { Authorization: "Bearer a-token" };
    const session = Session.parse(
      JSON.parse((await r.get(SESSION_PATH, bearer)).body),
    );
    expect(session.acts).toMatchObject({ kind: "none" });
    expect(JSON.stringify(session.acts)).toContain("sign-in");
    expect(session.token).toBeUndefined();
    await expect(
      recordAnswer(personEnv({ OFS_HOME: g.home }), session.acts, {
        gate: g.gateId,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await answers(g)).toEqual([]);
  });
});

describe("an answer from the page", () => {
  it("is the person's, recorded as ofs answer records one, from the control room", async () => {
    const g = await atShipGate("answered");
    const r = await room(g.home);
    const sent = await r.answer({
      gate: g.gateId,
      choice: "approve",
      text: "Ship it behind a flag.",
    });
    expect(sent.status, sent.body).toBe(200);
    expect(JSON.parse(sent.body)).toEqual({
      gate: { id: g.gateId, taskId: g.taskId },
      runnerAlive: false,
    });
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        gateId: g.gateId,
        choice: "approve",
        text: "Ship it behind a flag.",
        by: "human",
        channel: "control-room",
        interactive: false,
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
    expect(await rights(r, g.gateId)).toEqual({
      may: false,
      reason: `gate ${g.gateId} is already answered`,
    });
    // A second answer changes nothing, and says so.
    const again = await r.answer({ gate: g.gateId, choice: "reject" });
    expect(again.status).toBe(409);
    expect(await answers(g)).toHaveLength(1);
    // The task did not run in the server: it waits for a runner, as after `ofs answer --no-run`.
    const types = (await logOf(g.home, g.taskId)).map((event) => event.type);
    expect(types.slice(types.indexOf("gate.answered"))).toEqual([
      "gate.answered",
      "gate.answer_rejected",
    ]);
  });

  it("is the delegate's when an agent started the server, never the person's", async () => {
    const g = await atShipGate("asdelegate");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    const r = await room(g.home, AGENT);
    const sent = await r.answer({ gate: g.gateId, choice: "approve" });
    expect(sent.status, sent.body).toBe(200);
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        choice: "approve",
        by: "delegate",
        delegate: "foreman-bot",
        rule: { factory: g.factory, gate: "ship", answers: ["approve"] },
        channel: "control-room",
        interactive: false,
        actor: { kind: "delegate", name: "foreman-bot", via: "control-room" },
      }),
    ]);
  });

  it("carries the criteria changes of an answer that sends the task back to work", async () => {
    const w = await waiting({ given: [OLD, "Given no name, it says so."] });
    const r = await room(w.home);
    // The session is told the list such an answer changes, and which answer may change it: the
    // rule the answer itself is held to (`criteriaRefusalAt`), asked before anything is sent.
    expect(await rights(r, w.gateId)).toEqual({
      may: true,
      choices: ["ship", "rework"],
      criteria: {
        list: [
          { id: "AC1", text: OLD },
          { id: "AC2", text: "Given no name, it says so." },
        ],
        with: ["rework"],
      },
    });
    const sent = await r.answer({
      gate: w.gateId,
      choice: "rework",
      text: "Formal was wrong.",
      removeCriteria: ["AC1"],
      changeCriteria: [{ id: "AC2", text: "Given no name, it asks." }],
      addCriteria: [NEW],
    });
    expect(sent.status, sent.body).toBe(200);
    const log = await logOf(w.home, w.taskId);
    expect(log.find((e) => e.type === "gate.answered")?.payload).toMatchObject({
      choice: "rework",
      text: "Formal was wrong.",
      channel: "control-room",
      criteria: [
        { id: "AC2", text: "Given no name, it asks." },
        { id: "AC3", text: NEW },
      ],
      criteriaOps: [
        { op: "remove", id: "AC1" },
        { op: "change", id: "AC2", text: "Given no name, it asks." },
        { op: "add", id: "AC3", text: NEW },
      ],
    });
  });

  it("takes a whole list of criteria as texts", async () => {
    const w = await waiting({ given: [OLD] });
    const r = await room(w.home);
    const empty = await r.answer({
      gate: w.gateId,
      choice: "rework",
      criteria: [" "],
    });
    expect([empty.status, refusal(empty).error]).toEqual([
      422,
      "criteria holds no criterion",
    ]);
    const sent = await r.answer({
      gate: w.gateId,
      choice: "rework",
      criteria: [OLD, NEW],
    });
    expect(sent.status, sent.body).toBe(200);
    const log = await logOf(w.home, w.taskId);
    expect(log.find((e) => e.type === "gate.answered")?.payload).toMatchObject({
      criteria: [
        { id: "AC1", text: OLD },
        { id: "AC2", text: NEW },
      ],
    });
  });
});
