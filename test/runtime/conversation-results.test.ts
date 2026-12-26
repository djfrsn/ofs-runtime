// @module-tag data
/**
 * What came back in a task's turns, from the agent to the server (docs/events.md, "What came back
 * in a turn"): the record in the log, the file of each turn and how long it stays, the routes that
 * give it, and the places it never reaches. A scripted agent, a scratch home, no model.
 */
import { existsSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import { startAppServer } from "../../src/app/server/server.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { SimulatedCrash } from "../../src/exec/errors.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { ResultFile } from "../../src/exec/results.js";
import { Store } from "../../src/exec/store.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import { PUBLISHED_TYPES } from "../../src/published/events.js";
import { readPublished } from "../../src/published/read.js";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import type { ConversationResponse } from "../../src/ui/server/api/conversation-types.js";
import {
  call,
  change,
  plan,
  played,
  read,
  run,
  textOf,
  thought,
} from "../harness/conversation-kit.js";
import { http, json, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const NAME = "conversation-factory";
const DAY = 86_400_000;
/** What a tool gave back: it may be nowhere but in the turn's file. */
const MARK = "CAME-BACK-3141";

const TURN: SessionUpdate[] = [
  thought(`hm ${MARK}`),
  plan([`do ${MARK}`, "pending"]),
  ...read("src/a.ts", `<script>alert("${MARK}")</script>`),
  ...change("src/a.ts", MARK, `${MARK} new`),
  ...run("npm test", `${MARK} failed`, true),
  ...read(".env", MARK),
  ...call(
    "shot",
    { kind: "read" },
    {
      content: [
        ...textOf(MARK),
        {
          type: "content",
          content: { type: "image", mimeType: "image/png", data: "iVBORw0=" },
        },
        {
          type: "content",
          content: {
            type: "image",
            mimeType: "image/svg+xml",
            data: "PHN2Zz4=",
          },
        },
      ],
    },
  ),
];

/** A factory whose agent plays these updates in the turn of `implement`. */
async function setup(
  options: { updates?: SessionUpdate[]; keep?: boolean; days?: number } = {},
) {
  const { updates = TURN, keep = true, days } = options;
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: NAME,
    repositories: [],
    factoryExtra: `x-ofs:\n  complaints: true\n${days === undefined ? "" : `  keepResultsDays: ${days}\n`}`,
  });
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(dir, { env });
  /** What becomes of a turn once its results are written. */
  let ending: (() => void) | undefined;
  const driverFactory: DriverFactory = () => {
    const agent = new FakeAgent(scriptTable(sampleRules()));
    return {
      runTurn: async (request) => {
        const result = await agent.runTurn(request);
        if (!keep || request.meta.stage !== "implement") return result;
        const { conversation, toolCalls } = played(
          updates,
          present(request.results, "the place for results"),
          { cwd: request.cwd, thinking: "summary" },
        );
        ending?.();
        return {
          ...result,
          toolCalls,
          ...(conversation !== undefined && { conversation }),
        };
      },
      close: () => agent.close(),
    };
  };
  const ofs = (args: string[]) =>
    cli(args, { home, cwd: dir, driverFactory, runtime: { pollMs: 1 } });
  const use = <T>(fn: (store: Store) => T): T => {
    const store = Store.open({ name: NAME, root: dir }, { env });
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  const folder = join(
    use((store) => store.paths.dir),
    "results",
  );
  const files = () => (existsSync(folder) ? readdirSync(folder) : []);
  return {
    home,
    env,
    folder,
    files,
    ofs,
    use,
    fail: (how: (() => void) | undefined) => {
      ending = how;
    },
    task: async () => taskIdFrom((await ofs(["run", "Change it"])).out),
    completed: (id: string) =>
      present(
        use((store) => store.events(id)).find(
          (e): e is Extract<OfsEvent, { type: "turn.completed" }> =>
            e.type === "turn.completed" && e.stage === "implement",
        ),
        "the turn",
      ),
    /** Makes every file as old as this. */
    age: (time: number) => {
      const at = new Date(Date.now() - time);
      for (const name of files()) utimesSync(join(folder, name), at, at);
    },
  };
}

/** Asks the server of this home, and closes it. */
async function served<T>(
  env: NodeJS.ProcessEnv,
  ask: (port: number) => Promise<T>,
): Promise<T> {
  const home = new ReadHome({ env });
  const server = await startAppServer({ home, port: 0, webRoot: PAGE_ROOT });
  try {
    return await ask(server.port);
  } finally {
    await server.close();
    home.close();
  }
}

const conversationOf = (port: number, id: string) =>
  json<ConversationResponse>(port, `/api/task/${id}/visit/1/conversation`);

describe("the record of a turn", () => {
  it("is in the log by reference, with the kinds and sizes of what came back (AC1)", async () => {
    const t = await setup();
    const id = await t.task();
    const { conversation } = t.completed(id).payload;
    expect(conversation).toMatchObject({
      entries: 7,
      results: { file: 2, change: 1, output: 1, picture: 1 },
      file: t.files()[0],
    });
    const [name = ""] = t.files();
    const file = statSync(join(t.folder, name));
    expect(file.size).toBe(conversation?.bytes);
    if (process.platform !== "win32") expect(file.mode & 0o077).toBe(0);
    expect((await t.ofs(["verify", id])).code).toBe(0);
  });

  it("takes nothing more into a file that was removed in the middle of the turn", async () => {
    const t = await setup();
    t.use((store) => {
      const file = new ResultFile(store);
      expect(file.put(Buffer.from("one"))).toEqual({ at: 0, bytes: 3 });
      file.discard();
      expect(file.put(Buffer.from("two"))).toBeUndefined();
      file.blank({ at: 0, bytes: 3 });
    });
    expect(t.files()).toEqual([]);
  });

  it("leaves no file behind a turn that failed, and one behind a runner that died", async () => {
    const failed = await setup();
    failed.fail(() => {
      throw new Error("the agent went away");
    });
    await failed.ofs(["run", "Change it"]);
    expect(failed.files()).toEqual([]);

    const died = await setup();
    died.fail(() => {
      throw new SimulatedCrash("the runner died");
    });
    await died.ofs(["run", "Change it"]).catch(() => undefined);
    expect(died.files()).toHaveLength(1);
    died.age(15 * DAY);
    died.fail(undefined);
    expect((await died.ofs(["start", "--drain"])).code).toBe(0);
    // The old one is gone; the turn that was run again has its own.
    expect(died.files().length).toBeLessThanOrEqual(1);
    for (const name of died.files())
      expect(statSync(join(died.folder, name)).mtimeMs).toBeGreaterThan(
        Date.now() - DAY,
      );
  });
});

describe("the server", () => {
  it("lists a stage's conversation by reference, and gives a content when it is asked for (AC8)", async () => {
    const t = await setup();
    const id = await t.task();
    await served(t.env, async (port) => {
      const listed = await http(port, `/api/task/${id}/visit/1/conversation`);
      expect(listed.body).not.toContain(MARK);
      const { turns } = await conversationOf(port, id);
      expect(turns).toHaveLength(1);
      const { entries, event, notKept } = present(turns[0], "a turn");
      expect(notKept).toBeUndefined();
      expect(entries.map(({ type }) => type)).toEqual([
        "thinking",
        "todo",
        ...Array.from({ length: 5 }, () => "call"),
      ]);
      // From the start of the turn on; the clock goes on a second each time it is read.
      expect(entries[0]).toMatchObject({
        at: "2026-12-01T10:00:01.000Z",
        endedAt: "2026-12-01T10:00:03.000Z",
        summary: true,
      });
      const of = (content: number, page = "") =>
        http(port, `/api/task/${id}/conversation/${event}/${content}${page}`);
      const calls = entries.flatMap((e) => (e.type === "call" ? [e] : []));
      const parts = calls.map(({ result }) => result?.parts ?? []);
      expect(calls[0]).toMatchObject({
        n: 1,
        call: { n: 1, kind: "read" },
        locations: [{ path: "src/a.ts", line: 1 }],
        result: { kind: "file" },
      });
      expect(calls[2]?.result).toMatchObject({ kind: "output", exitCode: 1 });

      // HTML in a result is text.
      const html = await of(parts[0]?.[0]?.id ?? 0);
      expect(html.body).toBe(`<script>alert("${MARK}")</script>`);
      expect(html.headers["content-type"]).toBe("text/plain; charset=utf-8");
      expect(html.headers["x-content-type-options"]).toBe("nosniff");
      const page = await of(parts[0]?.[0]?.id ?? 0, "?limit=8");
      expect(page.body).toBe("<script>");
      expect(page.headers["x-next-offset"]).toBe("8");

      // A secret file's content says that it is not kept (AC4).
      expect(parts[3]).toMatchObject([{ notKept: { why: "secret-file" } }]);
      const secret = await of(parts[3]?.[0]?.id ?? 0);
      expect(secret).toMatchObject({
        status: 200,
        headers: { "x-not-kept": "secret-file" },
      });
      expect(secret.body).toMatch(/^Not kept/);

      const [, png, svg] = parts[4] ?? [];
      expect((await of(png?.id ?? 0)).headers["content-type"]).toBe(
        "image/png",
      );
      expect((await of(svg?.id ?? 0)).headers["content-type"]).toBe(
        "text/plain; charset=utf-8",
      );
      expect((await of(9999)).status).toBe(404);
      const other = `/api/task/${id}/conversation/e-abcdefgh/1`;
      expect((await http(port, other)).status).toBe(404);
    });
  });

  it("says that results could not be kept when their file went during the turn (AC5)", async () => {
    const t = await setup();
    t.fail(() => {
      for (const name of t.files()) rmSync(join(t.folder, name));
    });
    const id = await t.task();
    expect(t.completed(id).payload.conversation).toMatchObject({
      entries: 7,
      bytes: 0,
    });
    await served(t.env, async (port) => {
      const [turn] = (await conversationOf(port, id)).turns;
      expect(turn?.notKept).toBeUndefined();
      const [thinking, todo, first, , , secret] = turn?.entries ?? [];
      const lost = { notKept: { why: "not-written" } };
      expect(thinking).toMatchObject({ text: lost });
      expect(todo).toMatchObject({ list: lost });
      expect(first).toMatchObject({ input: lost, result: { parts: [lost] } });
      // What was not kept for another reason still says that one.
      expect(secret).toMatchObject({
        result: { parts: [{ notKept: { why: "secret-file" } }] },
      });
      const content = `/api/task/${id}/conversation/${turn?.event}/1`;
      const { body } = await http(port, content);
      expect(body).toBe("Not kept: it could not be written to disk.");
    });
    expect((await t.ofs(["verify", id])).code).toBe(0);
  });

  it("says of a turn without results that none are kept (AC5)", async () => {
    const t = await setup({ keep: false });
    const id = await t.task();
    expect(t.completed(id).payload.conversation).toBeUndefined();
    await served(t.env, async (port) => {
      const { turns } = await conversationOf(port, id);
      expect(turns).toMatchObject([
        { notKept: { why: "not-recorded" }, entries: [] },
      ]);
      const content = `/api/task/${id}/conversation/${turns[0]?.event}/1`;
      expect(await http(port, content)).toMatchObject({
        status: 200,
        headers: { "x-not-kept": "not-recorded" },
      });
    });
  });
});

describe("a turn that did not complete", () => {
  it.each([
    ["failed", new Error("the agent went away")],
    [
      "was refused at a usage limit",
      Object.assign(new Error("limit"), {
        limit: new AgentLimit("weekly limit", Date.now() + DAY),
      }),
    ],
  ])("because it %s says so, and names nothing to ask by", async (_, error) => {
    const t = await setup();
    t.fail(() => {
      throw error;
    });
    const id = taskIdFrom((await t.ofs(["run", "Change it", "--detach"])).out);
    await t.ofs(["start", "--drain"]);
    const ends = t.use((store) => store.events(id)).map(({ type }) => type);
    expect(ends).not.toContain("turn.completed");
    expect(ends.includes("turn.limited")).toBe("limit" in error);
    await served(t.env, async (port) => {
      const [turn] = (await conversationOf(port, id)).turns;
      expect(turn).toMatchObject({
        turn: { running: false },
        notKept: { why: "not-completed" },
      });
      expect(turn?.event).toBeUndefined();
    });
    expect(t.files()).toEqual([]);
  });
});

describe("the days results are kept (AC5)", () => {
  it.each([
    { days: undefined, kept: 13, removed: 15 },
    { days: 3, kept: 2, removed: 4 },
  ])(
    "are $days in the factory: kept after $kept, removed after $removed",
    async (row) => {
      const t = await setup(row.days === undefined ? {} : { days: row.days });
      const id = await t.task();
      t.age(row.kept * DAY);
      await t.ofs(["start", "--drain"]);
      expect(t.files()).toHaveLength(1);
      t.age(row.removed * DAY);
      await t.ofs(["start", "--drain"]);
      expect(t.files()).toEqual([]);
      // A second look finds nothing to do.
      expect((await t.ofs(["start", "--drain"])).code).toBe(0);
      await served(t.env, async (port) => {
        const { turns } = await conversationOf(port, id);
        expect(turns[0]?.notKept?.why).toBe("expired");
        expect(turns[0]?.entries).toHaveLength(7);
        expect(turns[0]?.entries[0]).toMatchObject({
          text: { notKept: { why: "expired" } },
        });
        const content = `/api/task/${id}/conversation/${turns[0]?.event}/1`;
        const answer = await http(port, content);
        expect(answer.status).toBe(200);
        expect(answer.body).toMatch(/^Not kept any more/);
      });
      expect((await t.ofs(["verify", id])).code).toBe(0);
    },
  );

  it("are looked at after a task that was run by itself", async () => {
    const t = await setup();
    await t.task();
    const [old] = t.files();
    t.age(15 * DAY);
    await t.task();
    expect(t.files()).toHaveLength(1);
    expect(t.files()).not.toContain(old);
  });
});

describe("what came back in a turn", () => {
  it("is not in a task's log, its export, the complaints or the events a plugin sees (AC6)", async () => {
    const t = await setup();
    const id = await t.task();
    // It is kept, so that its absence elsewhere says something.
    expect(t.completed(id).payload.conversation?.bytes).toBeGreaterThan(0);
    for (const args of [
      ["log", id],
      ["log", id, "--json"],
      ["show", id],
      ["show", id, "--json"],
      ["complaints", "--json"],
    ]) {
      const { code, out, err } = await t.ofs(args);
      expect(code, args.join(" ")).toBe(0);
      expect(out + err, args.join(" ")).not.toContain(MARK);
    }
    const [entry] = readConfig(t.env).factories;
    const published = readPublished(present(entry, "the factory"), {
      types: PUBLISHED_TYPES,
      limit: 1000,
      env: t.env,
    });
    const seen = JSON.stringify(published);
    expect(seen).toContain(id);
    expect(seen).not.toContain(MARK);
    expect(seen).not.toContain('conversation":');
    // Not even the blobs of the log hold it, which stay when the results go.
    const blobs = t.use((store) => store.blobDir);
    const record = t.completed(id).payload.conversation?.record;
    expect(existsSync(blobs)).toBe(true);
    expect(t.use((s) => record && s.readText(record))).not.toContain(MARK);
  });
});
