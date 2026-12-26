/**
 * A message to a worker, sent from the control room (docs/ui.md, "Acting from the page"):
 * `POST /api/act/task/say` logs what `ofs say` logs, and `GET /api/task/<id>/messages` says where
 * each message stands and whether the task takes one, by the rule the command is held to.
 */
import { readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { TASK_ACT_PATH } from "../../src/app/act.js";
import { logOf } from "../review/helpers.js";
import { cli, fakeDrivers } from "../runtime/helpers.js";
import {
  AGENT,
  atShipGate,
  declare,
  PERSON,
  refusal,
  room,
  type Room,
} from "./act-helpers.js";

const SAY = `${TASK_ACT_PATH}/say`;
const WORDS = 'Keep "quiet" too:\n  -q isn\'t enough. ';

const sentIn = async (g: { home: string; taskId: string }) =>
  (await logOf(g.home, g.taskId)).filter((e) => e.type === "message.sent");

const Messages = z.object({
  messages: z.array(z.looseObject({ deliveredAt: z.string().optional() })),
  reply: z.record(z.string(), z.string()),
  workers: z.array(z.looseObject({ name: z.string() })).optional(),
});

const messagesOf = async (r: Room, taskId: string) => {
  const got = await r.get(`/api/task/${taskId}/messages`);
  expect(got.status, got.body).toBe(200);
  return Messages.parse(JSON.parse(got.body));
};

it("logs what ofs say logs: the exact words, the conversation, and the person, by way of the control room", async () => {
  const g = await atShipGate("say-page");
  const r = await room(g.home);
  // A task at its gate takes a message: it goes with the worker's next prompt.
  expect(await messagesOf(r, g.taskId)).toMatchObject({
    messages: [],
    reply: { to: "implementer" },
  });
  const sent = await r.act(SAY, {
    task: g.taskId,
    to: "implementer",
    text: WORDS,
  });
  expect(sent.status, sent.body).toBe(200);
  const said = await cli(["say", g.taskId, WORDS], {
    home: g.home,
    env: PERSON,
  });
  expect(said.code, said.err).toBe(0);
  const [page, command] = (await sentIn(g)).map((e) => e.payload);
  expect(page).toEqual({
    ...command,
    channel: "control-room",
    interactive: false,
    actor: { kind: "person", name: "sam", via: "control-room" },
  });
  expect(page).toMatchObject({
    to: "implementer",
    sessionKey: `${g.taskId}:implementer`,
    text: WORDS,
  });
  expect((await messagesOf(r, g.taskId)).messages).toEqual([
    {
      id: expect.any(String),
      to: "implementer",
      text: WORDS,
      sentAt: expect.any(String),
      from: "sam",
      noTurnAhead: true,
      state: "waiting",
    },
    expect.objectContaining({ text: WORDS, from: "sam" }),
  ]);
});

it("refuses a task that ended with the sentence of ofs say, which the read gives before anything is sent", async () => {
  const g = await atShipGate("say-ended");
  const r = await room(g.home);
  // The factory has no worker of that name, and blank words are no message.
  const unknown = await r.act(SAY, { task: g.taskId, to: "nobody", text: "x" });
  expect(unknown.status).toBe(404);
  expect(refusal(unknown).error).toContain('has no worker "nobody"');
  const blank = await r.act(SAY, { task: g.taskId, text: " \n" });
  expect(blank.status).toBe(409);
  expect(refusal(blank).error).toBe("a message needs words");

  await r.act(SAY, { task: g.taskId, text: "never read" });
  const ended = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: fakeDrivers().factory,
  });
  expect(ended.code, ended.err).toBe(0);
  const late = await r.act(SAY, { task: g.taskId, text: "-q too" });
  expect(late.status).toBe(409);
  const command = await cli(["say", g.taskId, "x"], {
    home: g.home,
    env: PERSON,
  });
  const { messages, reply } = await messagesOf(r, g.taskId);
  expect(reply).toEqual({ refused: refusal(late).error });
  expect(command.err).toContain(refusal(late).error);
  expect(refusal(late).command).toBe(`ofs say ${g.taskId} -- '-q too'`);
  // The command of a refusal is one a terminal reads, words that begin with a dash included.
  const dashed = await cli(["say", g.taskId, "--", "-q too"], {
    home: g.home,
    env: PERSON,
  });
  expect(dashed.err).toContain(refusal(late).error);
  expect(messages).toEqual([
    expect.not.objectContaining({ deliveredAt: expect.anything() }),
  ]);
  expect(messages[0]?.["state"]).toBe("never-delivered");
});

it("says when the turn that carried a message ended", async () => {
  const g = await atShipGate("say-delivered");
  const r = await room(g.home);
  // The stage after the gate is the foreman's: its prompt carries the message.
  await r.act(SAY, { task: g.taskId, to: "foreman", text: WORDS });
  const on = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: fakeDrivers().factory,
  });
  expect(on.code, on.err).toBe(0);
  const [message] = (await messagesOf(r, g.taskId)).messages;
  expect(message?.deliveredAt).toBeDefined();
  expect(message?.["state"]).toBe("delivered");
  // The time is the one `ofs show` prints for it.
  const shown = await cli(["show", g.taskId, "--json"], { home: g.home });
  expect(shown.out).toContain(`"deliveredAt": "${message?.deliveredAt}"`);
});

it("says of a message that arrived during a turn that it did, and when, once", async () => {
  const g = await atShipGate("say-during");
  const r = await room(g.home);
  const inner = fakeDrivers();
  const during: unknown[] = [];
  const on = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: (ctx) => {
      const agent = inner.factory(ctx);
      return {
        // The stage after the gate is the foreman's: it is written to while that turn runs.
        runTurn: async (request) => {
          await new Promise<void>((resolve) => {
            request.onSteerable?.(async () => {
              resolve();
              return true;
            });
            void r.act(SAY, { task: g.taskId, to: "foreman", text: WORDS });
          });
          // The agent has it: another process reads that while the turn runs, and not before.
          await expect
            .poll(async () => {
              const [message] = (await messagesOf(r, g.taskId)).messages;
              return message?.["inTurn"];
            })
            .toBe(true);
          during.push(...(await messagesOf(r, g.taskId)).messages);
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      };
    },
  });
  expect(on.code, on.err).toBe(0);
  expect(inner.calls().filter((c) => c.kind === "stage")).toHaveLength(1);
  expect(during).toEqual([
    {
      id: expect.any(String),
      to: "foreman",
      text: WORDS,
      sentAt: expect.any(String),
      from: "sam",
      inTurn: true,
      state: "waiting",
    },
  ]);
  const { messages } = await messagesOf(r, g.taskId);
  expect(messages).toEqual([
    expect.objectContaining({
      text: WORDS,
      deliveredAt: expect.any(String),
      duringTurn: true,
    }),
  ]);
  expect(messages[0]).not.toHaveProperty("inTurn");
  const shown = await cli(["show", g.taskId], { home: g.home });
  const line = `(delivered during the turn, at ${messages[0]?.deliveredAt})`;
  expect(shown.out.split(line)).toHaveLength(2);
  const log = await cli(["log", g.taskId], { home: g.home });
  expect(log.out).toContain(
    `1 message delivered to foreman during the turn, at ${messages[0]?.deliveredAt}`,
  );
});

it("a delegate's message waits in the task's list under the delegate's name", async () => {
  const g = await atShipGate("say-delegate");
  declare(g.home, {
    "foreman-bot": { commands: [{ factory: g.factory, commands: ["say"] }] },
  });
  const agent = await room(g.home, AGENT);
  const sent = await agent.act(SAY, { task: g.taskId, text: WORDS });
  expect(sent.status, sent.body).toBe(200);
  const { messages } = await messagesOf(agent, g.taskId);
  expect(messages).toEqual([
    expect.objectContaining({
      to: "implementer",
      text: WORDS,
      from: expect.stringMatching(/^foreman-bot \(delegate\) for /),
    }),
  ]);
  expect(messages[0]).not.toHaveProperty("deliveredAt");
});

it("is refused for a delegate no rule gives say, and on a server that only reads", async () => {
  const g = await atShipGate("say-refused");
  declare(g.home, {
    "foreman-bot": { commands: [{ factory: g.factory, commands: ["retry"] }] },
  });
  const agent = await room(g.home, AGENT);
  const asked = await agent.act(SAY, { task: g.taskId, text: "x" });
  expect(asked.status).toBe(403);
  expect(refusal(asked).error).toContain(
    'no rule of delegate "foreman-bot" gives it say',
  );
  const readOnly = await room(g.home, PERSON, { readOnly: true });
  expect(
    (await readOnly.act(SAY, { task: g.taskId, text: "x" }, "x")).status,
  ).toBe(403);
  // It still says whom a message would go to: that is a read.
  expect((await messagesOf(readOnly, g.taskId)).reply).toEqual({
    to: "implementer",
  });
  expect(await sentIn(g)).toEqual([]);
});

it("holds a message until the turn ends where the page says so, and says it was never delivered when the task ends first", async () => {
  const g = await atShipGate("say-held");
  const r = await room(g.home);
  const held = { task: g.taskId, text: WORDS, way: "after-turn" };
  expect((await r.act(SAY, held)).status).toBe(200);
  expect((await r.act(SAY, { ...held, way: "later" })).status).toBe(400);
  const said = await cli(["say", g.taskId, WORDS, "--after-turn"], {
    home: g.home,
    env: PERSON,
  });
  expect(said.code, said.err).toBe(0);
  // Its stage is over: there is no turn to hold it for.
  expect(said.out).toContain("the task has no further turn for implementer");
  expect((await sentIn(g)).map((e) => e.payload["way"])).toEqual([
    "after-turn",
    "after-turn",
  ]);
  const shown = async () =>
    (await cli(["show", g.taskId], { home: g.home })).out;
  expect(await shown()).toContain(
    "(not delivered; sent to be held until this worker's turn had ended: the task has no further turn for implementer.",
  );
  const waits = { way: "after-turn", state: "waiting" };
  expect((await messagesOf(r, g.taskId)).messages).toMatchObject([
    waits,
    waits,
  ]);

  const cancelled = await cli(["cancel", g.taskId], {
    home: g.home,
    env: PERSON,
  });
  expect(cancelled.code, cancelled.err).toBe(0);
  const never = { way: "after-turn", state: "never-delivered" };
  expect((await messagesOf(r, g.taskId)).messages).toMatchObject([
    never,
    never,
  ]);
  expect(await shown()).toContain(
    `(not delivered; sent to be held until this worker's turn had ended: the task is cancelled. It goes on where it stood with: ofs retry ${g.taskId})`,
  );
  // The command of a refusal does the same from a terminal.
  expect(refusal(await r.act(SAY, { ...held, text: "x" })).command).toBe(
    `ofs say ${g.taskId} --after-turn x`,
  );
});

it("ofs say --after-turn in a running turn is delivered right after it, and ofs show says that it was held", async () => {
  const g = await atShipGate("say-held-turn");
  const inner = fakeDrivers();
  let handed = 0;
  const on = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: (ctx) => {
      const agent = inner.factory(ctx);
      return {
        // The stage after the gate is the foreman's: its first turn is written to, and takes messages.
        runTurn: async (request) => {
          request.onSteerable?.(async () => {
            handed += 1;
            return true;
          });
          if (inner.calls().length === 0) {
            const said = await cli(
              ["say", g.taskId, "--to", "foreman", "--after-turn", WORDS],
              { home: g.home, env: PERSON },
            );
            expect(said.code, said.err).toBe(0);
          }
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      };
    },
  });
  expect(on.code, on.err).toBe(0);
  expect(handed).toBe(0);
  expect(inner.calls().map((c) => c.prompt.includes(WORDS))).toEqual([
    false,
    true,
  ]);
  const shown = await cli(["show", g.taskId], { home: g.home });
  expect(shown.out).toMatch(
    /\(delivered with the turn that ended at \S+; sent to be held until this worker's turn had ended\)/,
  );
});

it("names each worker of the blueprint with its model, what it does, and whether it takes a message in a turn", async () => {
  const g = await atShipGate("say-workers", {
    implementerExtra: "x-role: builder\n",
    roles: { builder: { adapter: "antigravity", model: "claude-opus-5-5" } },
  });
  const r = await room(g.home);
  const [turn] = (await logOf(g.home, g.taskId)).filter(
    (e) => e.type === "turn.completed",
  );
  const implementer = {
    name: "implementer",
    stages: ["implement"],
    adapter: "antigravity",
    model: "claude-opus-5-5",
    state: "idle",
    lastWorkedAt: turn?.time,
    takesMessageInTurn: false,
  };
  const foreman = {
    name: "foreman",
    stages: ["report"],
    adapter: "claude-code",
    model: "test-model",
    takesMessageInTurn: true,
  };
  expect((await messagesOf(r, g.taskId)).workers).toEqual([
    { ...foreman, state: "not-started" },
    implementer,
  ]);

  let during: unknown;
  const inner = fakeDrivers();
  const on = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: (ctx) => {
      const agent = inner.factory(ctx);
      return {
        // The stage after the gate is the foreman's.
        runTurn: async (request) => {
          during = (await messagesOf(r, g.taskId)).workers;
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      };
    },
  });
  expect(on.code, on.err).toBe(0);
  expect(during).toEqual([{ ...foreman, state: "working" }, implementer]);
  expect((await messagesOf(r, g.taskId)).workers).toEqual([
    { ...foreman, state: "idle", lastWorkedAt: expect.any(String) },
    implementer,
  ]);
});

it("names no stage of a worker whose stages are all commands: its agent has no turn in one", async () => {
  const g = await atShipGate("say-command", {
    reportXOfs: "      x-ofs: { run: { command: echo done, shell: sh } }\n",
  });
  const r = await room(g.home);
  expect((await messagesOf(r, g.taskId)).workers).toMatchObject([
    { name: "foreman", stages: [], state: "not-started" },
    { name: "implementer", stages: ["implement"], state: "idle" },
  ]);
});

it("reads the messages of a task whose blueprint was not kept, without its workers", async () => {
  const g = await atShipGate("say-old");
  const r = await room(g.home);
  await r.act(SAY, { task: g.taskId, to: "foreman", text: WORDS });
  const before = await messagesOf(r, g.taskId);
  expect(before.workers).toHaveLength(2);
  const [created] = (await logOf(g.home, g.taskId)).filter(
    (e) => e.type === "task.created",
  );
  const digest = z.string().parse(created?.payload["factoryDigest"]);
  const copy = readdirSync(g.home, { recursive: true, encoding: "utf8" }).find(
    (file) => basename(file) === digest,
  );
  rmSync(join(g.home, copy ?? "no copy"));
  const { workers, ...after } = await messagesOf(r, g.taskId);
  expect(workers).toBeUndefined();
  expect(after).toEqual({ messages: before.messages, reply: before.reply });
});
