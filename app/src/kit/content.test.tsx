/** The small content: headings, text, values, a list of values, progress, a link and a statistic. */
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { numberText, timeText } from "./format.ts";
import { KeyValue } from "./key-value.tsx";
import { Link } from "./link.tsx";
import { addressOf } from "./place.ts";
import { Progress } from "./progress.tsx";
import { TASKS } from "./samples.ts";
import { pathOf } from "./sparkline.tsx";
import { Stat } from "./stat.tsx";
import { Heading, Text } from "./text.tsx";

test("a number has its thousands apart, and a time is as wide as every other", () => {
  expect(numberText(1204.567, "USD")).toBe("1,204.57 USD");
  expect(timeText("2026-01-02T03:04:05")).toBe("2026-01-02 03:04:05");
  expect(timeText("soon")).toBe("soon");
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
