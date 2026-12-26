/** What the mark of a pull request and the count of its checks say, and how their cards open and close. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  PullMark,
  PullNamed,
  PullTally,
  type ShownPull,
} from "./pull-mark.tsx";
import {
  EACH_PULL,
  FAILED,
  PARTLY,
  PASSED,
  pullOf,
  RUNNING,
  WAITING,
} from "./pull-samples.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Reaches a part as the keyboard does. */
async function reach(part: HTMLElement) {
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => part.focus());
  await pass();
}

const card = () => screen.queryByRole("tooltip");
const said = () => card()?.textContent.replaceAll(/\s+/g, " ").trim();

test("each state has a shape or a sign that no other has, and says its name", () => {
  const drawn = EACH_PULL.map((pull) => {
    const page = render(<PullMark pull={pull} />);
    const mark = page.container.querySelector(".ofs-pull-mark-sign");
    // What is drawn, without the state its colour comes from.
    const lines = [...(mark?.querySelectorAll("path") ?? [])].map((path) =>
      path.getAttribute("d"),
    );
    const form = `${lines.join()} ${mark?.querySelector(".kit-live") !== null}`;
    const name = page.getByRole("link").getAttribute("aria-label");
    page.unmount();
    return { form, name };
  });
  expect(new Set(drawn.map(({ form }) => form)).size).toBe(7);
  expect(drawn.map(({ name }) => name)).toEqual([
    "Pull request 141, Draft (opens in a new tab)",
    "Pull request 142, Open (opens in a new tab)",
    "Pull request 143, Checks running (opens in a new tab)",
    "Pull request 144, Checks failed (opens in a new tab)",
    "Pull request 145, Ready to merge (opens in a new tab)",
    "Pull request 146, Merged (opens in a new tab)",
    "Pull request 147, Closed (opens in a new tab)",
  ]);
});

test("the card has the state, the title, the branches and the size, and Escape closes it", async () => {
  render(<PullMark pull={pullOf(142, "open")} />);
  expect(card()).toBeNull();
  await reach(screen.getByRole("link"));
  expect(said()).toBe(
    "Open #142 Limit the items of one checkout ofs/checkout-limits → into main +412 lines added −38 lines removed 12 files",
  );
  expect(screen.getByRole("link").getAttribute("aria-describedby")).toBe(
    card()?.id,
  );
  fireEvent.keyDown(screen.getByRole("link"), { key: "Escape" });
  await pass();
  expect(card()).toBeNull();
});

test("what a page does not know is left out of the card, with no line for it", async () => {
  render(
    <PullMark pull={{ number: 9, state: "draft", url: "https://a.b/9" }} />,
  );
  await reach(screen.getByRole("link"));
  expect(said()).toBe("Draft #9");
  expect(card()?.children).toHaveLength(1);
});

test.each([
  ["a title of spaces", { title: "  " }, "Open #9"],
  ["one file", { size: { added: 1, removed: 0, files: 1 } }, /1 file$/],
  ["a target alone", { base: "main" }, "Open #9 → into main"],
  ["its age", { age: "As of 3h ago" }, "Open #9 As of 3h ago"],
] satisfies [string, Partial<ShownPull>, string | RegExp][])(
  "the card with %s",
  async (_, more, words) => {
    render(
      <PullMark
        pull={{ number: 9, state: "open", url: "https://a.b/9", ...more }}
      />,
    );
    await reach(screen.getByRole("link"));
    expect(said()).toMatch(words);
  },
);

test("a pull request without an address is a button that shows its card when it is pressed", async () => {
  render(<PullMark pull={{ number: 9, state: "open" }} />);
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Pull request 9, Open" }));
  await pass();
  expect(said()).toBe("Open #9");
});

test.each([
  ["waiting", WAITING, "0/4", "wait"],
  ["running", RUNNING, "2/4", "run"],
  ["one failed", FAILED, "3/4", "fail"],
  ["all passed", PASSED, "4/4", "ok"],
  ["some not read", PARTLY, "2/4", "wait"],
])(
  "checks, %s: the count has the look of the worst",
  (_, checks, count, look) => {
    render(<PullTally checks={checks} />);
    const button = screen.getByRole("button", {
      name: `${count} checks passed`,
    });
    expect(
      button.querySelector(".ofs-pull-tally")?.getAttribute("data-look"),
    ).toBe(look);
    expect(button.querySelectorAll("circle")).toHaveLength(4);
  },
);

test("the count lists every check with how it stands, by keyboard and by a press", async () => {
  render(<PullTally checks={RUNNING} />);
  const count = screen.getByRole("button");
  await reach(count);
  const list =
    "lint Passed 18s unit-tests Passed 2m 04s browser Running 1m 12s build Queued";
  expect(said()).toBe(list);
  fireEvent.keyDown(count, { key: "Escape" });
  await pass();
  expect(card()).toBeNull();
  fireEvent.click(count);
  await pass();
  expect(said()).toBe(list);
});

test("a skipped check is listed and not counted, and those nobody read are said", async () => {
  render(<PullTally checks={PARTLY} />);
  await reach(screen.getByRole("button"));
  expect(said()).toBe(
    "lint Passed 18s build Passed 51s deploy-preview Skipped 2 more not read",
  );
});

test("where no check is listed, those nobody read are more than none", async () => {
  render(<PullTally checks={{ list: [], unread: 4 }} />);
  await reach(screen.getByRole("button", { name: "0/4 checks passed" }));
  expect(said()).toBe("4 not read");
});

test("the arrow keys move a list that is higher than the window, and leave one that is not", async () => {
  render(<PullTally checks={RUNNING} />);
  const count = screen.getByRole("button");
  await reach(count);
  const list = card();
  if (list === null) throw new Error("no list");
  expect(fireEvent.keyDown(count, { key: "ArrowDown" })).toBe(true);
  vi.spyOn(list, "scrollHeight", "get").mockReturnValue(400);
  vi.spyOn(list, "clientHeight", "get").mockReturnValue(200);
  expect(fireEvent.keyDown(count, { key: "ArrowDown" })).toBe(false);
  expect(list.scrollTop).toBeGreaterThan(0);
});

test("there is no count where no check is known, or none was to run", () => {
  const { rerender } = render(<PullNamed pull={pullOf(141, "draft")} />);
  expect(screen.queryByRole("button")).toBeNull();
  const skipped = PARTLY.list.filter((check) => check.skipped);
  rerender(
    <PullNamed pull={pullOf(142, "open", { checks: { list: skipped } })} />,
  );
  expect(screen.queryByRole("button")).toBeNull();
});
