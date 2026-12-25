/** The small content: headings, text, values, a list of values, progress, a link and a statistic. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { Divider, Section } from "./card.tsx";
import { Fact, Facts, SlotsFact } from "./facts.tsx";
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
import { Heading, Hint, Text } from "./text.tsx";

test("a number has its thousands apart, and a time is as wide as every other", () => {
  expect(numberText(1204.567, "USD")).toBe("1,204.57 USD");
  expect(timeText("2026-01-02T03:04:05")).toBe("2026-01-02 03:04:05");
  expect(timeText("soon")).toBe("soon");
});

test("money has two decimals", () => {
  expect(moneyText(4.2)).toBe("$4.20");
  expect(moneyText(1204.567)).toBe("$1,204.57");
});

test.each([
  ["2026-01-15T10:41:01Z", "now"],
  ["2026-01-15T10:43:00Z", "now"],
  ["2026-01-15T10:41:00Z", "1m"],
  ["2026-01-15T09:42:01Z", "59m"],
  ["2026-01-15T09:42:00Z", "1h"],
  ["2026-01-14T10:42:01Z", "23h"],
  ["2026-01-14T10:42:00Z", "yesterday"],
  ["2026-01-13T10:42:01Z", "yesterday"],
  ["2026-01-13T10:42:00Z", "2d"],
  ["2025-11-15T10:42:00Z", "61d"],
  ["soon", "soon"],
])("%s is %s ago", (at, words) => {
  expect(agoText(at, "2026-01-15T10:42:00Z")).toBe(words);
});

const drawnList = (rows: readonly LinkRow[]) => (
  <LinkList label="Tasks" rows={rows} now="2026-01-15T10:42:00Z" empty="None" />
);

const titleOf = (link: Element | undefined) =>
  link?.querySelector(".ofs-rows-text")?.getAttribute("title");

test("a row of a list leads to its thing, with the full words and the full time as titles", () => {
  const at = "2026-01-15T10:30:00Z";
  const row = {
    id: "1",
    to: TASKS,
    text: "name",
    title: "name · X-1 · t-1",
    state: "fail",
    word: "Failed at review",
    detail: "no reason",
    place: { text: "Review", detail: "review" },
    start: { text: "Manual", detail: "Started by hand" },
    of: "storefront",
    at,
    action: "Retry",
  } as const;
  const { title: _title, start: _start, ...plain } = row;
  const rows = [row, { ...plain, id: "2", at: null }];
  const { container, rerender } = render(drawnList(rows));
  const [first, second] = screen.getAllByRole("link");
  expect(first?.getAttribute("href")).toBe(addressOf(TASKS));
  expect(first?.textContent).toBe(
    "name Failed at review: no reason Review Manual storefront·12m",
  );
  expect(first?.querySelector(".kit-chip")?.getAttribute("title")).toBe(
    "Started by hand",
  );
  // Its button is beside the link and not in it, and is off.
  const [button] = screen.getAllByRole("button");
  expect(button?.textContent).toBe("Retry: name");
  expect(first?.contains(button ?? null)).toBe(false);
  expect(button?.getAttribute("aria-disabled")).toBe("true");
  const time = first?.querySelector("time");
  expect(time?.getAttribute("datetime")).toBe(at);
  expect(time?.title).toBe(timeText(at));
  expect(titleOf(first)).toBe("name · X-1 · t-1");
  // Without a title of its own the name is its title, and without a start there is no chip.
  expect(titleOf(second)).toBe("name");
  expect(second?.querySelector(".kit-chip")).toBeNull();
  expect(second?.textContent).toContain("not recorded");
  rerender(drawnList([]));
  expect(container.textContent).toBe("None");
});

test.each([
  ["warn", 0, 0],
  ["held", 1, 0],
  ["fail", 1, 0],
  ["ok", 0, 1],
  ["run", 0, 1],
] as const)(
  "the mark at the start of a row of state %s is in the row's place, and its pill has the words alone",
  (state, icons, small) => {
    const row = {
      id: "1",
      to: TASKS,
      text: "name",
      state,
      word: "As it is",
      detail: "why",
      of: "storefront",
      at: null,
      action: "Open",
    };
    const { container } = render(drawnList([row]));
    const place = container.querySelector(".ofs-rows-link > .kit-mark-place");
    expect(place?.getAttribute("aria-hidden")).toBe("true");
    const form = place?.querySelector(`.kit-mark-row[data-state=${state}]`);
    expect(form === null).toBe(small === 1);
    expect(place?.querySelectorAll(".kit-mark[data-large]")).toHaveLength(
      small,
    );
    // Held is a lock on its tile and fail a cross; what waits on a person is the square alone.
    expect(place?.querySelectorAll("svg")).toHaveLength(icons);
    // The state is said once in words; its mark is not drawn a second time.
    expect(container.querySelector(".kit-pill .kit-mark")).toBeNull();
    expect(container.querySelector(".kit-pill")?.textContent).toBe(
      "As it is: why",
    );
  },
);

test("every count is there, a zero and one that nobody can say too, each with its mark", () => {
  const { container } = render(
    <StateCounts
      counts={[
        { state: "run", label: "Running", count: 0 },
        { state: "held", label: "Held", count: undefined },
        { state: "ok", label: "Done", count: 1204 },
        {
          state: "blocked",
          label: "Blocked",
          count: undefined,
          notBuilt: true,
        },
      ]}
    />,
  );
  const items = screen.getAllByRole("listitem");
  expect(items.map((one) => one.textContent)).toEqual([
    "Running 0",
    "Held not available",
    "Done 1,204",
    "Blocked – not built yet",
  ]);
  // Without an address a count is text, and nothing has the browser's own title.
  expect(screen.queryByRole("link")).toBeNull();
  expect(container.querySelector("[title]")).toBeNull();
  expect(
    [...container.querySelectorAll(".ofs-counts-mark")].map((mark) =>
      mark.getAttribute("data-state"),
    ),
  ).toEqual(["run", "held", "ok", "blocked"]);
});

test("a count with an address is a link named by its label and number", () => {
  const to = { kind: "inside", path: "/docs/tasks?status=failed" } as const;
  render(
    <StateCounts counts={[{ state: "fail", label: "Failed", count: 2, to }]} />,
  );
  const link = screen.getByRole("link", { name: "Failed 2" });
  expect(link.getAttribute("href")).toBe("/docs/tasks?status=failed");
});

const said = () => screen.queryByRole("tooltip")?.textContent;

test("a state that is not built says so to the pointer and to the keyboard, in the kit's tooltip", async () => {
  render(
    <StateCounts
      counts={[
        {
          state: "blocked",
          label: "Blocked",
          count: undefined,
          notBuilt: true,
        },
      ]}
    />,
  );
  const blocked = screen.getByRole("button", {
    name: "Blocked not built yet",
  });
  expect(blocked.getAttribute("aria-disabled")).toBe("true");
  expect(said()).toBeUndefined();
  act(() => blocked.focus());
  expect(await screen.findByRole("tooltip")).toBeTruthy();
  expect(said()).toBe("Not built yet");
  // Outside the list, which cuts what passes its edge.
  expect(screen.getByRole("list").textContent).not.toContain("Not built yet");
  act(() => blocked.blur());
  await waitFor(() => expect(said()).toBeUndefined());
  fireEvent.pointerEnter(blocked, { pointerType: "mouse" });
  fireEvent.mouseEnter(blocked);
  fireEvent.mouseMove(blocked);
  expect((await screen.findByRole("tooltip")).textContent).toBe(
    "Not built yet",
  );
});

test.each([
  [8, 8],
  [9, 0],
])("of %i slots there are %i pips", (of, pips) => {
  const { container } = render(<SlotsFact used={3} of={of} />);
  expect(container.textContent).toBe(`3 of ${of} slots in use`);
  expect(container.querySelectorAll(".ofs-pip")).toHaveLength(pips);
  expect(container.querySelectorAll("[data-used=true]")).toHaveLength(
    Math.min(3, pips),
  );
});

test("only the mark of something alive has a ring", () => {
  const { container, rerender } = render(<Fact state="ok" alive value="On" />);
  const ringed = () => container.querySelector(".kit-mark[data-ring=true]");
  expect(ringed()?.getAttribute("data-state")).toBe("ok");
  rerender(<Fact state="ok" value="On" />);
  expect(ringed()).toBeNull();
  rerender(<Fact state="warn" alive={false} value="Off" />);
  expect(ringed()).toBeNull();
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

test("facts may stand apart with no dot, a value may have its unit after it, and a hint its icon", () => {
  const { container } = render(
    <Facts look="small" between="wide">
      <Fact value="3" unit="queued" />
      <Hint text="Lower bounds" detail="Some turns report no cost." />
    </Facts>,
  );
  const facts = container.querySelector(".ofs-facts");
  expect(facts?.getAttribute("data-between")).toBe("wide");
  expect(facts?.firstElementChild?.textContent).toBe("3 queued");
  expect(container.querySelector(".ofs-fact-value")?.textContent).toBe("3");
  const hint = screen.getByText("Lower bounds");
  expect(hint.getAttribute("title")).toBe("Some turns report no cost.");
  expect(hint.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

test("a group is a heading over several cards with no box of its own, and a quiet line parts the last line of a card", () => {
  const { container } = render(
    <Section title="Factories" look="group" beside={<span>3</span>}>
      <Divider quiet />
    </Section>,
  );
  const group = screen.getByRole("region", { name: "Factories" });
  expect(group.className).toBe("kit-section");
  expect(group.getAttribute("data-look")).toBe("group");
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
    "Factories",
  );
  expect(
    container.querySelector(".kit-divider")?.getAttribute("data-quiet"),
  ).toBe("true");
});
