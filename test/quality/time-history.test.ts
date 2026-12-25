/**
 * Which runs of main the time budget reads, and what becomes of one that cannot be read
 * (`quality/time-history.ts`): it is named, an older run takes its place, and nothing throws. The
 * forge is a fake `gh`.
 */
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { lastRuns } from "../../quality/time-history.ts";
import type { GhReply } from "../helpers/fake-gh.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const PRESENT = 100;
const SPANS = [{ name: "test/a.test.ts", seconds: 1 }];

afterEach(() => {
  vi.unstubAllEnvs();
});

interface Listed {
  id: number;
  event?: string;
  status?: string;
}

const address = (id: number) => `https://example.test/runs/${id}`;
/** A higher number started later. */
const startOf = (id: number) =>
  new Date(Date.UTC(2026, 0, 1, id)).toISOString();

/** The forge's answer to which runs of main there are, the newest first. */
function listing(runs: readonly Listed[]): GhReply {
  const lines = runs.map(({ id, event = "push", status = "completed" }) =>
    JSON.stringify({
      id,
      event,
      status,
      created_at: startOf(id),
      html_url: address(id),
    }),
  );
  return { match: ["api"], stdout: `${lines.join("\n")}\n` };
}

/** The report a run kept: here only a number of seconds, which `read` takes. */
function report(id: number, text = String(id)): GhReply {
  return {
    match: ["run", "download", String(id)],
    download: { name: "vitest-report.json", text },
  };
}

function read(path: string) {
  const seconds = Number(readFileSync(path, "utf8"));
  if (Number.isNaN(seconds)) throw new Error("the report is not JSON");
  return [{ name: "test/a.test.ts", seconds }];
}

async function runsWith(replies: readonly GhReply[], limit?: number) {
  const gh = shellGh(temp("gh"), replies);
  for (const [name, value] of Object.entries(gh.env)) vi.stubEnv(name, value);
  vi.stubEnv("GITHUB_RUN_ID", String(PRESENT));
  const { runs, leftOut } = await lastRuns("gate-linux", SPANS, read, limit);
  const calls = gh.calls().map(({ args }) => args);
  return { runs, urls: runs.map(({ url }) => url), leftOut, calls };
}

const own: Listed = { id: PRESENT, status: "in_progress" };
/** The twelve runs before the present one. */
const before = Array.from({ length: 12 }, (_, index) => PRESENT - 1 - index);

it("reads the present run and the nine finished ones before it, by the suite's artifact", async () => {
  const { runs, urls, leftOut, calls } = await runsWith([
    listing([own, ...before.map((id) => ({ id }))]),
    ...before.map((id) => report(id)),
  ]);
  expect(urls).toEqual([PRESENT, ...before.slice(0, 9)].map(address));
  expect(runs[0]?.spans).toEqual(SPANS);
  expect(runs[1]).toEqual({
    url: address(99),
    started: startOf(99),
    spans: [{ name: "test/a.test.ts", seconds: 99 }],
  });
  expect(leftOut).toEqual([]);
  expect(calls[0]?.[1]).toBe(
    "repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&per_page=30",
  );
  const downloads = calls.slice(1);
  expect(downloads).toHaveLength(9);
  for (const args of downloads)
    expect(args.slice(3, 5)).toEqual(["--name", "vitest-report-gate-linux"]);
});

it("leaves out a run that still runs, and one of a fork's pull request from a branch called main", async () => {
  const { urls, leftOut } = await runsWith([
    listing([
      own,
      { id: 99, status: "in_progress" },
      { id: 98, event: "pull_request" },
      { id: 97 },
    ]),
    report(97),
  ]);
  expect(urls).toEqual([PRESENT, 97].map(address));
  expect(leftOut).toEqual([]);
});

it("names a report that is gone or cannot be read, and reads older ones in their place", async () => {
  const { urls, leftOut } = await runsWith([
    listing([own, ...before.map((id) => ({ id }))]),
    {
      match: ["run", "download", "99"],
      stderr: "no artifact matches any of the names\n",
      exitCode: 1,
    },
    report(98, "half a rep"),
    ...before.map((id) => report(id)),
  ]);
  expect(urls).toEqual([PRESENT, ...before.slice(2, 11)].map(address));
  expect(leftOut.toSorted()).toEqual([
    `vitest-report-gate-linux of ${address(98)}: the report is not JSON`,
    `vitest-report-gate-linux of ${address(99)}: no artifact matches any of the names`,
  ]);
});

it("names the list of runs when the forge refuses it, or does not answer in time", async () => {
  const refused = await runsWith([
    { match: ["api"], stderr: "HTTP 503\n", exitCode: 1 },
  ]);
  expect(refused.runs).toEqual([]);
  expect(refused.leftOut).toEqual(["the list of runs of main: HTTP 503"]);

  const silent = await runsWith([{ match: ["api"], hangs: true }], 200);
  expect(silent.runs).toEqual([]);
  expect(silent.leftOut).toEqual([
    "the list of runs of main: the forge did not answer in time",
  ]);
});

it("reads no run for one that is not of main", async () => {
  const { runs, leftOut, calls } = await runsWith([listing([{ id: 99 }])]);
  expect(runs).toEqual([]);
  expect(calls).toHaveLength(1);
  expect(leftOut).toEqual(["this run: it is not one of the last 30 of main"]);
});
