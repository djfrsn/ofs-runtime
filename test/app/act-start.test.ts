/**
 * Starting a task from the control room (docs/ui.md, "Acting from the page"): `POST /api/act/start`
 * queues what `ofs run --detach` would, as whoever started the server, and runs nothing of it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACT_BODY_LIMIT,
  ACT_TOKEN_HEADER,
  Refused,
  START_BODY_LIMIT,
  START_PATH,
  Started,
} from "../../src/app/act.js";
import { registerFactory } from "../../src/registry/registry.js";
import { copyRepo } from "../helpers/repo-template.js";
import { logOf, registered } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { gitIn, personEnv, useTemp, writeFactory } from "../runtime/helpers.js";
import { PERSON, room, send } from "./act-helpers.js";

const temp = useTemp();

/** A scratch home with one small factory, nothing started. */
async function home(prefix: string, factoryExtra = "") {
  const dir = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  await registerFactory(
    writeFactory(temp(prefix), {
      name: factory,
      repositories: [],
      factoryExtra,
    }),
    { env: personEnv({ OFS_HOME: dir }) },
  );
  return { home: dir, factory };
}

const created = async (at: string, taskId: string) =>
  (await logOf(at, taskId)).find((event) => event.type === "task.created");

describe("starting a task from the page", () => {
  it("queues the task of a person as that person, with its key, name and criteria, and runs nothing", async () => {
    const h = await home("start");
    const r = await room(h.home);
    expect(await r.session()).toMatchObject({ start: { may: true } });
    const sent = await r.act(START_PATH, {
      factory: h.factory,
      request: "  make the greeting kinder  ",
      ticket: "X-kinder",
      name: "Kinder greeting",
      criteria: "1. The greeting names the reader\n2. No test is removed\n",
    });
    expect(sent.status, sent.body).toBe(200);
    const started = Started.parse(JSON.parse(sent.body));
    expect(started.runnerAlive).toBe(false);
    const event = await created(h.home, started.task.id);
    expect(event?.payload["actor"]).toEqual({
      kind: "person",
      name: "sam",
      via: "control-room",
    });
    expect(event?.payload).toMatchObject({
      request: "make the greeting kinder",
      ticket: "X-kinder",
      name: "Kinder greeting",
      criteria: [
        { id: "AC1", text: "The greeting names the reader" },
        { id: "AC2", text: "No test is removed" },
      ],
    });
    // Queued, and left there: the server ran no step of it.
    const log = await logOf(h.home, started.task.id);
    expect(log.some((e) => e.type.startsWith("stage."))).toBe(false);
    const read = await r.get(`/api/task/${started.task.id}`);
    expect(JSON.parse(read.body)).toMatchObject({
      task: { status: "queued" },
    });
    // The route cannot be asked to run it: the body has no such field, and the call says detach.
    expect(
      (
        await r.act(START_PATH, {
          factory: h.factory,
          request: "x",
          detach: false,
        })
      ).status,
    ).toBe(400);
    expect(
      readFileSync(
        new URL("../../src/app/server/act/start.ts", import.meta.url),
        "utf8",
      ),
    ).toMatch(/detach: true,/);
  });
});

describe("starting a task for a branch", () => {
  it("records the branch, and answers one that does not exist with the close names and the command", async () => {
    const dir = temp("start-branch-home");
    const checkout = join(temp("start-branch-repo"), "app");
    copyRepo(checkout, { "README.md": "# demo\n" });
    gitIn(checkout, "branch", "epic");
    const { factory } = await registerFactory(
      writeFactory(temp("start-branch"), {
        name: "start-branch-factory",
        repositories: [{ owner: "acme-test", name: "app" }],
      }),
      {
        env: personEnv({ OFS_HOME: dir }),
        checkouts: { "acme-test/app": checkout },
      },
    );
    const r = await room(dir);
    const body = { factory: factory.id, request: "greet" };
    const typo = await r.act(START_PATH, { ...body, branch: "epik" });
    expect(typo.status, typo.body).toBe(422);
    const refused = Refused.parse(JSON.parse(typo.body));
    expect(refused.error).toContain("close to it: epic");
    expect(refused.command).toContain("--branch epik");
    const sent = await r.act(START_PATH, { ...body, branch: "epic" });
    expect(sent.status, sent.body).toBe(200);
    const { task } = Started.parse(JSON.parse(sent.body));
    // The word that has a model choose goes the same way; nothing is asked before the task runs.
    const auto = await r.act(START_PATH, { ...body, branch: "auto" });
    expect(auto.status, auto.body).toBe(200);
    const queued = Started.parse(JSON.parse(auto.body)).task;
    expect((await created(dir, queued.id))?.payload).toMatchObject({
      chooseBranch: true,
    });
    // The branch it lands on goes as another field, and is refused as the first one is.
    const other = { ...body, branch: "epic", landsIn: "mian" };
    const gone = await r.act(START_PATH, other);
    expect(gone.status, gone.body).toBe(422);
    expect(Refused.parse(JSON.parse(gone.body)).command).toContain(
      "--branch epic --lands-in mian",
    );
    const lands = await r.act(START_PATH, { ...other, landsIn: "main" });
    const landing = Started.parse(JSON.parse(lands.body)).task;
    expect((await created(dir, landing.id))?.payload).toMatchObject({
      startBranch: "epic",
      targetBranch: "main",
    });
    // The branch it starts from, and not the name of its own.
    expect((await created(dir, task.id))?.payload).toMatchObject({
      targetBranch: "epic",
      branch: `ofs/${task.id}`,
    });
  });
});

describe("starting a task with documents", () => {
  it("takes the documents a person chose, larger than another act may be, and keeps each one's text", async () => {
    const h = await home("start-documents");
    const r = await room(h.home);
    const long = `# The plan\n${'a "line" of it\n'.repeat(40_000)}`;
    expect(long.length).toBeGreaterThan(ACT_BODY_LIMIT);
    const body = { factory: h.factory, request: "build it" };
    const sent = await r.act(START_PATH, {
      ...body,
      documents: [
        { name: "plan.md", content: long },
        { name: "design.html", content: "<title>The field</title>" },
      ],
    });
    expect(sent.status, sent.body).toBe(200);
    const { task } = Started.parse(JSON.parse(sent.body));
    const read = await r.get(`/api/task/${task.id}`);
    expect(JSON.parse(read.body).task.documents).toMatchObject([
      {
        name: "plan.md",
        title: "The plan",
        by: { kind: "person" },
        actor: { kind: "person", name: "sam", via: "control-room" },
      },
      { name: "design.html", title: "The field" },
    ]);
    const text = await r.get(`/api/task/${task.id}/document/plan.md`);
    expect(text.body).toBe(long);
    // The rules of `ofs run --attach`, in its sentences, and no path of the server's disk is read.
    for (const [name, says] of [
      ["photo.png", /\.html, \.htm, \.md, \.txt/],
      ["../../etc/hosts.md", /plain file name/],
    ] as const) {
      const refused = await r.act(START_PATH, {
        ...body,
        documents: [{ name, content: "x" }],
      });
      expect([refused.status, refused.body]).toEqual([422, refused.body]);
      expect(Refused.parse(JSON.parse(refused.body)).error).toMatch(says);
    }
    // Refused by its length alone: nothing of the body is sent, so nothing is cut off under way.
    const { token } = await r.session();
    const over = await send(r.port, "POST", START_PATH, {
      Origin: r.origin,
      "Content-Type": "application/json",
      "Content-Length": String(START_BODY_LIMIT + 1),
      [ACT_TOKEN_HEADER]: token ?? "",
    });
    expect(over.status).toBe(413);
  });

  it("an agent may start one, as `ofs run` lets it, and is recorded as an agent, marked where a task started the server", async () => {
    const h = await home("start-agent");
    const agent = { kind: "agent", name: "agent", via: "control-room" };
    const ofTask = true;
    for (const [env, actor] of [
      [{ CLAUDECODE: "1", OFS_ACTOR: "" }, agent],
      [{ CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" }, agent],
      // Started inside a task: by its agent, and by a command of it.
      [{ OFS_AGENT_SESSION: "1" }, { ...agent, ofTask }],
      [
        { OFS_TASK_ID: "t-other", ...PERSON },
        { kind: "person", name: "sam", via: "control-room", ofTask },
      ],
    ] as const) {
      const r = await room(h.home, env);
      expect((await r.session()).start).toEqual({ may: true });
      const sent = await r.act(START_PATH, {
        factory: h.factory,
        request: "a",
      });
      expect(sent.status, sent.body).toBe(200);
      const { task } = Started.parse(JSON.parse(sent.body));
      expect((await created(h.home, task.id))?.payload["actor"]).toEqual(actor);
    }
  });

  it("is refused read-only and with an access token, and what the runtime refuses is said in its words", async () => {
    const made = await registered(temp, ANTHROPIC_ONLY, {
      xofs: { request: { criteria: "required" } },
    });
    const h = { home: made.home, factory: "review-test" };
    const body = { factory: h.factory, request: "a change" };
    const readOnly = await room(h.home, PERSON, { readOnly: true });
    expect((await readOnly.act(START_PATH, body, "x")).status).toBe(403);

    const r = await room(h.home);
    const refused = async (sent: unknown, status: number, says: RegExp) => {
      const answer = await r.act(START_PATH, sent);
      expect([answer.status, answer.body]).toEqual([status, answer.body]);
      const { error, command } = Refused.parse(JSON.parse(answer.body));
      expect(error).toMatch(says);
      return command;
    };
    // The factory requires criteria: the runtime's own sentence, and the command.
    expect(await refused(body, 422, /requires acceptance criteria/)).toBe(
      `ofs run --detach --factory ${h.factory} -- 'a change'`,
    );
    await refused({ ...body, criteria: "x".repeat(4001) }, 422, /at most 4000/);
    await refused(
      { ...body, criteria: "One", ticket: "not a key" },
      422,
      /not a ticket key/,
    );
    await refused(
      { ...body, factory: "no-such-factory" },
      404,
      /no-such-factory/,
    );
    for (const bad of [{ factory: h.factory }, { ...body, request: "  " }])
      expect((await r.act(START_PATH, bad)).status).toBe(400);
    // Nothing was created by any of them.
    const overview = JSON.parse((await r.get("/api/overview")).body);
    expect(overview.factories[0].counts).toMatchObject({ queued: 0 });
  });
});
