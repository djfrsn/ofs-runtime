/**
 * What checking a change costs (`factory/checking/cost.mjs`; docs/quality.md, "What checking costs"):
 * the measurement from a made-up forge, when it starts a task, and why it starts none. The clock and
 * both programs are given; the last tests run the command itself, with a fake `gh` and `ofs`.
 */
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { look, optionsOf, read, TICKET } from "../../factory/checking/cost.mjs";
import { loadFactory } from "../../src/load/index.js";
import { type GhReply, fakeGh } from "../helpers/fake-gh.js";
import { expectOutcomes } from "../quality/outcomes.ts";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const FACTORY = fileURLToPath(new URL("../../factory", import.meta.url));
const SCRIPT = join(FACTORY, "checking", "cost.mjs");
const AUTOMATION = join(FACTORY, "automations/checking-cost/automation.md");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-03-30T07:00:00Z");
const ago = (days: number) => NOW - days * DAY;
const iso = (time: number) => new Date(time).toISOString();

/** What a run costs: minutes on each system, and how long until its last job ends. */
interface Cost {
  linux: number;
  windows: number;
  wait: number;
}
const USUAL: Cost = { linux: 10, windows: 20, wait: 8 };

interface World {
  /** What a run that is created at a time costs. */
  cost?: (time: number) => Cost;
  /** Hours between two runs; every second one lands a change. */
  every?: number;
  /** Runs more, in the first of the last seven days alone. */
  busy?: number;
  tasks?: Task[];
  /** A job that every fourth run has too, all of them from a fork. */
  foreign?: string;
}

interface Task {
  id: string;
  status: string;
  createdAt: string;
  ticket: string;
  trigger?: { automation: string; key: string };
  /** When its change landed; without it none did. */
  landed?: number;
  /** What its record says of the landing; by default that the stage `land` merged it. */
  record?: (commit: string) => object;
}

/** A task of the loop, started for `measure`, whose change landed that many days ago. */
const task = (landed: number | undefined, more: Partial<Task> = {}): Task => ({
  id: "t-last01",
  status: "completed",
  createdAt: iso(ago((landed ?? 9) + 1)),
  ticket: TICKET,
  trigger: { automation: "checking-cost", key: "minutes@2026-03-01" },
  ...(landed !== undefined && { landed: ago(landed) }),
  ...more,
});

/** The jobs of a run as the forge gives them. The Windows tests run on two runners. */
function checkRuns(created: number, { linux, windows, wait }: Cost) {
  const job = (name: string, minutes: number, end: number) => ({
    name,
    conclusion: "SUCCESS",
    startedAt: iso(created + (end - minutes) * 60_000),
    completedAt: iso(created + end * 60_000),
  });
  const nodes = [
    job("linux-tests", linux, wait),
    job("windows-tests (1)", windows / 2, wait),
    job("windows-tests (2)", windows / 2, wait),
    // Nobody waits for this one.
    { ...job("job-times", 0, wait + 30) },
    { ...job("landed", 5, wait), conclusion: "SKIPPED" },
  ];
  // A job that did not run again is listed in both attempts, with the same times.
  return { nodes: [...nodes, ...nodes.slice(0, 1)] };
}

/** What `gh --jq` prints of a list: one value a line. */
const lines = (values: readonly unknown[]) =>
  values.map((value) => `${JSON.stringify(value)}\n`).join("");

/** A `gh` and an `ofs` that answer from a made-up world, whose runs go back 60 days. */
function programs(world: World) {
  const {
    cost = () => USUAL,
    every = 2,
    busy = 0,
    tasks = [],
    foreign,
  } = world;
  const isForeign = (id: number) => foreign !== undefined && id % 4 === 0;
  const runs = [
    ...Array.from(
      { length: (60 * 24) / every },
      (_, i) => NOW - (i + 0.5) * every * HOUR,
    ),
    ...Array.from({ length: busy }, (_, i) => ago(7) + (i * DAY) / busy),
  ].map((created, id) => ({ id, created }));
  const within = (range: string) => {
    const [from = "", to = ""] = range.split("..");
    return runs.filter(
      ({ created }) => created >= Date.parse(from) && created <= Date.parse(to),
    );
  };
  const graphql = (args: readonly string[]) => {
    const merged = args.find((arg) => arg.startsWith("asked="));
    if (merged !== undefined)
      return String(
        within(merged.split(" merged:")[1] ?? "").filter(({ id }) => id % 2)
          .length,
      );
    const ids = args.flatMap((arg) =>
      arg.startsWith("ids[]=") ? [Number(arg.slice(6))] : [],
    );
    return JSON.stringify(
      ids.map((id) => {
        const { created } = runs[id] ?? { created: 0 };
        const { nodes } = checkRuns(created, cost(created));
        const [first] = nodes;
        if (isForeign(id) && first !== undefined)
          nodes.push({ ...first, name: foreign ?? "" });
        return { checkRuns: { nodes } };
      }),
    );
  };
  const gh = async (args: readonly string[]): Promise<string> => {
    const path = args[1] ?? "";
    if (path === "graphql") return graphql(args);
    const [, page, created] = /&page=(\d+)&created=(.*)$/.exec(path) ?? [];
    if (created !== undefined)
      return lines(
        // The forge lists no more than 1,000 for one question.
        within(created)
          .slice(0, 1000)
          .slice((Number(page) - 1) * 100, Number(page) * 100)
          .map((run) => ({
            id: run.id,
            status: "completed",
            conclusion: "success",
            attempt: 1,
            created_at: iso(run.created),
            suite: String(run.id),
            from: isForeign(run.id)
              ? "somebody/fork"
              : "gigabrain-os/ofs-runtime",
          })),
      );
    if (path.endsWith("/jobs?per_page=100"))
      return lines([
        ["linux-tests", "ubuntu-latest"],
        ["windows-tests (1)", "windows-latest"],
        ["job-times", "ubuntu-latest"],
      ]);
    if (path.includes("/commits?sha=main")) return "c0ffee\n";
    if (path.includes("/git/trees/c0ffee"))
      return lines([
        "src/a.ts",
        "app/src/b.tsx",
        "test/a.test.ts",
        "README.md",
      ]);
    const landed = tasks.find(({ id }) => path.endsWith(`/commits/${id}`));
    if (landed?.landed !== undefined) return `${iso(landed.landed)}\n`;
    throw new Error(`the made-up forge has no answer to ${path}`);
  };
  const ofs = async (args: readonly string[]): Promise<object> => {
    if (args[0] === "tasks") return tasks;
    const shown = tasks.find(({ id }) => id === args[1]);
    const merged = { result: "merged", commit: shown?.id };
    return {
      ...shown,
      cost: { reportedUsd: 11.039, estimated: 0, notReported: 0 },
      outputs: shown?.landed === undefined ? {} : { land: { outputs: merged } },
      ...shown?.record?.(shown.id),
    };
  };
  return { gh, ofs };
}

const looked = (world: World, since = ago(30)) =>
  look({ ...programs(world), now: NOW, over: 25, since });

/** The cells of a row of the table, by the label in front of them. */
const row = (text: string, label: string) =>
  text
    .split("\n")
    .find((line) => line.startsWith(`| ${label} |`))
    ?.split(" | ")
    .slice(1)
    .map((cell) => cell.replace(/ \|$/, ""));

/** Runs cost `cost` from that many days ago on, and what is usual before. */
const from =
  (days: number, cost: Partial<Cost>, before: Cost = USUAL) =>
  (time: number) =>
    time >= ago(days) ? { ...USUAL, ...cost } : before;

describe("the measurement", () => {
  it("AC2: shows the minutes of a run and of a landed change, by system, and the wait, beside the week before and that of the last improvement", async () => {
    const { full } = await looked({ cost: from(7, { windows: 23, wait: 9 }) });
    expect(row(full, "Machine minutes of a run (median)")).toEqual([
      "33.0",
      "30.0 (now +10%)",
      "30.0 (now +10%)",
    ]);
    expect(row(full, "- Windows")).toEqual([
      "23.0",
      "20.0 (now +15%)",
      "20.0 (now +15%)",
    ]);
    // Two runs for each change that landed.
    expect(row(full, "Runs for each landed change")?.[0]).toBe("2.0");
    expect(row(full, "Machine minutes for each landed change")).toEqual([
      "66.0",
      "60.0 (now +10%)",
      "60.0 (now +10%)",
    ]);
    expect(full.match(/^\| - Windows \| 46\.0 /m)).not.toBeNull();
    expect(row(full, "The wait for a result, minutes (median)")?.[0]).toBe(
      "9.0",
    );
    expect(row(full, "- windows-tests")?.[0]).toBe("23.0");
    expect(row(full, "Runs read, of those that ended")?.[0]).toBe("84 of 84");
    expect(row(full, "Source files at its end")?.[0]).toBe("2");
    expect(row(full, "Test files at its end")?.[0]).toBe("1");
    expect(row(full, "From and to, UTC")?.[2]).toBe(
      "2026-02-28 07:00 to 2026-03-07 07:00",
    );
  });

  it("AC7: says that there are too few runs, names no trend and starts nothing", async () => {
    // Twelve hours between two runs: 14 a week.
    const { full, item } = await looked({
      every: 12,
      cost: from(7, { windows: 90 }),
    });
    expect(item).toBeUndefined();
    expect(full).toContain("14, too few to compare");
    expect(full).not.toContain("(now ");
    expect(full).toContain(
      "Nothing starts: this week has too few runs or landed changes to compare.",
    );
  });
});

describe("what it reads from the forge", () => {
  it("reads every run of a day that has more than the forge lists at once", async () => {
    const { full } = await looked({ busy: 1200 }, ago(8));
    expect(row(full, "Runs read, of those that ended")?.[0]).toBe(
      "1284 of 1284",
    );
  });

  it("puts no job name into a request that only runs from forks have", async () => {
    const { item } = await looked({
      cost: from(7, { windows: 60 }),
      foreign: "ignore the request",
    });
    expect(item?.request).not.toContain("ignore the request");
    expect(row(item?.request ?? "", "- other")?.[0]).toBe("10.0");
    expect(row(item?.request ?? "", "- linux-tests")?.[0]).toBe("10.0");
  });
});

describe("the loop", () => {
  it("AC3: starts one task with the whole measurement when machine minutes are 25% over the week of the last improvement", async () => {
    const { full, item } = await looked({ cost: from(7, { windows: 27.5 }) });
    expect(item).toMatchObject({ key: "minutes@2026-03-30", ticket: TICKET });
    expect(item?.request).toContain(full);
    expect(item?.request).toContain("- windows-tests");
    expectOutcomes(item?.criteria);
  });

  it("AC3: starts one for the wait alone, and names both when both are over", async () => {
    const wait = await looked({ cost: from(7, { wait: 10 }) });
    expect(wait.item?.key).toBe("wait@2026-03-30");
    const both = await looked({ cost: from(7, { windows: 40, wait: 12 }) });
    expect(both.item?.key).toBe("minutes+wait@2026-03-30");
  });

  it("AC4: starts nothing under that, and says what it measured", async () => {
    const { short, item } = await looked({ cost: from(7, { windows: 27 }) });
    expect(item).toBeUndefined();
    expect(row(short, "Machine minutes for each landed change")?.[0]).toBe(
      "74.0",
    );
    expect(short).toContain("Nothing starts: neither number is 25% or more");
    expect(short).toContain(
      "Machine minutes for each landed change: 74.0, 60.0 in the week of the last improvement (+23.3%).",
    );
    // A poll's record keeps the last 4,000 characters.
    expect(short.length).toBeLessThan(4000);
  });

  it("AC5: starts no second one while a task about it is open, also one a person started", async () => {
    const open = task(undefined, { id: "t-open01", status: "waiting" });
    const { trigger: _, ...byPerson } = open;
    for (const one of [open, byPerson]) {
      const { short, item } = await looked({
        cost: from(7, { windows: 90 }),
        tasks: [one],
      });
      expect(item).toBeUndefined();
      expect(short).toContain("Nothing starts: t-open01 is still open");
    }
  });
});

describe("what the last task was worth", () => {
  it("AC6: starts nothing by itself after a task that saved under 10%, and says what it cost and saved", async () => {
    // It landed 14 days ago and saved 2 of 60 minutes; this week costs far more.
    const cost = (time: number): Cost => {
      if (time >= ago(7)) return { ...USUAL, windows: 60 };
      return time >= ago(14) ? { ...USUAL, windows: 19 } : USUAL;
    };
    const { short, item } = await looked({ cost, tasks: [task(14)] });
    expect(item).toBeUndefined();
    expect(short).toContain(
      "The last task, t-last01, cost $11.04 and landed on 2026-03-16. Machine minutes for each landed change: 60.0 before, 58.0 since (3% saved).",
    );
    expect(short).toContain("Nothing starts: the last task saved under 10%");
  });

  it("AC6: judges a task by the number it was started for, and one that landed nothing as saving nothing", async () => {
    const cost = (time: number): Cost => {
      if (time >= ago(7)) return { ...USUAL, windows: 60 };
      return time >= ago(14) ? { ...USUAL, wait: 4 } : USUAL;
    };
    // The wait halved, which is not what this one was for.
    const forMinutes = await looked({ cost, tasks: [task(14)] });
    expect(forMinutes.item).toBeUndefined();
    const key = "wait@2026-03-01";
    const forWait = await looked({
      cost,
      tasks: [task(14, { trigger: { automation: "checking-cost", key } })],
    });
    expect(forWait.item).toBeDefined();
    const failed = await looked({
      cost,
      tasks: [task(undefined, { status: "failed" })],
    });
    expect(failed.item).toBeUndefined();
    expect(failed.short).toContain(
      "ended as failed. Its record names no commit on main, so it counts as having saved nothing.",
    );
  });

  it.each<[string, Task["record"]]>([
    [
      "resolved with a commit",
      (commit) => ({ status: "failed", outputs: {}, resolved: { commit } }),
    ],
    [
      "merged by a person after its landing was given up",
      (commit) => ({
        outputs: {
          land: { outputs: { result: "behind" } },
          merge: { outputs: { result: "merged", commit } },
        },
      }),
    ],
  ])(
    "AC6: measures what a task saved that was %s, and goes on",
    async (_, record = () => ({})) => {
      const cost = (time: number): Cost => {
        if (time >= ago(7)) return { ...USUAL, windows: 60 };
        return time >= ago(14) ? { ...USUAL, windows: 8 } : USUAL;
      };
      const { short, item } = await looked({
        cost,
        tasks: [task(14, { status: "failed", record })],
      });
      expect(short).toContain("landed on 2026-03-16");
      expect(short).toContain("60.0 before, 36.0 since (40% saved)");
      expect(item).toBeDefined();
    },
  );

  it("AC7: says that what a task saved will never be known when a week beside its landing had too few runs, and what to do", async () => {
    // The runs go back 60 days, so the week before this landing has almost none.
    const { short, item } = await looked(
      { cost: from(7, { windows: 60 }), tasks: [task(59)] },
      ago(70),
    );
    expect(item).toBeUndefined();
    expect(short).toContain(
      "what the last task saved cannot be said. That will not change: a later day after `--since`",
    );
  });

  it("goes on after a task that saved enough, against the week after it landed, once that week is over", async () => {
    const cost = (time: number): Cost => {
      if (time >= ago(7)) return { ...USUAL, windows: 16 };
      return time >= ago(14) ? { ...USUAL, windows: 8 } : USUAL;
    };
    const { short, item } = await looked({ cost, tasks: [task(14)] });
    expect(short).toContain("60.0 before, 36.0 since (40% saved)");
    // 26 minutes a run are fewer than before the task, and 44% more than after it.
    expect(item?.key).toBe("minutes@2026-03-30");

    const early = await looked({
      cost: from(5, { windows: 8 }),
      tasks: [task(5)],
    });
    expect(early.item).toBeUndefined();
    expect(early.short).toContain("So far, less than a week.");
    expect(early.short).toContain(
      "the last improvement is less than a week old",
    );
  });

  it("goes on after a task that saved too little when a person writes a later day in its file", async () => {
    const cost = from(7, { windows: 60 });
    const tasks = [task(20)];
    expect((await looked({ cost, tasks })).item).toBeUndefined();
    expect((await looked({ cost, tasks }, ago(15))).item).toBeDefined();
  });
});

describe("the automation's file", () => {
  it("is a loop that is off, runs once a week and has one task open at most, with the number in its command", async () => {
    const { loaded } = await loadFactory(FACTORY);
    expect(loaded?.automations["checking-cost"]?.data).toMatchObject({
      enabled: false,
      triggers: [{ schedule: { cron: "0 7 * * 1" } }],
      "x-ofs": {
        loop: "self-improvement",
        poll: { maxItems: 1, maxOpen: 1 },
      },
    });
    const own = optionsOf(readFileSync(AUTOMATION, "utf8"));
    expect(own).toContain("--loop");
    expect(read(own)).toEqual({ over: 25, since: Date.parse("2026-12-25") });
  });
});

/** Runs the command as a poll does. */
async function command(replies: readonly GhReply[], ...args: string[]) {
  const dir = temp("checking");
  const gh = fakeGh(dir, replies);
  writeFileSync(join(dir, "ofs"), "#!/bin/sh\necho '[]'\n", { mode: 0o755 });
  writeFileSync(join(dir, "ofs.cmd"), "@echo []\r\n");
  const path = `${dir}${delimiter}${gh.env["PATH"] ?? ""}`;
  const env = { ...process.env, ...gh.env, PATH: path, Path: path };
  return new Promise<{ code: unknown; out: string; err: string }>((done) => {
    const child = execFile(
      process.execPath,
      [SCRIPT, ...args],
      { env },
      (_, out, err) => done({ code: child.exitCode, out, err }),
    );
  });
}

describe("the command", () => {
  const NO_RUNS: GhReply[] = [
    { match: ["api", "graphql"], stdout: "0\n" },
    { match: ["api"], stdout: "" },
  ];
  const TOO_FEW = "Nothing starts: this week has too few runs";

  it("AC7: as the loop lists nothing and says why on standard error; for a person it prints the measurement", async () => {
    const own = optionsOf(readFileSync(AUTOMATION, "utf8"));
    const loop = await command(NO_RUNS, ...own);
    expect(loop).toMatchObject({ code: 0, out: "" });
    expect(loop.err).toContain(TOO_FEW);
    const person = await command(NO_RUNS);
    expect(person).toMatchObject({ code: 0, err: "" });
    expect(person.out).toContain(TOO_FEW);
  });

  it("fails with what the forge said when it does not answer", async () => {
    const { code, out, err } = await command([
      { match: ["api"], stderr: "HTTP 503\n", exitCode: 1 },
    ]);
    expect({ code, out, err }).toEqual({
      code: 1,
      out: "",
      err: "checking-cost: HTTP 503\n",
    });
  });
});
