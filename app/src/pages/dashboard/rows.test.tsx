/**
 * What the Dashboard makes of the server's answer, without the frame: what it reads of it, a row's
 * words, and a card's tile and last line.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type {
  FactoryCardView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpCard, madeUpOverview, minutesAgo } from "../../data/made-up.ts";
import { noSlotWords } from "./dashboard.tsx";
import { FactoryCards } from "./factory-cards.tsx";
import { needsOf } from "./needs.ts";
import { dashboardQuery } from "./reads.ts";
import { FIELDS_ABSENT, MANY_WAITING } from "./seed.ts";

afterEach(cleanup);

/** What the Dashboard makes of an answer. */
function read(answer: Partial<OverviewResponse>) {
  const { select } = dashboardQuery(() => Promise.reject(new Error("unused")));
  if (select === undefined) throw new Error("it selects nothing");
  return select({ ...answer });
}

const HOLD = {
  onPointerEnter: vi.fn(),
  onPointerLeave: vi.fn(),
  onFocus: vi.fn(),
  onBlur: vi.fn(),
};

const drawnCard = (other: Partial<FactoryCardView>) => {
  const factories = [madeUpCard("storefront", 0, other)];
  return (
    <FactoryCards data={read(madeUpOverview({ factories }))} hold={HOLD} />
  );
};

const card = () => screen.getByRole("region", { name: "storefront" });

test("a task goes by its title, with its ticket, or by the first line of its request; a failed one without a stage has failed", () => {
  const factory = { id: "storefront-00000001", name: "storefront" };
  const failed = [
    { factory, id: "t-1", title: "Do it", ticket: "X-1", name: "named" },
    { factory, id: "t-2", title: "Do it", ticket: "X-2", stage: "review" },
    { factory, id: "t-3", title: "Do it" },
    { factory, id: "t-4", title: "" },
  ];
  const found = needsOf(read(madeUpOverview({ failed })));
  expect(
    found.map(({ text, ticket, standIn, word }) => [
      text,
      ticket,
      standIn,
      word,
    ]),
  ).toEqual([
    ["named", "X-1", undefined, "Failed"],
    ["Do it", "X-2", true, "Failed at Review"],
    ["Do it", undefined, true, "Failed"],
    ["t-4", undefined, undefined, "Failed"],
  ]);
});

test("a failed task that a person finished by hand waits on nobody, and is not in the Inbox", () => {
  const factory = { id: "storefront-00000001", name: "storefront" };
  const resolved = {
    note: "merged by hand",
    by: "sam",
    at: "2026-03-08T11:04:00Z",
  };
  const failed = [
    { factory, id: "t-1", title: "Finished by hand", resolved },
    { factory, id: "t-2", title: "Still failed" },
  ];
  const found = needsOf(read(madeUpOverview({ failed })));
  expect(found.map(({ text, word }) => [text, word])).toEqual([
    ["Still failed", "Failed"],
  ]);
});

test("a way to start a task that the page does not know is read as none, and the task is still shown", () => {
  const factory = { id: "storefront-00000001", name: "storefront" };
  // As a newer server may answer, which the types of this version do not know.
  const answer: Partial<OverviewResponse> = JSON.parse(
    JSON.stringify({
      ...madeUpOverview(),
      failed: [
        {
          factory,
          id: "t-1",
          title: "Do it",
          startedBy: { kind: "webhook", from: "elsewhere" },
        },
      ],
    }),
  );
  const [row] = needsOf(read(answer));
  expect(row?.text).toBe("Do it");
  expect(row?.start).toBeUndefined();
});

test.each([
  [0, "just now"],
  [1, "1 minute ago"],
  [59, "59 minutes ago"],
  [60, "1 hour ago"],
  [26 * 60, "yesterday"],
  [6 * 24 * 60, "6 days ago"],
])("a last task %i minutes ago was %s", (minutes, words) => {
  render(drawnCard({ thingsToFix: 1, lastTaskAt: minutesAgo(minutes) }));
  expect(card().textContent).toContain(`Last task ${words} · 54 tasks`);
});

test("the line under what stops a factory is one line, and a sentence under files that do not validate", () => {
  const foot = () => card().querySelector(".kit-section-foot");
  const { rerender } = render(drawnCard({ thingsToFix: 1 }));
  expect(foot()?.getAttribute("data-look")).toBeNull();
  expect(foot()?.querySelector(".ofs-facts[data-look=note]")).not.toBeNull();
  rerender(drawnCard({ fileErrors: 2 }));
  expect(foot()?.getAttribute("data-look")).toBe("sentence");
  expect(foot()?.textContent).toBe(
    "Tasks can't start until the files validate. 54 tasks.",
  );
  // The banner that leads on is a link as a whole; the other ends with one.
  expect(screen.getByRole("link", { name: "View errors" })).toBeTruthy();
});

/** An answer whose factories have these many tasks that wait to be run again. */
const some = (retrying: number[]) =>
  madeUpOverview({
    factories: retrying.map((waiting_retry, at) => {
      const one = madeUpCard(`factory-${at}`, at);
      return { ...one, counts: { ...one.counts, waiting_retry } };
    }),
  });

test("the tasks that hold no slot are said only when there are some, and by their number", () => {
  expect(noSlotWords(read(some([0, 0])))).toBe("");
  expect(noSlotWords(read(some([1, 0])))).toBe("1 waiting · not using a slot");
  expect(noSlotWords(read(some([1200, 34])))).toBe(
    "1,234 waiting · not using a slot",
  );
});

test("the usage limits that tasks wait for are said beside their number, each once", () => {
  const limit = "claude-code has reached its weekly limit until Thu, 11:00 PST";
  const listed = {
    waiting: [],
    answered: [],
    running: [],
    paused: [],
    retrying: ["t-1", "t-2"],
    limits: [limit],
    queued: 0,
    blocked: 0,
    held: 0,
    failed: 0,
  };
  // The number is that of the cards and of the Tasks page, not of the status alone.
  const { factories } = some([2, 1]);
  const both = madeUpOverview({
    factories: factories.map((one) => ({ ...one, listed })),
  });
  expect(noSlotWords(read(both))).toBe(
    `4 waiting · not using a slot · ${limit}`,
  );
});

test("a healthy factory's card begins with its tile, in a tint that stays", () => {
  const tintOf = () =>
    card().querySelector(".kit-tile")?.getAttribute("data-tint");
  const { rerender } = render(drawnCard({}));
  const tint = tintOf();
  expect(tint).toMatch(/^[1-6]$/);
  rerender(drawnCard({ openGates: 3, thingsToFix: 1 }));
  expect(tintOf()).toBe(tint);
});

test("the server's whole answer is read, and the held tasks may be absent", () => {
  expect(read(MANY_WAITING).held).toHaveLength(16);
  expect(read(FIELDS_ABSENT).held).toBeUndefined();
});

test.each(["completedWeek", "thingsToFix", "fileErrors"] as const)(
  "a card without %s is read, with the others as they are",
  (absent) => {
    const given = madeUpCard("storefront", 0);
    delete given[absent];
    const [found] = read(madeUpOverview({ factories: [given] })).factories;
    expect(given).toMatchObject(found ?? { found });
    const others = ["completedWeek", "thingsToFix", "fileErrors"].filter(
      (field) => field !== absent,
    );
    for (const field of others) expect(found).toHaveProperty(field);
    expect(found).not.toHaveProperty(absent);
  },
);

test("an answer without a field that is always there is refused", () => {
  expect(() => read({ now: "", gates: [] })).toThrow(/machine/);
});

/** Three factories in the server's order, the second with what stops it. */
const three = (stopped: Partial<FactoryCardView>) => {
  const factories = ["first", "second", "third"].map((name, at) =>
    madeUpCard(name, at, name === "second" ? stopped : {}),
  );
  return (
    <FactoryCards data={read(madeUpOverview({ factories }))} hold={HOLD} />
  );
};

const second = () => screen.getByRole("region", { name: "second" });

const namesInOrder = () =>
  screen.getAllByRole("heading", { level: 3 }).map((one) => one.textContent);

test("every factory has a card of its own row, in the server's order, and one that something stops keeps its place", () => {
  const { rerender } = render(three({ fileErrors: 2 }));
  expect(namesInOrder()).toEqual(["first", "second", "third"]);
  expect(document.querySelector(".ofs-grid")).toBeNull();
  expect(within(second()).queryAllByRole("listitem")).toEqual([]);
  // It can work again: its card is where it was.
  rerender(three({}));
  expect(namesInOrder()).toEqual(["first", "second", "third"]);
  expect(within(second()).queryAllByRole("listitem")).not.toEqual([]);
});
