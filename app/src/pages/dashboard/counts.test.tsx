/** The counts of a factory's card: where each leads, and that its list has as many tasks. */
import type { ListedCounts } from "../../../../src/ui/server/api/overview-counts-types.ts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpCard } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { readFilters } from "../tasks/filters.ts";
import { listOf, rowsFor } from "../tasks/model.ts";
import { readTasks, type TaskData } from "../tasks/reads.ts";
import { stateCounts } from "./counts.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./dashboard.tsx"));
  await pass();
  return server;
}

const card = (name: string) => screen.getByRole("region", { name });

const task = (
  id: string,
  status: string,
  other: Partial<TaskData> = {},
): TaskData => ({
  factory: { id: "storefront-00000001", name: "storefront" },
  id,
  title: "Made up",
  status,
  createdAt: "2026-01-14T10:42:00.000Z",
  cost: {
    usd: null,
    estimatedUsd: null,
    reported: 0,
    estimated: 0,
    notReported: 0,
  },
  rework: 0,
  ...other,
});

/** Where each count of a card leads; undefined for one that is text. */
const leads = (name: string) =>
  within(card(name))
    .getAllByRole("listitem")
    .map((one) => [
      one.textContent,
      one.querySelector("a")?.getAttribute("href") ?? undefined,
    ]);

test("a count of a card leads to the factory's tasks in that state", async () => {
  await open("nothing-waiting");
  const tasks = "/storefront-00000001/tasks?status=";
  expect(leads("storefront")).toEqual([
    ["Waiting on you 0", `${tasks}waiting_gate`],
    ["Running 2", `${tasks}running`],
    ["Queued 1", `${tasks}queued`],
    // The answer of this state is one of a server that does not say how many are blocked.
    ["Blocked not available", `${tasks}blocked`],
    ["Held 0", `${tasks}held`],
    ["Failed 0", `${tasks}failed`],
    ["Completed · 7 days 9", `${tasks}completed&sort=finished`],
  ]);
});

test("a card counts what the Tasks page lists, and names the tasks of a state that shares its tab", async () => {
  await open("as-listed");
  const tasks = "/storefront-00000001/tasks?status=";
  // Fifteen tasks have the status failed, and a person landed each.
  expect(leads("storefront")).toEqual([
    ["Waiting on you 1", `${tasks}waiting_gate&ids=t-wait1`],
    ["Running 1", `${tasks}running`],
    ["Queued 1", `${tasks}queued`],
    ["Blocked 1", `${tasks}blocked`],
    ["Held 1", `${tasks}held`],
    ["Failed 0", `${tasks}failed`],
    ["Completed · 7 days 24", `${tasks}completed&sort=finished`],
    ["At an answered gate 1", `${tasks}waiting_gate&ids=t-wait2`],
    ["Waiting 1", `${tasks}waiting`],
  ]);
});

test("AC5: the list each count leads to has as many tasks as the count says", async () => {
  await open("as-listed");
  const listed = listOf(
    readTasks({
      now: "2026-01-15T10:42:00.000Z",
      tasks: [
        task("t-wait1", "waiting_gate"),
        task("t-wait2", "waiting_gate"),
        task("t-run1", "running"),
        task("t-again1", "waiting_retry"),
        task("t-queued1", "queued"),
        task("t-blocked1", "waiting_gate", { blocked: true }),
        task("t-held1", "running", {
          holds: [{ kind: "no-agent", message: "no agent" }],
        }),
        ...Array.from({ length: 15 }, (_, at) =>
          task(`t-failed${at}`, "failed", { finishedByHand: {} }),
        ),
      ],
      factories: [],
      stages: [],
      runtimeAlive: true,
      definitions: { rework: "" },
    }),
  );
  const found = leads("storefront").flatMap(([words, to]) => {
    // The page has no list of 7 days: that count is the first rows of a longer one.
    if (to === undefined || words?.startsWith("Completed")) return [];
    const { search } = new URL(to, "http://control-room.invalid");
    const inList = rowsFor(listed, readFilters(search)).length;
    return [[words, `${words?.replace(/\d+$/, "")}${inList}`]];
  });
  expect(found).toHaveLength(8);
  for (const [counted, inList] of found) expect(inList).toBe(counted);
});

test("a zero beside others of its tab leads nowhere: no address lists none of them", () => {
  const shop = madeUpCard("storefront", 0, {
    listed: {
      waiting: [],
      answered: ["t-1"],
      running: [],
      paused: [],
      retrying: [],
      limits: [],
      queued: 0,
      blocked: 0,
      held: 0,
      failed: 0,
    },
  });
  const counts = stateCounts(shop, { held: 0, atOpenGate: 0 });
  const to = (label: string) => counts.find((one) => one.label === label)?.to;
  const tasks = "/storefront-00000001/tasks?status=";
  expect(to("Waiting on you")).toBeUndefined();
  expect(to("Running")).toMatchObject({ path: `${tasks}running` });
  expect(to("At an answered gate")).toMatchObject({
    path: `${tasks}waiting_gate`,
  });
});

test("no link of a card is hidden from a screen reader or without a name", async () => {
  await open("one-of-each");
  const links = [...card("storefront").querySelectorAll("a")];
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.closest("[aria-hidden=true]")).toBeNull();
    expect(link.textContent?.trim()).not.toBe("");
  }
  expect(card("storefront").querySelector("a .kit-tile")).toBeNull();
});

const NONE: ListedCounts = {
  waiting: [],
  answered: [],
  running: [],
  paused: [],
  retrying: [],
  limits: [],
  queued: 0,
  blocked: 0,
  held: 0,
  failed: 0,
};
/** What a card says of the tasks under way: each label, its count and where it leads. */
function underWay(listed: Partial<ListedCounts>) {
  const shop = madeUpCard("storefront", 0, { listed: { ...NONE, ...listed } });
  return stateCounts(shop, { held: 0, atOpenGate: 0 })
    .filter(({ label }) => /^(Running|Paused|Waiting)$/.test(label))
    .map(({ label, count, to }) => [
      label,
      count,
      to?.kind === "inside" ? to.path.split("?")[1] : undefined,
    ]);
}

test("tasks whose runner is stopped are counted as paused, in the place of Running", () => {
  expect(underWay({ paused: ["t-1", "t-2"] })).toEqual([
    ["Paused", 2, "status=running"],
  ]);
  expect(underWay({})).toEqual([["Running", 0, "status=running"]]);
});

test("one that `ofs run` has beside a paused one is running still, and each count names its own", () => {
  expect(underWay({ running: ["t-1"], paused: ["t-2"] })).toEqual([
    ["Running", 1, "status=running&ids=t-1"],
    ["Paused", 1, "status=running&ids=t-2"],
  ]);
});

test("AC5: one that waits to run again is counted as Waiting beside those that run, and not among them", () => {
  expect(underWay({ running: ["t-1"], retrying: ["t-2", "t-3"] })).toEqual([
    ["Running", 1, "status=running"],
    ["Waiting", 2, "status=waiting"],
  ]);
});

test("the dashboard says it by its tasks, not by whether a runner is there", async () => {
  await open("runner-not-running");
  expect(card("storefront").textContent).toContain("Paused");
  expect(card("storefront").textContent).not.toContain("Running");
  // Nor does the sidebar count them among those that run.
  expect(document.querySelector(".shell-mark[data-kind=running]")).toBeNull();
});
