/**
 * Starting a task from the control room (docs/ui.md, "Acting from the page"): `POST /api/act/start`
 * queues what `ofs run --detach` would, as whoever started the server, and runs nothing of it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Refused, START_PATH, Started } from "../../src/app/act.js";
import { registerFactory } from "../../src/registry/registry.js";
import { logOf, registered } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { personEnv, useTemp, writeFactory } from "../runtime/helpers.js";
import { PERSON, room } from "./act-helpers.js";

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

  it("an agent may start one, as `ofs run` lets it, and is recorded as an agent", async () => {
    const h = await home("start-agent");
    for (const env of [
      { CLAUDECODE: "1", OFS_ACTOR: "" },
      { CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" },
    ]) {
      const r = await room(h.home, env);
      expect((await r.session()).start).toEqual({ may: true });
      const sent = await r.act(START_PATH, {
        factory: h.factory,
        request: "a",
      });
      expect(sent.status, sent.body).toBe(200);
      const { task } = Started.parse(JSON.parse(sent.body));
      expect((await created(h.home, task.id))?.payload["actor"]).toEqual({
        kind: "agent",
        name: "agent",
        via: "control-room",
      });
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
