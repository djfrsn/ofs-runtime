/**
 * The acting routes of the control room's server (docs/ui.md, "The acting routes"): who a server
 * acts as, by the environment it was started in; what it says a session may do at one gate; every
 * refusal of an act, each with nothing logged; and the record an answer leaves, which is the one
 * `ofs answer` leaves but for its channel. Nothing here calls a model.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ACT_BODY_LIMIT,
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  GATE_RIGHTS_PATH,
  GateRights,
  Refused,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import { tokenAccess } from "../../src/app/server/access.js";
import { recordAnswer } from "../../src/app/server/act/answer.js";
import {
  type AppServerOptions,
  startAppServer,
} from "../../src/app/server/server.js";
import { updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { logOf } from "../review/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { NEW, OLD, waiting } from "../runtime/rework-helpers.js";
import { PAGE_ROOT } from "../ui/helpers.js";

const temp = useTemp();

/** The person these tests are: a fixture names no user of the machine it runs on. */
const PERSON = { OFS_ACTOR: "sam" };
/** A coding agent's shell that names the delegate it acts as. */
const AGENT = { CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" };

interface Gated {
  home: string;
  factory: string;
  taskId: string;
  gateId: string;
}

/** A scratch home with one task of a small factory waiting at its `ship` gate (approve | reject). */
async function atShipGate(
  prefix: string,
  spec: { shipGateXOfs?: string } = {},
): Promise<Gated> {
  const home = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  await registerFactory(
    writeFactory(temp(prefix), { name: factory, repositories: [], ...spec }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const started = await cli(["run", "make a change", "--factory", factory], {
    home,
    driverFactory: fakeDrivers().factory,
  });
  expect(started.code, started.err).toBe(0);
  return {
    home,
    factory,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
  };
}

const declare = (home: string, delegates: Record<string, DelegateMapping>) =>
  updateConfig(personEnv({ OFS_HOME: home }), (config) => {
    config.delegates = delegates;
  });

interface Room {
  port: number;
  origin: string;
  /** `GET` of a path, as the page's own script sends it. */
  get(path: string, headers?: Record<string, string>): Promise<Sent>;
  /** `POST` of a body to the answer route, with the headers given and no others. */
  post(body: string, headers: Record<string, string>): Promise<Sent>;
  /** An answer as the page sends it: its origin, the session's token, JSON. */
  answer(body: unknown, token?: string): Promise<Sent>;
  session(): Promise<Session>;
}

interface Sent {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<Sent> {
  return new Promise((done, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          done({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** The control room over `home`, started in the environment `started` adds to a person's. */
async function room(
  home: string,
  started: NodeJS.ProcessEnv = PERSON,
  options: Partial<AppServerOptions> = {},
): Promise<Room> {
  const read = new ReadHome({ env: personEnv({ OFS_HOME: home, ...started }) });
  const server = await startAppServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    ...options,
  });
  closing.push(async () => {
    await server.close();
    read.close();
  });
  const { port } = server;
  const origin = `http://127.0.0.1:${port}`;
  const get: Room["get"] = (path, headers = {}) =>
    send(port, "GET", path, headers);
  const session = async () =>
    Session.parse(JSON.parse((await get(SESSION_PATH)).body));
  const post: Room["post"] = (body, headers) =>
    send(port, "POST", ANSWER_PATH, headers, body);
  return {
    port,
    origin,
    get,
    post,
    session,
    answer: async (body, token) =>
      post(JSON.stringify(body), {
        Origin: origin,
        "Content-Type": "application/json",
        [ACT_TOKEN_HEADER]: token ?? (await session()).token ?? "",
      }),
  };
}

const rights = async (r: Room, gateId: string) =>
  GateRights.parse(
    JSON.parse((await r.get(`${GATE_RIGHTS_PATH}/${gateId}`)).body),
  );

const refusal = (sent: Sent) => Refused.parse(JSON.parse(sent.body));

/** The payloads of the answers in a task's log. */
const answers = async (g: Gated) =>
  (await logOf(g.home, g.taskId))
    .filter((event) => event.type === "gate.answered")
    .map((event) => event.payload);

/** Every file of a home with the SHA-256 of its bytes, but for what SQLite writes while reading. */
function bytesOf(home: string): Record<string, string> {
  const names = readdirSync(home, { recursive: true, encoding: "utf8" })
    .filter((name) => !/-(?:shm|wal)$/.test(name))
    .toSorted();
  const out: Record<string, string> = {};
  for (const name of names) {
    try {
      out[name] = createHash("sha256")
        .update(readFileSync(join(home, name)))
        .digest("hex");
    } catch {
      out[name] = "folder";
    }
  }
  return out;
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
      expect(session.token).toBeUndefined();
      expect(await rights(r, g.gateId)).toMatchObject({ may: false });
      // Not even with a token: the server made one, and gave it to nobody.
      const sent = await r.answer({ gate: g.gateId, choice: "approve" }, "x");
      expect(sent.status).toBe(403);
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
    expect(session).toEqual({
      acts: { kind: "none", reason: expect.stringContaining("--read-only") },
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

describe("an act that is refused", () => {
  it("has its own answer for each rule it breaks, never a CORS header, and logs nothing", async () => {
    const g = await atShipGate("refused");
    const r = await room(g.home);
    const { token = "" } = await r.session();
    const good = {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: token,
    };
    const body = JSON.stringify({ gate: g.gateId, choice: "approve" });
    const without = (name: string) =>
      Object.fromEntries(Object.entries(good).filter(([key]) => key !== name));
    const cases: [what: string, sent: Promise<Sent>, status: number][] = [
      ["GET", send(r.port, "GET", ANSWER_PATH, good), 405],
      ["PUT", send(r.port, "PUT", ANSWER_PATH, good, body), 405],
      ["no Origin", r.post(body, without("Origin")), 403],
      [
        "another site's Origin",
        r.post(body, { ...good, Origin: "http://evil.example" }),
        403,
      ],
      [
        "this address on another port",
        r.post(body, { ...good, Origin: "http://127.0.0.1:1" }),
        403,
      ],
      ["Origin null", r.post(body, { ...good, Origin: "null" }), 403],
      ["no token", r.post(body, without(ACT_TOKEN_HEADER)), 403],
      [
        "a wrong token",
        r.post(body, { ...good, [ACT_TOKEN_HEADER]: `${token}x` }),
        403,
      ],
      ["no Content-Type", r.post(body, without("Content-Type")), 415],
      [
        "a form",
        r.post(body, {
          ...good,
          "Content-Type": "application/x-www-form-urlencoded",
        }),
        415,
      ],
      [
        "plain text",
        r.post(body, { ...good, "Content-Type": "text/plain" }),
        415,
      ],
      [
        "a body over the limit",
        r.post(
          JSON.stringify({ gate: g.gateId, text: "x".repeat(ACT_BODY_LIMIT) }),
          good,
        ),
        413,
      ],
      ["a body that is not JSON", r.post("{", good), 400],
      ["a body that is no object", r.post('"approve"', good), 400],
      ["no gate", r.post(JSON.stringify({ choice: "approve" }), good), 400],
      [
        "a field the route does not know",
        r.post(JSON.stringify({ gate: g.gateId, as: "sam" }), good),
        400,
      ],
      [
        "a whole list with single changes",
        r.post(
          JSON.stringify({
            gate: g.gateId,
            criteria: ["a"],
            addCriteria: ["b"],
          }),
          good,
        ),
        400,
      ],
      ["a gate that is not there", r.answer({ gate: "g-nosuch" }), 404],
      ["what is no gate id", r.answer({ gate: "../state.db" }), 404],
      [
        "an answer the gate does not take",
        r.answer({ gate: g.gateId, choice: "maybe" }),
        422,
      ],
      ["no answer at all", r.answer({ gate: g.gateId }), 422],
      [
        "criteria with an answer that does not send the task back",
        r.answer({ gate: g.gateId, choice: "approve", addCriteria: ["More."] }),
        422,
      ],
      ["another act", send(r.port, "POST", "/api/act/cancel", good, body), 404],
    ];
    for (const [what, sending, status] of cases) {
      const sent = await sending;
      expect([what, sent.status]).toEqual([what, status]);
      expect(refusal(sent).error, what).not.toBe("");
      expect(
        Object.keys(sent.headers).filter((h) => h.startsWith("access-control")),
        what,
      ).toEqual([]);
      expect(sent.headers["content-security-policy"], what).toContain(
        "form-action 'none'",
      );
      expect(sent.headers["set-cookie"], what).toBeUndefined();
    }
    expect(
      (await send(r.port, "GET", ANSWER_PATH, good)).headers["allow"],
    ).toBe("POST");
    // A refusal of the runtime comes with the command that does the same from a terminal.
    const invalid = await r.answer({ gate: g.gateId, choice: "maybe" });
    expect(refusal(invalid).command).toBe(`ofs answer ${g.gateId} maybe`);
    expect(invalid.body).not.toContain(g.home);
    expect(await answers(g)).toEqual([]);
    // Every other address still answers only GET.
    const read = await send(r.port, "POST", SESSION_PATH, good, body);
    expect([read.status, read.headers["allow"]]).toEqual([405, "GET"]);
  });

  it("refuses a delegate what its rule does not allow, in the words of the command line", async () => {
    const g = await atShipGate("notallowed");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    const r = await room(g.home, AGENT);
    const sent = await r.answer({ gate: g.gateId, choice: "reject" });
    expect(sent.status).toBe(403);
    expect(refusal(sent)).toEqual({
      error: expect.stringContaining(
        "refusing to answer a gate as foreman-bot: its rule for",
      ),
      command: `ofs answer ${g.gateId} reject`,
    });
    declare(g.home, {});
    const undeclared = await r.answer({ gate: g.gateId, choice: "approve" });
    expect(undeclared.status).toBe(403);
    expect(refusal(undeclared).error).toContain("declares no delegate");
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
