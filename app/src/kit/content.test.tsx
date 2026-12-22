/** The small content: headings, text, values, a list of values, progress, a link and a statistic. */
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { agoText, moneyText, numberText, timeText } from "./format.ts";
import { KeyValue } from "./key-value.tsx";
import { Link } from "./link.tsx";
import { LinkList, type LinkRow } from "./link-list.tsx";
import { addressOf } from "./place.ts";
import { Progress } from "./progress.tsx";
import { TASKS } from "./samples.ts";
import { pathOf } from "./sparkline.tsx";
import { Stat } from "./stat.tsx";
import { StateCounts } from "./state-counts.tsx";
import { Heading, Text } from "./text.tsx";

test("a number has its thousands apart, and a time is as wide as every other", () => {
  expect(numberText(1204.567, "USD")).toBe("1,204.57 USD");
  expect(timeText("2026-01-02T03:04:05")).toBe("2026-01-02 03:04:05");
  expect(timeText("soon")).toBe("soon");
});

test("money has two decimals", () => {
  expect(moneyText(4.2)).toBe("4.20 USD");
  expect(moneyText(1204.567)).toBe("1,204.57 USD");
});

test.each([
  ["2026-01-15T10:41:01Z", "now"],
  ["2026-01-15T10:43:00Z", "now"],
  ["2026-01-15T10:41:00Z", "1 min"],
  ["2026-01-15T09:42:01Z", "59 min"],
  ["2026-01-15T09:42:00Z", "1 h"],
  ["2026-01-14T10:42:01Z", "23 h"],
  ["2026-01-14T10:42:00Z", "1 d"],
  ["2025-11-15T10:42:00Z", "61 d"],
  ["soon", "soon"],
])("%s is %s ago", (at, words) => {
  expect(agoText(at, "2026-01-15T10:42:00Z")).toBe(words);
});

const drawnList = (rows: readonly LinkRow[]) => (
  <LinkList label="Tasks" rows={rows} now="2026-01-15T10:42:00Z" empty="None" />
);

test("a row of a list leads to its thing, with the full words and the full time as titles", () => {
  const at = "2026-01-15T10:30:00Z";
  const row = {
    id: "1",
    to: TASKS,
    text: "X-1 · name",
    status: { tone: "bad", word: "Failed: no reason" },
    of: "storefront",
    at,
  } as const;
  const rows = [row, { ...row, id: "2", at: null }];
  const { container, rerender } = render(drawnList(rows));
  const [first, second] = screen.getAllByRole("link");
  expect(first?.getAttribute("href")).toBe(addressOf(TASKS));
  expect(first?.textContent).toBe(
    "X-1 · name Failed: no reason storefront 12 min",
  );
  const time = first?.querySelector("time");
  expect(time?.getAttribute("datetime")).toBe(at);
  expect(time?.title).toBe(timeText(at));
  expect(first?.querySelector(".ofs-rows-text")?.getAttribute("title")).toBe(
    "X-1 · name",
  );
  expect(second?.textContent).toContain("not recorded");
  rerender(drawnList([]));
  expect(container.textContent).toBe("None");
});

const drawnCounts = (failed: number) => (
  <StateCounts
    counts={[
      { tone: "bad", word: "failed", count: failed },
      { tone: "pending", word: "running", count: 0 },
      { tone: "good", word: "done", count: failed * 1204 },
    ]}
    empty="No task yet"
  />
);

test("counts are those that are not zero, each with its mark, and all of them as the title", () => {
  const { container, rerender } = render(drawnCounts(1));
  const line = container.querySelector("p");
  expect(line?.textContent.trim()).toBe("1 failed 1,204 done");
  expect(line?.title).toBe("1 failed, 1,204 done");
  expect(
    [...container.querySelectorAll(".kit-mark")].map((mark) =>
      mark.getAttribute("data-state"),
    ),
  ).toEqual(["fail", "ok"]);
  rerender(drawnCounts(0));
  expect(container.textContent).toBe("No task yet");
});

describe("Heading and Text", () => {
  test("a heading has its level apart from its look, and none without words", () => {
    render(<Heading level={2} look="card" text="Checks" />);
    const heading = screen.getByRole("heading", { level: 2, name: "Checks" });
    expect(heading.getAttribute("data-look")).toBe("card");
    const { container } = render(<Heading level={2} text=" " />);
    expect(container.childElementCount).toBe(0);
  });

  test("text is drawn as written, and code is code", () => {
    const { container } = render(
      <>
        <Text text={"<b>one</b>\ntwo"} />
        <Text kind="code" text="ofs run" />
        <Text text="" />
      </>,
    );
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("p")?.textContent).toBe("<b>one</b>\ntwo");
    expect(container.querySelector("code")?.textContent).toBe("ofs run");
    expect(container.childElementCount).toBe(2);
  });
});

describe("KeyValue", () => {
  test("each label has its value, and one that is missing says so", () => {
    render(
      <KeyValue
        pairs={[
          { label: "Turns", value: { type: "number", value: 12 } },
          { label: "Cost", value: { type: "number", value: null } },
          { label: "State", value: { type: "status", tone: "bad", word: "" } },
        ]}
      />,
    );
    const values = screen.getAllByRole("definition");
    expect(values.map((value) => value.textContent)).toEqual([
      "12",
      "–not recorded",
      // The tone's own word, when none was given.
      "bad",
    ]);
    expect(values[0]?.firstElementChild?.className).toBe("ofs-figures");
  });

  test("an empty list says why", () => {
    render(<KeyValue pairs={[]} empty="No setting was changed" />);
    expect(screen.getByText("No setting was changed")).toBeTruthy();
  });
});

const bar = () => screen.getByRole("progressbar", { name: "Stages" });
const stat = () => screen.getByRole("group", { name: "Failed" });

describe("Progress", () => {
  test("says how much is done, and never more than there is", () => {
    render(<Progress label="Stages" done={9} total={5} />);
    expect(bar().getAttribute("aria-valuenow")).toBe("5");
    expect(bar().getAttribute("aria-valuetext")).toBe("5 of 5");
    expect(screen.getByText("5 of 5")).toBeTruthy();
  });

  test("has a segment for each step", () => {
    render(<Progress label="Stages" done={2} total={3} look="segments" />);
    const done = [...bar().children].map((segment) =>
      segment.getAttribute("data-done"),
    );
    expect(done).toEqual(["true", "true", "false"]);
  });

  test.each([1_000_000_000, 2.5, 0])(
    "a total of %d is no count of segments, so it is a bar",
    (total) => {
      render(
        <Progress label="Stages" done={1} total={total} look="segments" />,
      );
      expect(bar().getAttribute("data-look")).toBe("bar");
    },
  );

  test("without a total it gives no share", () => {
    render(<Progress label="Stages" done={7} total={null} />);
    expect(bar().hasAttribute("aria-valuenow")).toBe(false);
    expect(screen.getByText("7, total not known")).toBeTruthy();
  });
});

describe("Link", () => {
  test.each([
    [
      { kind: "outside", url: "https://example.com/a" },
      "https://example.com/a",
    ],
    [{ kind: "outside", url: "javascript:alert(1)" }, undefined],
    [{ kind: "outside", url: "data:text/html,x" }, undefined],
    [{ kind: "outside", url: "/tasks" }, undefined],
    [
      { kind: "inside", path: "/tasks/t-1?tab=log#end" },
      "/tasks/t-1?tab=log#end",
    ],
    [{ kind: "inside", path: "//example.com" }, undefined],
    [{ kind: "inside", path: "/\\example.com" }, undefined],
    [{ kind: "inside", path: "/.//example.com" }, undefined],
    [{ kind: "inside", path: "javascript:alert(1)" }, undefined],
  ] as const)("%o leads to %s", (place, address) => {
    expect(addressOf(place)).toBe(address);
  });

  test("outside opens in a new tab that cannot reach this page, and says so", () => {
    render(
      <Link text="Run" to={{ kind: "outside", url: "https://example.com/" }} />,
    );
    const link = screen.getByRole("link", { name: "Run (opens in a new tab)" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  test("inside stays in this tab, and an address not followed is only text", () => {
    render(
      <>
        <Link text="Tasks" to={TASKS} />
        <Link text="Bad" to={{ kind: "outside", url: "file:///etc/hosts" }} />
        <Link text="" to={{ kind: "inside", path: "/runners" }} />
      </>,
    );
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Tasks",
      "/runners",
    ]);
    expect(links[0]?.hasAttribute("target")).toBe(false);
    expect(screen.getByText("Bad")).toBeTruthy();
  });
});

test("a trend is broken where a value is missing, and level when nothing changes", () => {
  expect(pathOf([0, 10, null, 5])).toBe(`M0 100h0L${100 / 3} 0h0M100 50h0`);
  expect(pathOf([4, 4])).toBe("M0 50h0L100 50h0");
});

describe("Stat", () => {
  const against = "the last week";

  test.each([
    [3, "up 3% from the last week"],
    [-3, "down 3% from the last week"],
    [0, "unchanged from the last week"],
  ])("a change of %d has its word", (by, words) => {
    render(
      <Stat label="Failed" value={7} change={{ by, unit: "%", against }} />,
    );
    expect(stat().querySelector(".ofs-stat-change")?.textContent).toBe(words);
  });

  test("links to the tasks behind it", () => {
    render(<Stat label="Failed" value={1} tasks={{ count: 1, to: TASKS }} />);
    const link = screen.getByRole("link", { name: "1 task" });
    expect(link.getAttribute("href")).toBe("/tasks?state=failed");
  });

  test("holds the lines it will have while it loads, and shows no old value", () => {
    render(
      <Stat
        label="Failed"
        value={7}
        state={{ kind: "loading" }}
        holds={["change", "tasks"]}
      />,
    );
    expect(stat().getAttribute("aria-busy")).toBe("true");
    expect(stat().textContent).toBe("FailedLoading");
    expect(stat().childElementCount).toBe(4);
  });

  test("says when there is no value, and what went wrong", () => {
    render(<Stat label="Failed" value={null} />);
    expect(stat().textContent).toContain("Not recorded");
    render(
      <Stat
        label="Cost"
        value={null}
        state={{ kind: "error", message: "No store" }}
      />,
    );
    expect(screen.getByRole("group", { name: "Cost" }).textContent).toContain(
      "ErrorNo store",
    );
  });
});
