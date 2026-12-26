/**
 * What the tab of a plugin's measures says, in the frame over its made-up server; its look:
 * `test/browser/next/`. The numbers themselves are checked where they are made:
 * `test/numbers/plugin-measures.test.ts` and `test/ui/plugin-measures.test.ts`.
 */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PluginData } from "../../contributions/reads.ts";
import type { Ask } from "../../data/reads.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { TABS, tabsWith } from "./measures.ts";
import { BENCH } from "./metrics.bench.ts";
import { comesTo, madeOf, scaleOf, sourceText } from "./plugin-words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a state, and keeps what the page asked its server for. */
async function open(state: string) {
  const server = seededServer(`metrics/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const ask: Ask = (path, ...rest) => {
    asked.push(path);
    return server.services.ask(path, ...rest);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./metrics.tsx"));
  await pass();
  await act(() => import("./plugin-tab.tsx"));
  await pass();
  return { server, asked };
}

const main = () => screen.getByRole("main").textContent;
const kpi = (name: string) => screen.getByRole("group", { name });
const cells = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));
const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

test("the filter Automation narrows the measures of the plugin as it does every other tab", async () => {
  const { server, asked } = await open("plugin");
  const { addresses } = server.services;
  asked.length = 0;
  act(() => addresses.go(`${addresses.current()}&automation=nightly`));
  await pass();
  const reads = asked.filter((path) => path.startsWith("/api/plugin-measures"));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((path) => path.includes("automation=nightly"))).toBe(true);
});

const STATES = [
  [
    "plugin",
    "The values come from the plugin Quality. It last answered 4m ago.",
  ],
  ["plugin-by-worker", "Not split by worker: Cost of previews."],
  ["plugin-all-time", "For each week, by the UTC day a task is counted on"],
  ["plugin-behind", "The median of the values is"],
  [
    "plugin-paused",
    "It last answered yesterday. It does not answer now, so tasks since then may be missing. See: ofs plugin doctor example.quality",
  ],
  ["plugin-one", "Merged without editsAbout Merged without edits100%"],
  [
    "plugin-nothing",
    "ShippedAbout ShippedNot recorded– vs previous 90 days0 tasks",
  ],
  ["plugin-long-names", "0Check that the pull request still merges"],
  ["plugin-unread", "The numbers of example.quality cannot be read."],
  ["plugin-gone", "Done autonomously"],
  ["plugin-loading", "Loading"],
] as const;

test.each(STATES)(
  "the state %s says %j, and React reports nothing",
  async (state, words) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    await open(state);
    await pass(3000);
    expect(main()).toContain(words);
    expect(reported.mock.calls).toEqual([]);
    reported.mockRestore();
  },
);

test("no state of a plugin's tab is missing from the test above", () => {
  expect(STATES.map(([state]) => state)).toEqual(
    [...BENCH.keys()].filter((state) => state.startsWith("plugin")),
  );
});

test("the group is a tab after the runtime's own, with every kind of card", async () => {
  await open("plugin");
  expect(tabs()).toEqual([
    "Spend",
    "Efficiency",
    "Autonomy: Not built yet",
    "Reliability",
    "Productivity",
  ]);
  expect(
    within(screen.getByRole("main"))
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(["Pull requests", "7-day rates", "All measures"]);
  // The number, its change against the period before, and how many had no value.
  expect(kpi("Shipped").textContent).toMatch(
    /^ShippedAbout Shipped\d+↑ up \d+% vs previous 90 days\d+ tasks · \d+ had no value$/,
  );
  expect(kpi("Time to merge").textContent).toMatch(/\dh \d+m/);
  expect(kpi("Cost of previews").textContent).toContain("$134");
  expect(cells("All measures").map(([name]) => name)).toEqual([
    "Measure",
    "Shipped",
    "Still open",
    "Abandoned",
    "Time to merge",
    "Merged without edits",
    "Reverted",
    "Cost of previews",
  ]);
  expect(
    within(screen.getByRole("main")).getAllByRole("img", { name: /^Trend: / })
      .length,
  ).toBe(7);
});

test("without the plugin there is no such tab, and the page asks for nothing more but the list", async () => {
  const { asked } = await open("ninety-days");
  expect(tabs()).toContain("Productivity: Not built yet");
  expect(asked.filter((path) => path.startsWith("/api/plugin-"))).toEqual([]);
  // An address that names the tab of a plugin that is gone opens the page's first tab.
  cleanup();
  const gone = await open("plugin-gone");
  const first = screen.getByRole("tab", { name: "Reliability" });
  expect(first.getAttribute("aria-selected")).toBe("true");
  // The made-up server has no list here: it is not asked for over and over.
  const lists = gone.asked.filter((path) => path.includes("/contributions?"));
  expect(lists.length).toBeLessThan(4);
  expect(gone.asked.some((path) => path.startsWith("/api/plugin-"))).toBe(
    false,
  );
});

test("a number leads to its tasks on the tab, whose values add up to it", async () => {
  const { server } = await open("plugin");
  const link = within(kpi("Shipped")).getByRole("link");
  const address = link.getAttribute("href") ?? "";
  expect(address).toContain("measure=example.quality%2Fshipped");
  await act(async () => {
    server.services.addresses.go(address);
    await vi.advanceTimersByTimeAsync(1000);
  });
  const card = screen.getByRole("region", { name: "Tasks behind Shipped" });
  expect(card.textContent).toContain(
    `The values add up to ${link.textContent}.`,
  );
  const close = within(card).getByRole("link", { name: "Close" });
  expect(close.getAttribute("href")).not.toContain("measure=");
});

const plugin = (id: string, name: string, groups?: string[]): PluginData => ({
  id,
  name,
  version: "1.0.0",
  source: "installed",
  asks: [],
  subscribes: [],
  credentials: [],
  missing: [],
  elsewhere: 0,
  enabled: {
    since: "2026-01-01T00:00:00Z",
    permissions: [],
    asksMore: false,
    delivery: { state: "working", delivered: 1, failures: 0 },
    declares: [],
    ...(groups !== undefined && { groups }),
  },
});

test("two groups of one name are two tabs, each with its plugin's name", () => {
  const { enabled: _, ...disabled } = plugin("d", "D", ["Hidden"]);
  const added = tabsWith(
    [
      plugin("a", "Checks", ["Quality", "Reliability"]),
      plugin("b", "Review", ["Quality", "Speed"]),
      plugin("c", "Nothing"),
      disabled,
    ],
    () => true,
  ).slice(TABS.length);
  expect(added.map(({ id, label }) => [id, label])).toEqual([
    ["a/Quality", "Quality (Checks)"],
    ["a/Reliability", "Reliability (Checks)"],
    ["b/Quality", "Quality (Review)"],
    ["b/Speed", "Speed"],
  ]);
  expect(tabsWith([], () => true)).toEqual(TABS);
});

test("a chart is in one unit, the longest its largest length of time has", () => {
  const minutes = scaleOf("duration", [30_000, 90_000, null]);
  expect(minutes.unit).toBe("min");
  expect([minutes.of(30_000), minutes.of(null)]).toEqual([0.5, null]);
  expect(scaleOf("duration", [7_200_000]).unit).toBe("h");
  expect(scaleOf("duration", []).unit).toBe("s");
  expect(scaleOf("share", []).of(0.666)).toBe(67);
  expect(scaleOf("money", []).unit).toBe("USD");
  expect(scaleOf("count", []).unit).toBeUndefined();
});

test("what a number is made of is said, and what is left out of it", () => {
  expect(madeOf({ counted: 1, without: 0 })).toBe("1 task");
  expect(madeOf({ counted: 12, without: 3 })).toBe("12 tasks · 3 had no value");
  const share = { unit: "share", aggregate: "share" } as const;
  expect(comesTo(share, { value: 2 / 3, counted: 3, without: 1 })).toBe(
    "Yes for 2 of 3 tasks: 67%. 1 task without a value is left out.",
  );
  const sum = { unit: "count", aggregate: "sum" } as const;
  expect(comesTo(sum, { value: 5, counted: 2, without: 0 })).toBe(
    "The values add up to 5.",
  );
  expect(comesTo(sum, { value: null, counted: 0, without: 2 })).toBe(
    "No task has a value. 2 tasks without a value are left out.",
  );
});

test("a plugin that never answered says so", () => {
  expect(
    sourceText({
      plugin: { id: "a", name: "Checks" },
      state: "fresh",
      now: "2026-01-01T00:00:00Z",
    }),
  ).toBe("The values come from the plugin Checks. It has not answered yet.");
});
