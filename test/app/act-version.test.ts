// @module-tag protection
/**
 * A released version answered from the control room (docs/execution.md, "Marking a version done"):
 * what `GET /api/inbox` lists of it, that the button gives the marks and opens what is wrong once
 * however often it is pressed, and who may.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { VERSION_PATH, VersionActed } from "../../src/app/act-version.js";
import { readConfig } from "../../src/registry/config.js";
import { logOf } from "../review/helpers.js";
import { useTemp } from "../runtime/helpers.js";
import { statesHome } from "../runtime/states-kit.js";
import { AGENT, PERSON, refusal, room, type Room } from "./act-helpers.js";

const temp = useTemp();

const Inbox = z.object({
  versions: z
    .array(
      z.looseObject({
        version: z.string(),
        tasks: z.array(z.looseObject({ id: z.string() })),
      }),
    )
    .optional(),
});

const versionsOf = async (r: Room) =>
  Inbox.parse(JSON.parse((await r.get("/api/inbox")).body)).versions;

/** Four tasks in version 1.4.0, and the factory's id. */
async function released() {
  const s = await statesHome(temp);
  const tasks = [
    await s.toTry(s.commit(), "Open an exported note"),
    await s.landed(s.commit()),
    await s.landed(s.commit()),
    await s.landed(s.commit()),
  ] as const;
  const commit = s.commit();
  await s.release("1.4.0", commit);
  const factory = readConfig(s.env).factories[0]?.id ?? "";
  return { s, tasks, commit, factory };
}

describe("a released version at the page", () => {
  it("is one entry, and pressed twice at once it marks three and opens one", async () => {
    const { s, tasks, commit, factory } = await released();
    const [first, second, third, wrong] = tasks;
    const r = await room(s.home);
    expect(await versionsOf(r)).toEqual([
      expect.objectContaining({
        version: "1.4.0",
        commit,
        state: "Merged",
        tasks: [
          expect.objectContaining({
            id: first,
            title: "make a change",
            try: "Open an exported note",
          }),
          ...[second, third, wrong].map((id) =>
            expect.objectContaining({ id }),
          ),
        ],
      }),
    ]);
    // Its own address loads: after a reload, in a new window, pasted.
    const place = await r.get(`/${factory}/inbox/1.4.0`);
    expect(place.status).toBe(200);
    expect(place.headers["content-type"]).toContain("text/html");

    const body = {
      factory,
      version: "1.4.0",
      done: [first, second, third],
      wrong: [{ task: wrong, note: "The menu is empty" }],
    };
    const both = await Promise.all([
      r.act(VERSION_PATH, body),
      r.act(VERSION_PATH, body),
    ]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(
      both
        .map((sent) => VersionActed.parse(JSON.parse(sent.body)))
        .toSorted((a, b) => b.done - a.done),
    ).toEqual([
      { done: 3, reopened: 1, runnerAlive: false },
      { done: 0, reopened: 0, runnerAlive: false },
    ]);
    for (const id of [first, second, third])
      expect(await s.marks(id)).toEqual([
        expect.objectContaining({
          mark: "tried",
          commit,
          by: "human",
          channel: "control-room",
          actor: { kind: "person", name: "sam", via: "control-room" },
        }),
      ]);
    const reopened = (await logOf(s.home, wrong)).filter(
      ({ type }) => type === "task.reopened",
    );
    expect(reopened.map(({ payload }) => payload)).toEqual([
      expect.objectContaining({
        reason: "The menu is empty",
        channel: "control-room",
      }),
    ]);
    expect(await versionsOf(r)).toBeUndefined();

    // A window that still shows the four, and says that all of them work.
    const late = await r.act(VERSION_PATH, { ...body, done: tasks, wrong: [] });
    expect(late.status).toBe(409);
    expect(refusal(late).error).toContain("Nothing was recorded");
    expect(await s.marks(wrong)).toEqual([]);
  });

  it("is not a coding agent's to answer, and the refusal has the command", async () => {
    const { s, tasks, factory } = await released();
    const r = await room(s.home, { ...PERSON, ...AGENT });
    const sent = await r.act(VERSION_PATH, {
      factory,
      version: "1.4.0",
      done: [],
      wrong: [{ task: tasks[0], note: "Empty" }],
    });
    expect(sent.status).toBe(403);
    expect(refusal(sent).command).toContain(
      `ofs done 1.4.0 --factory ${factory}`,
    );
    expect(await versionsOf(r)).toHaveLength(1);
  });
});
