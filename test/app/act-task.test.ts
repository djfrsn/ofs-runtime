/**
 * A person's commands for a task, given from the control room (docs/ui.md, "Acting from the page"):
 * `POST /api/act/task/<cancel | pause | stop | resume | retry | resolve | accept | rename>` writes what the command writes, as
 * whoever started the server, and is refused where the command line would refuse the same process.
 */
import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  ACT_TOKEN_HEADER,
  Acted,
  rightsWith,
  TASK_ACT_PATH,
  TASK_RIGHTS_PATH,
  TaskRights,
} from "../../src/app/act.js";
import { pathless } from "../../src/app/server/act/refused.js";
import { logOf } from "../review/helpers.js";
import {
  AGENT,
  atShipGate,
  declare,
  PERSON,
  refusal,
  room,
  type Room,
  send,
  type Sent,
} from "./act-helpers.js";
import { scratchTask as task, type Scratch } from "./act-task-helpers.js";

/** What a page sends for a command: the task and what the command takes. */
type Body = Record<string, string>;

const give = (r: Room, act: string, body: Body, token?: string) =>
  r.act(`${TASK_ACT_PATH}/${act}`, body, token);

const taken = async (r: Room, act: string, body: Body) => {
  const sent = await give(r, act, body);
  expect(sent.status, sent.body).toBe(200);
  return Acted.parse(JSON.parse(sent.body));
};

const rightsOf = async (r: Room, taskId: string) =>
  TaskRights.parse(
    JSON.parse((await r.get(`${TASK_RIGHTS_PATH}/${taskId}`)).body),
  );

const eventsOf = async (s: Scratch, type: string) =>
  (await logOf(s.home, s.taskId))
    .filter((event) => event.type === type)
    .map((event) => event.payload);

const Shown = z.object({
  task: z.object({
    holds: z.array(z.unknown()),
    steppedIn: z.array(z.unknown()),
  }),
});
const Counted = z.object({
  held: z.array(z.unknown()),
  factories: z.array(z.object({ listed: z.object({ held: z.number() }) })),
});

const SAM = { kind: "person", name: "sam", via: "control-room" };
const FROM_THE_PAGE = {
  by: "human",
  channel: "control-room",
  interactive: false,
  actor: SAM,
};

describe("a person's commands for a task, from the page", () => {
  it("cancel ends a task that has not ended, with the reason, and is refused for one that has", async () => {
    const s = await task("cancel", "gate");
    const r = await room(s.home);
    expect(await rightsOf(r, s.taskId)).toEqual(
      rightsWith(() => ({ may: true })),
    );
    const done = await taken(r, "cancel", {
      task: s.taskId,
      reason: "superseded",
    });
    expect(done).toMatchObject({
      task: { id: s.taskId, status: "cancelled" },
      runnerAlive: false,
    });
    expect(await eventsOf(s, "task.cancelled")).toEqual([
      expect.objectContaining({ ...FROM_THE_PAGE, reason: "superseded" }),
    ]);
    const again = await give(r, "cancel", { task: s.taskId });
    expect(again.status).toBe(409);
    expect(refusal(again)).toEqual({
      error: `task ${s.taskId} is already cancelled`,
      command: `ofs cancel ${s.taskId}`,
    });
    expect(await eventsOf(s, "task.cancelled")).toHaveLength(1);
  });

  it("cancel runs the factory's finally steps when no runner holds the task, as ofs cancel does", async () => {
    const s = await task("finally", "gate", (yaml) =>
      yaml.replace(
        "blueprint:\n  worker: foreman\n",
        "blueprint:\n  worker: foreman\n  x-ofs:\n    finally:\n      - name: mark\n        shell: sh\n        command: printf done > finally-ran\n",
      ),
    );
    const r = await room(s.home);
    await taken(r, "cancel", { task: s.taskId });
    // The step ran in the server's process, before the route answered, and the log says so.
    const types = (await logOf(s.home, s.taskId)).map((e) => e.type);
    expect(types.filter((type) => type.startsWith("finally."))).toEqual(
      expect.arrayContaining(["finally.started", "finally.ended"]),
    );
    expect(types.indexOf("task.cancelled")).toBeLessThan(
      types.indexOf("finally.started"),
    );
  });

  it("retry makes a failed task runnable again, and takes no task that did not fail", async () => {
    const s = await task("retry", "failed");
    const r = await room(s.home);
    const done = await taken(r, "retry", { task: s.taskId, note: "try again" });
    expect(done.task.status).not.toBe("failed");
    expect(await eventsOf(s, "task.retried")).toEqual([
      expect.objectContaining({ ...FROM_THE_PAGE, note: "try again" }),
    ]);
    // The server continued nothing: no step ran after the retry.
    const log = await logOf(s.home, s.taskId);
    expect(log.at(-1)?.type).toBe("task.retried");
    const again = await give(r, "retry", { task: s.taskId });
    expect(again.status).toBe(409);
    expect(refusal(again).error).toContain(
      "only a failed or cancelled task can be retried",
    );
  });

  it("retry takes a cancelled task, which waits at its gate again", async () => {
    const s = await task("stopped", "cancelled");
    const r = await room(s.home);
    const done = await taken(r, "retry", { task: s.taskId });
    expect(done.task.status).toBe("waiting_gate");
    expect(await eventsOf(s, "task.retried")).toEqual([
      expect.objectContaining(FROM_THE_PAGE),
    ]);
  });

  it("resolve records the note, needs one, and names no folder when a commit is not found", async () => {
    const s = await task("resolve", "failed");
    const r = await room(s.home);
    expect((await give(r, "resolve", { task: s.taskId })).status).toBe(400);
    expect(
      (await give(r, "resolve", { task: s.taskId, note: "  " })).status,
    ).toBe(400);
    expect(
      (await give(r, "resolve", { task: s.taskId, note: "x", commit: "main" }))
        .status,
    ).toBe(400);
    // `room` checks that no answer names the home: the runtime's sentence lists folders of it.
    const lost = await give(r, "resolve", {
      task: s.taskId,
      note: "done by hand",
      commit: "abcdef12",
    });
    expect(lost.status, lost.body).not.toBe(200);
    expect(await eventsOf(s, "task.resolved")).toEqual([]);
    const done = await taken(r, "resolve", {
      task: s.taskId,
      note: "done by hand",
    });
    expect(done.task.status).toBe("failed");
    expect(await eventsOf(s, "task.resolved")).toEqual([
      expect.objectContaining({ ...FROM_THE_PAGE, note: "done by hand" }),
    ]);
  });
});

describe("accepting a change of the factory, and what every command is held to", () => {
  it("a commit that no repository of the task holds is refused without the folders the runtime's sentence lists", async () => {
    const s = await task("lost-commit", "failed-in-repo");
    const r = await room(s.home);
    const lost = await give(r, "resolve", {
      task: s.taskId,
      note: "done by hand",
      commit: "abcdef12",
    });
    expect(lost.status, lost.body).toBe(409);
    expect(refusal(lost).error).toContain(
      `commit abcdef12 is in none of the repositories of task ${s.taskId}: acme-test/lost-commit`,
    );
    for (const folder of [s.home, s.checkout ?? "", s.dir])
      expect(lost.body).not.toContain(folder);
    expect(await eventsOf(s, "task.resolved")).toEqual([]);
  });

  it("files of the factory that do not validate are not accepted, and the refusal names no folder", async () => {
    const s = await task("accept-broken", "older");
    writeFileSync(join(s.dir, "factory.yaml"), "name: [\n");
    const r = await room(s.home);
    const sent = await give(r, "accept", { task: s.taskId });
    expect(sent.status, sent.body).toBe(422);
    expect(sent.body).not.toContain(s.dir);
    expect(await eventsOf(s, "factory.accepted")).toEqual([]);
  });

  it("holds a command to every rule of an act: its own page, the token, JSON, a POST", async () => {
    const g = await atShipGate("task-guard");
    const r = await room(g.home);
    const { token = "" } = await r.session();
    const path = `${TASK_ACT_PATH}/cancel`;
    const good = {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: token,
    };
    const body = JSON.stringify({ task: g.taskId });
    const post = (headers: Record<string, string>) =>
      send(r.port, "POST", path, headers, body);
    const cases: [what: string, sent: Promise<Sent>, status: number][] = [
      ["GET", send(r.port, "GET", path, good), 405],
      ["another site", post({ ...good, Origin: "http://evil.example" }), 403],
      [
        "no token",
        post({ Origin: good.Origin, "Content-Type": "application/json" }),
        403,
      ],
      [
        "a wrong token",
        post({ ...good, [ACT_TOKEN_HEADER]: `${token}x` }),
        403,
      ],
      ["a form", post({ ...good, "Content-Type": "text/plain" }), 415],
    ];
    for (const [what, sent, status] of cases)
      expect([what, (await sent).status]).toEqual([what, status]);
    const log = await logOf(g.home, g.taskId);
    expect(log.some((e) => e.type === "task.cancelled")).toBe(false);
  });

  it("a refusal names no folder of the machine: the home by its name, a checkout not at all", () => {
    // The sentence of `ofs resolve --commit` for a commit no repository of the task holds.
    const said =
      "commit abcdef12 is in none of the repositories of task t-a: acme/web (/srv/scratch-home/tasks/t-a/web), acme/api (/srv/checkouts/api), acme/win (C:\\work\\win)";
    expect(pathless(said, "/srv/scratch-home")).toBe(
      "commit abcdef12 is in none of the repositories of task t-a: acme/web ($OFS_HOME/tasks/t-a/web), acme/api, acme/win",
    );
  });

  it("accept takes the factory's files as they are for a task on older ones, as the person or as a delegate the config names", async () => {
    const s = await task("accept", "older");
    const person = await room(s.home);
    await taken(person, "accept", { task: s.taskId });
    expect(await eventsOf(s, "factory.accepted")).toEqual([
      expect.objectContaining({
        by: "human",
        channel: "control-room",
        actor: SAM,
      }),
    ]);
    const again = await give(person, "accept", { task: s.taskId });
    expect(again.status).toBe(409);

    const d = await task("accept-as", "older");
    const agent = await room(d.home, AGENT);
    // Not declared: the rights say what is missing, and the route says the same.
    expect((await rightsOf(agent, d.taskId)).accept).toEqual({
      may: false,
      reason: expect.stringContaining("declares no delegate"),
    });
    const undeclared = await give(agent, "accept", { task: d.taskId });
    expect(undeclared.status).toBe(403);
    expect(refusal(undeclared).command).toBe(
      `ofs accept ${d.taskId} --as foreman-bot`,
    );
    declare(d.home, { "foreman-bot": { accept: [{ factory: d.factory }] } });
    expect(await rightsOf(agent, d.taskId)).toEqual({
      ...rightsWith(() => ({
        may: false,
        reason: expect.stringContaining("no rule of delegate"),
      })),
      accept: { may: true },
      // A rename needs no rule: whoever may start a task may rename one.
      rename: { may: true },
    });
    await taken(agent, "accept", { task: d.taskId });
    expect(await eventsOf(d, "factory.accepted")).toEqual([
      expect.objectContaining({
        by: "delegate",
        delegate: "foreman-bot",
        channel: "control-room",
        actor: { kind: "delegate", name: "foreman-bot", via: "control-room" },
      }),
    ]);
  });
});

/** The name the page of the task and the list of tasks give. */
const nameOf = async (r: Room, s: Scratch) => {
  const page = await r.get(`/api/task/${s.taskId}`);
  const list = await r.get("/api/tasks");
  const Named = z.looseObject({ name: z.string().optional() });
  const { task: one } = z
    .looseObject({ task: Named })
    .parse(JSON.parse(page.body));
  const [row] = z
    .looseObject({ tasks: z.array(Named) })
    .parse(JSON.parse(list.body)).tasks;
  return [one.name, row?.name];
};

describe("a new name, from the page", () => {
  it.each(["gate", "failed"] as const)(
    "is recorded once for a task that is at %s, given by its reads at once, and taken away by an empty one",
    async (how) => {
      const s = await task(`rename-${how}`, how);
      const r = await room(s.home);
      expect(await nameOf(r, s)).toEqual(["make a change", "make a change"]);
      const before = (await logOf(s.home, s.taskId)).length;
      const done = await taken(r, "rename", {
        task: s.taskId,
        name: " Fix login ",
      });
      expect(done.task.id).toBe(s.taskId);
      expect(await nameOf(r, s)).toEqual(["Fix login", "Fix login"]);
      await taken(r, "rename", { task: s.taskId, name: "" });
      expect(await nameOf(r, s)).toEqual([undefined, undefined]);
      expect(await eventsOf(s, "task.renamed")).toEqual([
        { ...FROM_THE_PAGE, name: "Fix login" },
        FROM_THE_PAGE,
      ]);
      expect(await logOf(s.home, s.taskId)).toHaveLength(before + 2);
    },
  );

  it("is refused by the rule of a name at the start, in its words, with the command that does the same", async () => {
    const s = await task("rename-refused", "gate");
    const r = await room(s.home);
    const long = await give(r, "rename", {
      task: s.taskId,
      name: "x".repeat(71),
    });
    expect(long.status).toBe(422);
    expect(refusal(long)).toEqual({
      error: "a title is at most 70 characters, and this one has 71",
      command: `ofs rename ${s.taskId} ${"x".repeat(71)}`,
    });
    const dash = await give(r, "rename", { task: "t-none", name: "-x y" });
    expect(dash.status).toBe(404);
    expect(refusal(dash).command).toBe("ofs rename t-none -- '-x y'");
    expect(await eventsOf(s, "task.renamed")).toEqual([]);
  });

  it("is an agent's to give where it may start a task, and nobody's on a server that only reads", async () => {
    const s = await task("rename-agent", "gate");
    const agent = await room(s.home, { CLAUDECODE: "1", OFS_ACTOR: "" });
    const rights = await rightsOf(agent, s.taskId);
    expect([rights.rename.may, rights.cancel.may]).toEqual([true, false]);
    await taken(agent, "rename", { task: s.taskId, name: "Fix login" });
    expect(await eventsOf(s, "task.renamed")).toEqual([
      expect.objectContaining({
        name: "Fix login",
        by: "agent",
        actor: expect.objectContaining({ kind: "agent", via: "control-room" }),
      }),
    ]);
    const readOnly = await room(s.home, PERSON, { readOnly: true });
    expect((await rightsOf(readOnly, s.taskId)).rename.may).toBe(false);
    const sent = await give(
      readOnly,
      "rename",
      { task: s.taskId, name: "x" },
      "x",
    );
    expect(sent.status).toBe(403);
    expect(await eventsOf(s, "task.renamed")).toHaveLength(1);
  });
});

describe("a command from a page that may not give it", () => {
  it("is refused for a delegate no rule gives it, an agent, a read-only server, a wrong act and a task that is not there", async () => {
    const g = await atShipGate("task-refused");
    declare(g.home, { "foreman-bot": { accept: [{ factory: g.factory }] } });
    const agent = await room(g.home, AGENT);
    for (const act of ["cancel", "retry", "resolve"]) {
      const sent = await give(agent, act, { task: g.taskId, note: "x" });
      expect([act, sent.status]).toEqual([act, act === "cancel" ? 400 : 403]);
    }
    const cancel = await give(agent, "cancel", { task: g.taskId });
    expect(cancel.status).toBe(403);
    // The refusal names the rule that would allow it, as the command line's does.
    expect(refusal(cancel)).toEqual({
      error: expect.stringContaining(
        `delegates.foreman-bot.commands: [{ factory: ${g.factory}, commands: [cancel] }]`,
      ),
      command: `ofs cancel ${g.taskId}`,
    });
    const nobody = await room(g.home, { CLAUDECODE: "1", OFS_ACTOR: "" });
    expect((await give(nobody, "cancel", { task: g.taskId })).status).toBe(403);
    expect((await rightsOf(nobody, g.taskId)).cancel.may).toBe(false);
    const readOnly = await room(g.home, PERSON, { readOnly: true });
    expect(
      (await give(readOnly, "cancel", { task: g.taskId }, "x")).status,
    ).toBe(403);

    const r = await room(g.home);
    // The address names the act: a body cannot name another, and no other act is there.
    expect(
      (await give(r, "retry", { task: g.taskId, act: "cancel" })).status,
    ).toBe(400);
    expect((await give(r, "delete", { task: g.taskId })).status).toBe(404);
    const missing = await give(r, "cancel", { task: "t-nosuch1" });
    expect(missing.status).toBe(404);
    expect((await r.get(`${TASK_RIGHTS_PATH}/t-nosuch1`)).status).toBe(404);
    const log = await logOf(g.home, g.taskId);
    expect(log.some((e) => e.type === "task.cancelled")).toBe(false);
  });
});

describe("a pause, from the page", () => {
  it("pause and stop hold a task with the note, resume lets it go on, and each is refused where the command is", async () => {
    const s = await task("pause", "gate");
    const r = await room(s.home);
    const body = { task: s.taskId };
    const early = await give(r, "resume", body);
    expect(early.status).toBe(409);
    expect(refusal(early)).toEqual({
      error: `task ${s.taskId} is not paused (it is waiting_gate), so there is nothing to resume`,
      command: `ofs resume ${s.taskId}`,
    });
    await taken(r, "pause", { ...body, note: "for the night" });
    // A second one changes nothing, as the command does.
    await taken(r, "stop", { ...body, note: "again" });
    expect(await eventsOf(s, "task.paused")).toEqual([
      expect.objectContaining({
        ...FROM_THE_PAGE,
        how: "pause",
        note: "for the night",
      }),
    ]);
    const shown = Shown.parse(
      JSON.parse((await r.get(`/api/task/${s.taskId}`)).body),
    ).task;
    expect(shown.holds).toEqual([
      expect.objectContaining({
        kind: "paused",
        pause: { how: "pause", by: "human", note: "for the night", actor: SAM },
      }),
    ]);
    expect(shown.steppedIn).toEqual([
      expect.objectContaining({ kind: "pause", text: "for the night" }),
    ]);
    // One count for its card and the list; nobody has to do anything about it.
    const overview = Counted.parse(
      JSON.parse((await r.get("/api/overview")).body),
    );
    expect(overview.held).toEqual([]);
    expect(overview.factories.map(({ listed }) => listed.held)).toEqual([1]);
    await taken(r, "resume", { ...body, note: "go on" });
    expect(await eventsOf(s, "task.resumed")).toEqual([
      expect.objectContaining({ ...FROM_THE_PAGE, note: "go on" }),
    ]);
    await taken(r, "stop", body);
    await taken(r, "cancel", body);
    const late = await give(r, "pause", body);
    expect(late.status).toBe(409);
    expect(refusal(late).error).toContain("is already cancelled");
  });
});
