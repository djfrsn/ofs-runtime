/**
 * What the pages of benchmarks read beside a run itself: the commits one can be read from, that a
 * run went on, and one trial with all it kept. The runs are real, with an agent the test scripts.
 */
import { get } from "node:http";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { describe, expect, it, vi } from "vitest";
import {
  BENCH_CANCEL_PATH,
  BENCH_START_PATH,
  BenchActed,
} from "../../src/app/act-bench.js";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { benchFolder } from "../../src/runtime/bench-read.js";
import { addEarlier } from "../../src/ui/server/api/bench-trial-run.js";
import type { BenchRunResponse } from "../../src/ui/server/api/bench-run-types.js";
import type { BenchSourceResponse } from "../../src/ui/server/api/bench-source-types.js";
import type {
  BenchTrialResponse,
  TrialCallsResponse,
  TrialTextResponse,
} from "../../src/ui/server/api/bench-trial-types.js";
import type { TrialFileChangeResponse } from "../../src/ui/server/api/file-change-types.js";
import { BESIDE } from "../helpers/beside.js";
import { benchHome } from "../runtime/bench-kit.js";
import { put } from "../runtime/bench-suite-kit.js";
import { gitIn, useTemp, writeFactory } from "../runtime/helpers.js";
import { room, type Room } from "./act-helpers.js";

const temp = useTemp("file");
type Bench = Awaited<ReturnType<typeof benchHome>>;

async function read<T>(r: Room, path: string): Promise<T> {
  const sent = await r.get(path);
  expect(sent.status, sent.body).toBe(200);
  return JSON.parse(sent.body);
}

const LONG = 450;
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}\n`).join("");

/** A suite of two tasks: the first passes, and the checks of the second write much and fail. */
async function tried(): Promise<{ bench: Bench; r: Room; runId: string }> {
  const bench = await benchHome(temp, {
    tasks: 2,
    configurations: ["small"],
    checked: false,
  });
  put(
    join(bench.factory, "benchmarks/core/tasks/t02.yaml"),
    stringify({
      title: "t02",
      prompt: "Do t02.",
      successCriteria: "done",
      "x-ofs": {
        checks: [
          { name: "there", run: "test -f notes.txt" },
          {
            name: "right",
            run: `node -e "console.log('wrong\\n'.repeat(9000)); process.exitCode = 3"`,
          },
        ],
      },
    }),
  );
  bench.commit("a task that fails");
  bench.auto.on = true;
  bench.auto.ends = reply.done(
    { summary: "The notes are written." },
    {
      files: { "notes.txt": lines(LONG), "docs/read me.md": "hello\n" },
      usage: { costUsd: 0.5 },
      toolCalls: Array.from({ length: 230 }, (_, i) => ({
        kind: "execute",
        title: `call ${i + 1}`,
        command: `ls ${bench.home}/x${i + 1} ${homedir()}/notes`,
      })),
    },
  );
  const runId = await bench.queue("--trials", "1");
  await bench.start({ drain: true }).ended;
  return { bench, r: await room(bench.home), runId };
}

const cell = (runId: string, task: string) =>
  `run=${runId}&configuration=small&task=${task}&trial=1`;

/** A long text to its end, piece by piece. */
async function examOf(r: Room, path: string) {
  let from: number | undefined = 0;
  let exam = "";
  let pieces = 0;
  while (from !== undefined) {
    const piece: TrialTextResponse = await read(r, `${path}&from=${from}`);
    exam += piece.text;
    pieces += 1;
    from = piece.rest?.from;
  }
  return { exam, pieces };
}

const NEVER = "the run was cancelled by sam before this trial started";

/** The live stream of the room, and all it has said. */
function listen({ port }: Room) {
  const heard = { text: "" };
  const stream = get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      heard.text += chunk;
    });
  });
  stream.on("error", () => undefined);
  return { heard, stream };
}

/** Until it holds. */
const soon = (check: () => void | Promise<void>) =>
  vi.waitFor(check, { timeout: 20_000, interval: 10 });

describe("one trial of a run", BESIDE, () => {
  it("AC6: gives its result, each check, the change, what the checks wrote and the conversation, long ones a piece at a time", async () => {
    const { r, runId } = await tried();
    const passed = await read<BenchTrialResponse>(
      r,
      `/api/bench-trial?${cell(runId, "t01")}`,
    );
    expect(passed).toMatchObject({
      state: "ended",
      outcome: "pass",
      ran: true,
      costUsd: 0.5,
      cut: 0,
    });
    const failed = await read<BenchTrialResponse>(
      r,
      `/api/bench-trial?${cell(runId, "t02")}`,
    );
    expect(failed).toMatchObject({ outcome: "fail", ran: true });
    expect(failed.checks.map((c) => [c.name, c.passed, c.exitCode])).toEqual([
      ["there", true, 0],
      ["right", false, 3],
    ]);
    expect(failed.checks[1]?.tail).toMatch(/wrong$/);
    expect(failed.kept?.files).toEqual([
      {
        repository: "workspace",
        path: "docs/read me.md",
        change: "added",
        added: 1,
        removed: 0,
        binary: false,
      },
      expect.objectContaining({ path: "notes.txt", added: LONG }),
    ]);
    expect(failed.kept?.turns).toMatchObject([
      { n: 1, kind: "stage", model: "small", calls: 230 },
    ]);

    // The change of a file, in two parts.
    const change = `/api/bench-trial/file-change?${cell(runId, "t02")}&repository=workspace&path=notes.txt`;
    const first = await read<TrialFileChangeResponse>(r, change);
    expect(first).toMatchObject({
      state: "lines",
      change: "added",
      rest: { lines: LONG - 400, from: 400 },
    });
    const last = await read<TrialFileChangeResponse>(r, `${change}&from=400`);
    expect(last.state === "lines" && last.places[0]?.lines.at(-1)?.text).toBe(
      `line ${LONG}`,
    );
    expect(last).not.toHaveProperty("rest");

    // What the checks wrote: the pieces are the whole.
    const text = `/api/bench-trial/text?${cell(runId, "t02")}`;
    const { exam, pieces } = await examOf(r, `${text}&part=exam`);
    expect(pieces).toBeGreaterThan(1);
    expect(exam).toHaveLength(failed.kept?.exam ?? 0);
    expect(exam.match(/^wrong$/gm)).toHaveLength(9000);

    // The conversation.
    const prompt = await read<TrialTextResponse>(
      r,
      `${text}&part=prompt&turn=1`,
    );
    expect(prompt.text).toContain("Do t02.");
    expect(prompt.text).toHaveLength(failed.kept?.turns[0]?.prompt ?? 0);
    const said = await read<TrialTextResponse>(r, `${text}&part=reply&turn=1`);
    expect(said.text).toContain("The notes are written.");
    const calls = `/api/bench-trial/calls?${cell(runId, "t02")}&turn=1`;
    const some = await read<TrialCallsResponse>(r, calls);
    expect(some.calls).toHaveLength(200);
    // No folder of this machine goes to the page.
    expect(some.calls[0]).toMatchObject({
      n: 1,
      command: "ls $OFS_HOME/x1 $HOME/notes",
    });
    expect(some.rest).toEqual({ calls: 30, from: 200 });
    const others = await read<TrialCallsResponse>(r, `${calls}&from=200`);
    expect(others.calls.at(-1)?.n).toBe(230);
    expect(others.rest).toBeUndefined();
  });

  it("refuses what is no trial, and opens no file a request names", async () => {
    const { r, runId } = await tried();
    const at = cell(runId, "t01");
    for (const [path, status] of [
      [`/api/bench-trial?run=../x`, 400],
      [`/api/bench-trial?${cell("b-zzzzzz", "t01")}`, 404],
      [`/api/bench-trial?${cell(runId, "nope")}`, 404],
      [`/api/bench-trial/text?${at}&part=../trial.json`, 400],
      [`/api/bench-trial/text?${at}&part=reply&turn=9`, 404],
      [
        `/api/bench-trial/file-change?${at}&repository=../patches/workspace&path=notes.txt`,
        404,
      ],
      [
        `/api/bench-trial/file-change?${at}&repository=workspace&path=../../trial.json`,
        404,
      ],
    ] as const)
      expect((await r.get(path)).status, path).toBe(status);
  });

  it("reads a trial of a run that was never queued from where its report says", async () => {
    const { bench, r } = await tried();
    const dir = join(
      bench.home,
      "factories",
      bench.entry.id,
      "bench/runs/b-older",
    );
    const at = { configuration: "small", task: "t01", trial: 1 };
    put(join(dir, "trials/trial-1/conversation.json"), '{"turns":[{}]}');
    put(
      join(dir, "report.json"),
      JSON.stringify({
        trials: [
          {
            ...at,
            outcome: "pass",
            ran: true,
            files: { folder: "trials/trial-1" },
          },
          {
            ...at,
            trial: 2,
            outcome: "fail",
            ran: true,
            files: { folder: "trials/trial-1/../trial-1" },
          },
          { ...at, trial: 3, outcome: "error", ran: false, reason: "refused" },
        ],
      }),
    );
    const trial = (n: number) =>
      read<BenchTrialResponse>(
        r,
        `/api/bench-trial?run=b-older&configuration=small&task=t01&trial=${n}`,
      );
    expect(await trial(1)).toMatchObject({
      outcome: "pass",
      kept: { turns: [{ n: 1, calls: 0 }], files: [] },
    });
    // A folder that is not written as a trial's is not opened.
    expect((await trial(2)).kept).toBeUndefined();
    expect(await trial(3)).toMatchObject({ ran: false, reason: "refused" });
  });
});

describe("a run that goes on and is cancelled", BESIDE, () => {
  it("AC4, AC5: pages hear of each trial; a cancelled run starts no more, and says who cancelled it and what did not run", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const r = await room(bench.home, undefined, { pollMs: 20 });
    const { heard, stream } = listen(r);
    const told = () => heard.text.split("event: bench\n").length - 1;
    await soon(() => expect(heard.text).toContain("event: hello"));

    const runId = await bench.queue();
    await soon(() => expect(told()).toBe(1));
    expect(heard.text).toContain(
      `event: bench\ndata: {"factoryId":"${bench.entry.id}"}`,
    );
    const runner = bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    await soon(() => expect(told()).toBeGreaterThan(1));
    const trial = (task: string) =>
      read<BenchTrialResponse>(r, `/api/bench-trial?${cell(runId, task)}`);
    const detail = () =>
      read<BenchRunResponse>(r, `/api/bench-run?run=${runId}`);
    expect(await trial("t01")).toMatchObject({ state: "running", checks: [] });
    expect(await trial("t09")).toMatchObject({ state: "waiting" });

    await r.act(BENCH_CANCEL_PATH, { run: runId });
    // Its two trials still run, and this one will not start.
    expect(await detail()).toMatchObject({ state: "cancelling" });
    expect(await trial("t09")).toMatchObject({ state: "never", reason: NEVER });
    const before = told();
    bench.endAll();
    await soon(async () => expect((await detail()).state).toBe("cancelled"));
    await soon(() => expect(told()).toBeGreaterThan(before));
    const run = await detail();
    expect(run.cancelled).toMatchObject({
      by: { kind: "person", name: "sam" },
    });
    const count = (state: string) =>
      run.trials.filter((one) => one.state === state).length;
    expect([count("ended"), count("waiting")]).toEqual([2, 118]);
    expect(bench.asked).toHaveLength(2);
    const never = await trial("t09");
    expect(never).toMatchObject({
      state: "never",
      ran: false,
      reason: NEVER,
    });
    expect(never.kept).toBeUndefined();
    stream.destroy();
    await runner.stop();
  });
});

describe("a trial beside the other attempts and runs", BESIDE, () => {
  it("AC6: a trial of a run cancelled before its first one started says why, without a report", async () => {
    const bench = await benchHome(temp, {
      tasks: 2,
      configurations: ["small"],
      checked: false,
    });
    const r = await room(bench.home);
    const runId = await bench.queue("--trials", "1");
    await r.act(BENCH_CANCEL_PATH, { run: runId });
    await bench.start({ drain: true }).ended;
    expect(bench.asked).toEqual([]);
    expect(bench.state(runId).status).toBe("cancelled");
    expect(
      await read<BenchTrialResponse>(
        r,
        `/api/bench-trial?${cell(runId, "t01")}`,
      ),
    ).toMatchObject({
      state: "never",
      reason: NEVER,
    });
  });

  it("AC6: a finished trial opens in full while another run still has trials of its task", async () => {
    const { bench, r, runId } = await tried();
    await bench.queue("--trials", "1");
    // No sandbox is started in a test: the record is made one of a trial that ran in one.
    const file = bench.runFile(runId, "trials/trial-2/trial.json") ?? "";
    const record = JSON.parse(readFileSync(file, "utf8"));
    expect(record.task).toBe("t02");
    put(file, JSON.stringify({ ...record, isolation: { kind: "sandbox" } }));
    const at = cell(runId, "t02");
    const trial = await read<BenchTrialResponse>(r, `/api/bench-trial?${at}`);
    expect(trial.checks[1]?.tail).toMatch(/wrong$/);
    expect(trial.kept?.turns).toHaveLength(1);
    for (const part of [
      `text?${at}&part=exam`,
      `text?${at}&part=reply&turn=1`,
      `calls?${at}&turn=1`,
      `file-change?${at}&repository=workspace&path=notes.txt`,
    ])
      expect((await r.get(`/api/bench-trial/${part}`)).status, part).toBe(200);
  });

  it("AC9: a trial costs what its cut attempts reported too, and at least that when one reported nothing", async () => {
    const bench = await benchHome(temp, {
      tasks: 2,
      configurations: ["small"],
      checked: false,
    });
    const runId = await bench.queue("--trials", "1");
    const first = bench.start();
    await soon(() => expect(bench.turns).toHaveLength(2));
    await first.stop();
    bench.auto.on = true;
    await bench.start({ drain: true }).ended;
    const r = await room(bench.home);
    const trial = await read<BenchTrialResponse>(
      r,
      `/api/bench-trial?${cell(runId, "t01")}`,
    );
    expect(trial).toMatchObject({ state: "ended", cut: 1, costUsd: 1 });
    expect(trial.costUnknown).toBeUndefined();

    const cut = bench.state(runId).attempts[0];
    if (cut?.ended === undefined) throw new Error("no attempt was cut");
    const { costUsd: _none, ...ended } = cut.ended;
    const least = { ...trial, costUsd: 0.5 };
    addEarlier(least, [{ ...cut, ended }]);
    expect(least).toMatchObject({ costUsd: 0.5, costUnknown: true });
  });
});

describe("the live stream", BESIDE, () => {
  it("goes on for the other factories when the benchmark store of one cannot be read", async () => {
    const bench = await benchHome(temp, {
      tasks: 2,
      configurations: ["small"],
      checked: false,
    });
    const broken = writeFactory(join(temp("broken"), "factory"), {
      name: "broken",
      repositories: [],
    });
    const { factory } = await registerFactory(broken, { env: bench.env });
    put(
      benchFolder(factory, bench.env).stateDb,
      "this is no database\n".repeat(99),
    );
    const r = await room(bench.home, undefined, { pollMs: 20 });
    const { heard, stream } = listen(r);
    await soon(() => expect(heard.text).toContain("event: hello"));
    await bench.queue("--trials", "1");
    await soon(() =>
      expect(heard.text).toContain(
        `event: bench\ndata: {"factoryId":"${bench.entry.id}"}`,
      ),
    );
    stream.destroy();
  });
});

describe("the commits a run can be read from", BESIDE, () => {
  it("AC1: are the present one and the branches, and a run of a named branch is of its commit", async () => {
    const bench = await benchHome(temp, { checked: false });
    const main = gitIn(bench.repo, "rev-parse", "HEAD");
    gitIn(bench.repo, "checkout", "-q", "-b", "try/other");
    put(join(bench.factory, "notes.md"), "another commit\n");
    const other = bench.commit("another");
    gitIn(bench.repo, "checkout", "-q", "main");
    const r = await room(bench.home);
    const path = `/api/bench-source?factory=${bench.entry.id}`;
    const source = await read<BenchSourceResponse>(r, path);
    expect(source).toMatchObject({
      present: { branch: "main", commit: main },
      more: 0,
    });
    expect(source.branches).toContainEqual({
      name: "try/other",
      commit: other,
    });
    expect(source.present.problem).toBeUndefined();

    const sent = await r.act(BENCH_START_PATH, {
      factory: bench.entry.id,
      suite: "core",
      name: "Of a branch",
      configurations: ["small"],
      trials: 1,
      branch: "try/other",
    });
    expect(sent.status, sent.body).toBe(200);
    const { run } = BenchActed.parse(JSON.parse(sent.body));
    expect(bench.state(run.id).plan).toMatchObject({
      name: "Of a branch",
      factory: { commit: other, branch: "try/other" },
    });

    put(join(bench.factory, "notes.md"), "in no commit\n");
    expect((await read<BenchSourceResponse>(r, path)).present.problem).toBe(
      "its folder has changes that are in no commit",
    );
    expect((await r.get("/api/bench-source?factory=nope")).status).toBe(404);
  });
});
