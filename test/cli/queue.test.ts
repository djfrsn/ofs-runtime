// @module-tag data
/** `ofs queue` from end to end, in a home of its own (docs/cli.md). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { newEvent } from "../../src/exec/events.js";
import type { QueueView } from "../../src/queue/view.js";
import { updateConfig } from "../../src/registry/config.js";
import { cli, gitIn, useTemp } from "../runtime/helpers.js";
import { commit, planned } from "../ui/plans-home.js";

const temp = useTemp();

const PLAN = `
plan: search
goal: Search that finds things
groups:
- group: index
  title: The index
  tasks:
  - key: X-index
    title: Build the index
  - key: X-page
    title: The page
    after: [X-index, X-words]
    note: At night
  - key: X-words
    title: Choose the words
  - key: X-old
    title: It landed
  - key: X-ended
    title: Ended by hand
    done: true
  - key: X-never
    title: Decided against
    dropped: true
releases:
- needs: [index]
  raises: middle
`;
const LATER = `
plan: later
goal: Everything after it
paused: Until the first is done
groups:
- group: rest
  tasks:
  - key: X-later
    title: Waits for its time
`;
const ORDER = `
lanes:
- lane: Main
  tasks: [X-page, X-index, X-ended]
- lane: Side
  tasks:
  - key: X-later
    on: Windows PC
`;
const FILES = { "01-search.yaml": PLAN, "02-later.yaml": LATER };

async function shop(plans?: Record<string, string>, order?: string) {
  const dir = temp("queue-cli");
  const made = await planned(dir, plans, order);
  const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    cli(["queue", ...args, "--factory", made.factory.id], {
      home: join(dir, "home"),
      cwd: made.checkout,
      env: { OFS_ACTOR: "sam", ...env },
    });
  const ok = async (...args: string[]) => {
    const { code, out, err } = await run(args);
    expect(code, err).toBe(0);
    return out;
  };
  const list = async (): Promise<QueueView> =>
    JSON.parse(await ok("list", "--json"));
  /** Lets the machine run so many tasks at once. */
  const allow = (count: number) =>
    updateConfig({ OFS_HOME: join(dir, "home") }, (config) => {
      config.limits.parallelRuns = count;
    });
  const file = (name: string, text: string) => {
    const path = join(dir, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const queued = async (key: string) =>
    (await list()).tasks.find((one) => one.key === key);
  return { ...made, dir, run, ok, list, allow, file, queued };
}

const AGENT = { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "s1" };

describe("ofs queue", () => {
  it("AC1: gives back exactly what a task was added with", async () => {
    const q = await shop();
    const request = "# Search\n\n- finds a word\n\n```sh\nnpm test\n```";
    const design = "<title>The page</title><p>Fast</p>";
    await q.ok("lane", "add", "Main");
    await q.ok(
      "add",
      "X-search",
      "--title",
      "Search",
      "--lane",
      "main",
      "--request-file",
      q.file("request.md", request),
      "--criteria",
      q.file("criteria.md", "1. It finds\n2. It is fast\n"),
      "--attach",
      q.file("design.html", design),
      "--after",
      "X-index",
      "--files",
      "src/search/**",
      "--branch",
      "next",
      "--feature",
      "Search",
    );
    const expected = {
      key: "X-search",
      title: "Search",
      request,
      criteria: ["It finds", "It is fast"],
      after: ["X-index"],
      files: ["src/search/**"],
      branch: "next",
      feature: "Search",
      state: "queued",
      place: { lane: "Main", at: 0 },
    };
    expect(await q.queued("X-search")).toMatchObject(expected);
    const shown = JSON.parse(await q.ok("show", "X-search", "--json"));
    expect(shown).toMatchObject(expected);
    expect(shown.documents).toMatchObject([
      { name: "design.html", title: "The page", kind: "html" },
    ]);
    expect(await q.ok("show", "X-search", "--document", "design.html")).toBe(
      design,
    );
    const text = await q.ok("show", "X-search");
    expect(text).toContain(request);
    expect(text).toContain("2. It is fast");
    expect(await q.ok("list")).toContain("X-search  Search  [Search]");
  });

  it("does all a person may, and each is in the history", async () => {
    const q = await shop();
    for (const name of ["Main", "Side"]) await q.ok("lane", "add", name);
    await q.ok("lane", "rename", "Side", "Other");
    await q.ok("lane", "order", "Other", "Main");
    await q.allow(6);
    await q.ok("slots", "total", "6");
    await q.ok("slots", "repairs", "1");
    await q.ok("lane", "slots", "Main", "4");
    await q.ok("add", "X-a", "--title", "A", "--lane", "Main");
    await q.ok("add", "X-b", "--title", "B", "--lane", "Main", "--front");
    await q.ok("add", "X-c", "--title", "C", "--backlog");
    await q.ok("attach", "X-a", q.file("a.md", "# A\n"), q.file("b.txt", "b"));
    await q.ok("detach", "X-a", "b.txt");
    await q.ok("set", "X-a", "--after", "X-b", "--note", "Soon");
    await q.ok("add", "X-z", "--title", "Z", "--lane", "Main", "--front");
    expect(await q.ok("move", "X-a", "--top")).toContain("with X-b");
    await q.ok("move", "X-z", "--backlog");
    await q.ok("move", "X-c", "--lane", "Other");
    await q.ok("pause", "--lane", "Other");
    await q.ok("pause", "X-a");
    await q.ok("resume", "X-a");
    await q.ok("drop", "X-c");
    const { lanes, slots, ...rest } = await q.list();
    expect(slots).toMatchObject({ total: 6, tasks: 5, repairs: 1 });
    expect(lanes).toMatchObject([
      { name: "Other", slots: 1, paused: true, tasks: ["X-c"] },
      { name: "Main", slots: 4, paused: false, tasks: ["X-b", "X-a"] },
    ]);
    expect(rest.tasks.find(({ key }) => key === "X-c")?.state).toBe("dropped");
    expect(await q.queued("X-a")).toMatchObject({
      note: "Soon",
      documents: [{ name: "a.md" }],
    });
    const history = await q.ok("history", "--limit", "0");
    expect(history).toContain("sam (person) via cli  renamed the lane Side");
    expect(history).toContain('task:X-a note: nothing -> "Soon"');
    const one = JSON.parse(await q.ok("history", "X-a", "--json"));
    expect(one.changes.at(-1).summary).toBe("resumed X-a");

    const dropped = JSON.parse(await q.ok("history", "X-c", "--json"));
    await q.ok("undo", String(dropped.changes.at(-1).seq));
    expect((await q.queued("X-c"))?.state).toBe("queued");
    expect(parse(await q.ok("export")).lanes[1]).toMatchObject({
      lane: "Main",
      tasks: [{ key: "X-b" }, { key: "X-a", after: ["X-b"] }],
    });
  });

  it("lets an agent write a draft, each write on the version it read", async () => {
    const q = await shop();
    const agent = (...args: string[]) => q.run([...args, "--json"], AGENT);
    const written = async (...args: string[]) => {
      const { code, out, err } = await agent(...args);
      expect(code, err).toBe(0);
      return JSON.parse(out);
    };
    const { version } = await written("draft", "new", "Search");
    const back = await agent("put-back", "X-a", "--from", String(version));
    expect(back.code).toBe(2);
    expect(back.err).toContain("is for a person to say");
    const add = ["draft", "add", "Search", "X-a", "--title", "A"];
    const without = await agent(...add);
    expect(without.code).toBe(2);
    expect(without.err).toContain(`--from ${version}`);
    const first = await written(...add, "--from", String(version));
    const drop = await q.run(["drop", "X-a"]);
    expect(drop.code).toBe(2);
    expect(drop.err).toContain("an agent is writing X-a");

    await q.ok("draft", "rename", "Search", "Find");
    const stale = await agent(
      "set",
      "X-a",
      "--title",
      "Other",
      "--from",
      String(first.version),
    );
    expect(stale.code).toBe(2);
    expect(stale.err).toContain("renamed the draft Search to Find");
    expect((await q.queued("X-a"))?.title).toBe("A");

    await written("draft", "done", "Find");
    expect(await q.ok("draft", "show", "Find")).toContain("1 new");
    // Something was written since that version, which its reader has not seen.
    const old = ["draft", "seen", "Find", "--from", String(version)];
    expect((await q.run(old)).err).toContain("added X-a to the draft Search");
    await q.ok("draft", "seen", "Find");
    expect(await q.ok("draft", "show", "Find")).not.toContain("new");
    expect(await q.ok("draft", "commit", "Find")).toContain("order now: X-a");
    const closed = await q.run(["draft", "add", "Find", "X-b", "--title", "B"]);
    expect(closed.err).toContain("was committed and is closed");
  });
});

it("says with --dry-run what a move and a commit would do, and changes nothing", async () => {
  const q = await shop();
  await q.ok("add", "X-1", "--title", "One");
  await q.ok("draft", "new", "Search");
  await q.ok("draft", "add", "Search", "X-a", "--title", "A");
  await q.ok("draft", "add", "Search", "X-b", "--title", "B");
  const before = await q.list();
  const move = await q.ok("move", "X-b", "--top", "--dry-run");
  expect(move).toContain("nothing was changed. It would have moved X-b");
  expect(move).toContain("\norder: X-b, X-a\n");
  const asked = ["draft", "commit", "Search", "--front", "--dry-run"];
  expect(JSON.parse(await q.ok(...asked, "--json"))).toMatchObject({
    change: null,
    version: before.version,
    order: ["X-a", "X-b", "X-1"],
  });
  expect(await q.list()).toEqual(before);
});

it("prints what docs/cli.md shows", async () => {
  const cliDoc = new URL("../../docs/cli.md", import.meta.url);
  const [, section = ""] = readFileSync(cliDoc, "utf8").split(
    "\n## The queue\n",
  );
  const [, example = ""] = /```console\n(.*?)```/s.exec(section) ?? [];
  const steps = example.split(/^\$ ofs queue /m).slice(1);
  expect(steps.length).toBeGreaterThan(5);
  const q = await shop();
  for (const step of steps) {
    const [line = "", ...shown] = step.split("\n");
    const args = [...line.matchAll(/"([^"]*)"|\S+/g)].map(
      ([word, quoted]) => quoted ?? word,
    );
    expect(await q.ok(...args)).toBe(shown.join("\n"));
  }
});

it("AC8: a person sets how many tasks run at once, an agent only how they are divided", async () => {
  const q = await shop();
  await q.ok("lane", "add", "Main");
  const agent = async (...args: string[]) => {
    const { version } = await q.list();
    return await q.run([...args, "--from", String(version)], AGENT);
  };
  const refused = await agent("slots", "total", "9");
  expect(refused.code).toBe(2);
  expect(refused.err).toContain(
    "how many tasks run at once is for a person to set",
  );
  expect((await q.list()).slots.total).toBe(2);
  await q.allow(9);
  await q.ok("slots", "total", "9");
  expect((await q.list()).slots.total).toBe(9);
  for (const args of [
    ["slots", "repairs", "1"],
    ["lane", "slots", "Main", "8"],
    ["lane", "add", "Side"],
    ["lane", "add", "Third"],
    ["lane", "slots", "Side", "3", "--with", "Main"],
  ]) {
    const { code, err } = await agent(...args);
    expect(code, err).toBe(0);
  }
  const { lanes } = await q.list();
  expect(lanes.map(({ slots }: { slots: number }) => slots)).toEqual([4, 3, 1]);
});

describe("ofs queue, asked wrongly", () => {
  it("refuses what cannot be understood and changes nothing", async () => {
    const q = await shop();
    await q.ok("add", "X-a", "--title", "A");
    for (const args of [
      ["move", "X-a"],
      ["move", "X-a", "--top", "--end"],
      ["move", "X-a", "--top", "--front"],
      ["slots", "cooks", "1"],
      ["slots", "total", "many"],
      ["set", "X-a"],
      ["show", "X-none"],
      ["undo", "1"],
      ["import"],
    ])
      expect((await q.run(args)).code, args.join(" ")).toBe(2);
    expect((await q.list()).version).toBe(1);
  });
});

describe("ofs queue, a task to check again", () => {
  it("AC1, AC2, AC5: is said by list and show with each reason, until it was looked at", async () => {
    const q = await shop();
    const add = (key: string, request: string, ...more: string[]) =>
      q.ok(
        "add",
        key,
        "--title",
        key,
        "--request",
        request,
        "--criteria",
        q.file("c.md", "- It is there"),
        ...more,
      );
    await add("X-first", "Do it");
    await add("X-a", "Change README.md", "--after", "X-first");
    expect(await q.ok("list")).not.toContain("check again");
    await q.ok("drop", "X-first");
    writeFileSync(join(q.remote, "README.md"), "# another shop\n");
    commit(q.remote, "trunk", "Before it");
    gitIn(q.remote, "commit", "-q", "-a", "-m", "Name the shop");
    q.fetch();
    const first = "X-first, which it comes after, was dropped";
    const file = /README\.md changed in \w{9} \(Name the shop\)/;
    for (const text of [await q.ok("list"), await q.ok("show", "X-a")]) {
      expect(text).toContain(first);
      expect(text).toMatch(file);
    }
    expect((await q.queued("X-a"))?.checkAgain).toHaveLength(2);

    const { version } = await q.list();
    const args = ["set", "X-a", "--looked-at", "--from", String(version)];
    const looked = await q.run(args, AGENT);
    expect(looked.code, looked.err).toBe(0);
    expect(await q.ok("list")).not.toContain("check again");
    expect(await q.ok("set", "X-a", "--looked-at")).toContain(
      "nothing to change",
    );
  });
});

describe("ofs queue import", () => {
  it("AC8: brings every task with its lane, order, state and details, once", async () => {
    const q = await shop(FILES, ORDER);
    q.lands("It landed\n\nTicket: X-old");
    q.file("requests/index.md", "Build it\n");
    q.file("requests/index.criteria.md", "- It is built\n- It is fast\n");
    q.file("requests/index.attach/design.md", "# The index\n");
    q.file("requests/nobody.md", "For no task\n");
    const all = [
      "import",
      "--from-branch",
      "--requests",
      join(q.dir, "requests"),
    ];
    const told = await q.ok(...all);
    expect(told).toContain("imported 7 tasks");
    expect(told).toContain(
      "no task has the ticket of these requests: X-nobody",
    );

    const before = await q.list();
    // What was needed and stood in no lane, and what was written before what it needs, came along.
    expect(before.lanes.map(({ name, tasks }) => [name, tasks])).toEqual([
      ["Main", ["X-index", "X-words", "X-page", "X-ended"]],
      ["Side", ["X-later"]],
    ]);
    expect(before.backlog).toEqual([]);
    const states = before.tasks.map(({ key, state }) => [key, state]);
    expect(Object.fromEntries(states)).toEqual({
      "X-index": "queued",
      "X-page": "queued",
      "X-words": "queued",
      "X-old": "landed",
      "X-ended": "landed",
      "X-never": "dropped",
      "X-later": "queued",
    });
    expect(await q.queued("X-index")).toMatchObject({
      feature: "The index",
      request: "Build it",
      criteria: ["It is built", "It is fast"],
      documents: [{ name: "design.md", title: "The index" }],
    });
    expect(await q.queued("X-later")).toMatchObject({
      on: "Windows PC",
      paused: true,
    });

    expect(await q.ok(...all)).toContain("nothing to change");
    expect(await q.list()).toEqual(before);
    // What a person did since stays.
    await q.ok("lane", "rename", "Side", "Last");
    await q.ok("set", "X-index", "--request", "By sam");
    await q.ok("move", "X-words", "--backlog");
    const changed = await q.list();
    expect(await q.ok(...all)).toContain("nothing to change");
    expect(await q.list()).toEqual(changed);
    expect(await q.ok("history", "X-words")).toContain("to the Backlog");
    // A new task of the files that needs what was set aside does not bring it back.
    const more = "plan: more\ngoal: More\ngroups:\n- group: g\n  tasks:\n";
    const task = "  - key: X-more\n    title: More\n    after: [X-words]\n";
    commit(
      q.remote,
      "plans",
      "One more",
      { ...FILES, "03-more.yaml": more + task },
      ORDER.replace("X-ended]", "X-ended, X-more]"),
    );
    q.fetch();
    expect(await q.ok(...all)).toContain("imported 1 task");
    const { lanes, backlog } = await q.list();
    expect(lanes).toEqual(changed.lanes);
    expect(backlog).toEqual([...changed.backlog, "X-more"]);
  });

  it("AC6: a key whose tasks from before all failed or were cancelled comes in ready", async () => {
    const q = await shop(FILES, ORDER);
    for (const [ticket, state] of [
      ["X-index", "failed"],
      ["X-words", "cancelled"],
    ] as const) {
      const ended =
        state === "failed"
          ? newEvent("task.failed", { reason: "no npm", step: "turn" })
          : newEvent("task.cancelled", {
              reason: "",
              by: "sam",
              channel: "cli",
            });
      const position = {
        stack: [],
        phase: { kind: "edges" as const, attempt: 1 },
      };
      await q.task(ticket, [
        ended,
        newEvent("step.committed", { step: "test", status: state, position }),
      ]);
    }
    for (const name of ["index", "words"]) {
      q.file(`requests/${name}.md`, "Do it\n");
      q.file(`requests/${name}.criteria.md`, "- It is there\n");
    }
    await q.ok(
      "import",
      "--from-branch",
      "--requests",
      join(q.dir, "requests"),
    );
    for (const key of ["X-index", "X-words"])
      expect(await q.queued(key)).toMatchObject({
        state: "queued",
        taskId: null,
        canStart: true,
      });
  });

  it("imports nothing when a file cannot be read", async () => {
    const q = await shop({ ...FILES, "03-bad.yaml": "plan: [\n" }, ORDER);
    const { code, err } = await q.run(["import", "--from-branch"]);
    expect(code).toBe(2);
    expect(err).toContain("nothing was imported: 03-bad.yaml");
    expect((await q.list()).version).toBe(0);
  });
});
