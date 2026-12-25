/**
 * `examples/poll-factory` end to end with the scripted agent and a fixed clock the test moves by
 * hand: `ofs start` polls the trigger when its schedule comes due, each item starts one task, a
 * restart lists the same items and starts nothing, and a poll missed several times runs once.
 * No test sleeps, and the schedule is read on the injected clock only.
 */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  parseJson,
  useTemp,
} from "./helpers.js";
import { olderStore } from "./verify-helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/poll-factory", import.meta.url),
);

const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "changed greet.js" },
      { files: { "greet.js": "function greet() {\n  return 'hi';\n}\n" } },
    ),
  },
  { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
];

const AUTOMATION_TEXT =
  "An issue of the tracker is labelled ready. Make the change it asks for.";

async function setup() {
  const home = temp("home");
  const factory = join(temp("factory"), "poll-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  writeFileSync(join(repo, "greet.js"), "function greet() {}\n");
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "greet");
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${repo}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  return { home, factory, drivers: fakeDrivers(RULES) };
}

function store<T>(home: string, factory: string, read: (s: Store) => T): T {
  const opened = Store.open(
    { name: "poll-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return read(opened);
  } finally {
    opened.close();
  }
}

const Shown = z.looseObject({
  request: z.string(),
  status: z.string(),
  trigger: z.object({ automation: z.string(), key: z.string() }),
});

describe("examples/poll-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("polls when the schedule is due, starts one task per item, and never twice", async () => {
    const { home, factory, drivers } = await setup();
    let now = Date.parse("2026-03-04T10:01:00Z");
    const start = () =>
      cli(["start", "--drain"], {
        home,
        driverFactory: drivers.factory,
        runtime: { now: () => now, pollMs: 1 },
      });

    // The first look: the trigger is seen, and it is not due before 10:15.
    const early = await start();
    expect(early.code, early.out + early.err).toBe(0);
    expect(early.out).not.toContain("poll poll-factory/issues");
    expect(store(home, factory, (s) => s.polls())).toEqual([]);

    // The schedule comes due: one poll, two items, two tasks, run to their end.
    now = Date.parse("2026-03-04T10:15:20Z");
    const due = await start();
    expect(due.code, due.out + due.err).toBe(0);
    expect(due.out).toMatch(
      /poll poll-factory\/issues: 2 items, 2 new; started (t-[a-z0-9]+) \(issue-1\), (t-[a-z0-9]+) \(issue-2\)/,
    );
    const polls = store(home, factory, (s) => s.polls("issues"));
    expect(polls).toHaveLength(1);
    const [poll] = polls;
    expect(poll).toMatchObject({
      automation: "issues",
      at: "2026-03-04T10:15:20.000Z",
      result: "ok",
      exitCode: 0,
      items: 2,
      new: 2,
      held: [],
      refused: [],
    });
    expect(poll?.started.map((s) => s.key)).toEqual(["issue-1", "issue-2"]);
    const [first, second] = poll?.started ?? [];
    expect(due.out).toContain(`poll-factory ${first?.taskId} completed`);
    expect(due.out).toContain(`poll-factory ${second?.taskId} completed`);

    // Each task names its automation and its item, with the automation's text before the item's.
    const shown = parseJson(
      Shown,
      (await cli(["show", first?.taskId ?? "", "--json"], { home })).out,
    );
    expect(shown.trigger).toEqual({ automation: "issues", key: "issue-1" });
    expect(shown.request).toBe(
      `${AUTOMATION_TEXT}\n\nAdd a greeting function to greet.js.`,
    );
    expect(shown.status).toBe("completed");
    const text = await cli(["show", second?.taskId ?? ""], { home });
    expect(text.out).toContain(
      '  started by: automation issues, item "issue-2"',
    );
    const log = await cli(["log", first?.taskId ?? ""], { home });
    expect(log.out.split("\n")[0]).toContain(
      '(started by automation issues, item "issue-1")',
    );
    const jsonl = await cli(["log", first?.taskId ?? "", "--json"], { home });
    const created = z
      .looseObject({
        type: z.literal("task.created"),
        payload: z.looseObject({
          trigger: z.object({ automation: z.string(), key: z.string() }),
          criteria: z.array(z.object({ id: z.string(), text: z.string() })),
        }),
      })
      .parse(JSON.parse(jsonl.out.split("\n")[0] ?? ""));
    expect(created.payload.trigger).toEqual({
      automation: "issues",
      key: "issue-1",
    });
    expect(created.payload.criteria).toEqual([
      { id: "AC1", text: "greet() returns a greeting" },
    ]);

    // Stopped, then started again much later: the poll missed eleven times runs once, lists
    // the same two items, and starts nothing.
    now = Date.parse("2026-03-04T13:05:00Z");
    const later = await start();
    expect(later.code, later.out + later.err).toBe(0);
    expect(later.out).toContain(
      "poll poll-factory/issues: 2 items, 0 new; started none",
    );
    const after = store(home, factory, (s) => s.polls("issues"));
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({
      at: "2026-03-04T13:05:00.000Z",
      items: 2,
      new: 0,
      started: [],
    });
    expect(store(home, factory, (s) => s.listTasks())).toHaveLength(2);
  });
});

describe("a poll after an upgrade", () => {
  it("starts no item twice, with a store from before the row held the trigger", async () => {
    const { home, factory, drivers } = await setup();
    let now = 0;
    const startAt = async (time: string) => {
      now = Date.parse(`2026-03-04T${time}Z`);
      const ran = await cli(["start", "--drain"], {
        home,
        driverFactory: drivers.factory,
        runtime: { now: () => now, pollMs: 1 },
      });
      expect(ran.code, ran.out + ran.err).toBe(0);
      return ran.out;
    };
    await startAt("10:01:00");
    expect(await startAt("10:15:20")).toContain("2 items, 2 new");
    const tasks = () => store(home, factory, (s) => s.listTasks());
    const before = tasks();
    expect(before.map((task) => task.trigger)).toEqual([
      { automation: "issues", key: "issue-1" },
      { automation: "issues", key: "issue-2" },
    ]);
    olderStore(store(home, factory, (s) => s.paths.stateDb));
    expect(await startAt("10:30:20")).toContain("2 items, 0 new; started none");
    expect(tasks()).toEqual(before);
    const verified = await cli(["verify", "--all"], { home });
    expect(verified.code, verified.out).toBe(0);
  });
});

describe("the name of a polled task", () => {
  it("names each task after its item's title, unchanged, or else after the item's own request", async () => {
    const { home, factory, drivers } = await setup();
    // Longer than a name a person may type: the title of an issue is kept whole.
    const title = `Fix \`login\`: ${"it fails ".repeat(20)}now`;
    const titles = [title, undefined, " ", "two\nlines", "x".repeat(257)];
    const lines = titles.map((one, at) =>
      JSON.stringify({ key: `k-${at}`, request: `Do ${at}.`, title: one }),
    );
    writeFileSync(join(factory, "inbox", "issues.jsonl"), lines.join("\n"));
    for (const at of ["2026-03-04T10:01:00Z", "2026-03-04T10:15:20Z"])
      await cli(["start", "--drain"], {
        home,
        driverFactory: drivers.factory,
        runtime: { now: () => Date.parse(at), pollMs: 1 },
      });
    const names = store(home, factory, (s) =>
      s
        .listTasks()
        .flatMap(({ id }) => s.eventsOf(id, ["task.created"]))
        .map((e) => (e.type === "task.created" ? e.payload : undefined))
        .map((created) => [created?.name, created?.nameFrom]),
    );
    // Never after the automation's text, which every task of the trigger begins with.
    expect(names).toEqual([
      [title, "given"],
      ["Do 1", "derived"],
      ["Do 2", "derived"],
      ["Do 3", "derived"],
      ["Do 4", "derived"],
    ]);
  });
});
