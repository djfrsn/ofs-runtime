/** Where the numbers of a promise stand on their line, and how its rows open and are read. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { GuaranteeScale, placesOf } from "./guarantee-scale.tsx";
import {
  GuaranteeLater,
  type GuaranteeRow,
  Guarantees,
  GuaranteeTable,
} from "./guarantees.tsx";

afterEach(cleanup);

const mark = (value: number) => ({ value, text: `${value} ms` });

test("the numbers stand in their order, with room for their words at both ends", () => {
  const { before, limit, now, over } = placesOf({
    before: mark(41),
    limit: mark(43),
    now: mark(53),
  });
  expect({ before, limit, now, over }).toEqual({
    before: 25,
    limit: 35,
    now: 85,
    over: true,
  });
});

test("a number under its limit stands on the left of it", () => {
  const { before, limit, now, over } = placesOf({
    before: mark(84),
    limit: mark(82),
    now: mark(64),
  });
  expect(over).toBe(false);
  expect([now, limit, before]).toEqual([15, 69, 75]);
});

test("the number before goes over the line where it would run into the number now", () => {
  const at = (before: number) =>
    placesOf({ before: mark(before), limit: mark(43), now: mark(53) }).above;
  expect(at(41)).toBe(false);
  expect(at(52)).toBe(true);
});

test("equal numbers stand in one place, and none is no number", () => {
  expect(placesOf({ limit: mark(5), now: mark(5) })).toEqual({
    limit: 15,
    now: 15,
    over: false,
  });
});

test("a scale is a picture: a reader is told by the words beside it", () => {
  const { container } = render(
    <GuaranteeScale
      marks={{ bound: "Limit", limit: mark(43), now: mark(53) }}
    />,
  );
  expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  expect(container.textContent).toBe("Limit 43 msNow 53 ms");
});

const ROW: GuaranteeRow = {
  id: "index-size",
  notes: ["<b>It fits.</b>"],
  kind: "Budget",
  limit: { text: "≤ 2 MB" },
  before: "1 MB",
  now: { text: "1.5 MB" },
  end: "kept",
  result: "Kept",
  word: "Kept",
  line: "Budget · ",
};

function Opens() {
  const [open, setOpen] = useState(false);
  return (
    <ul>
      <Guarantees
        end="kept"
        title="1 guarantee kept"
        pill="1 kept"
        facts={[{ label: "When", value: "3m ago" }]}
        from="From check guarantees"
        open={open}
        onOpenChange={setOpen}
      >
        <GuaranteeTable rows={[ROW]} before />
      </Guarantees>
    </ul>
  );
}

test("the button that opens it keeps the focus, and says whether it is open", () => {
  render(<Opens />);
  const button = screen.getByRole("button", { name: "Each guarantee" });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("table")).toBeNull();
  button.focus();
  fireEvent.click(button);
  expect(screen.getByRole("table")).toBeDefined();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Each guarantee", expanded: true }),
  );
});

test("a promise is the head of its row, and markup in it is text", () => {
  render(<GuaranteeTable rows={[ROW]} before />);
  const head = screen.getByRole("rowheader");
  expect(head.textContent).toBe("index-size<b>It fits.</b>");
  expect(within(head).queryByText("It fits.", { selector: "b" })).toBeNull();
  expect(
    screen.getAllByRole("columnheader").map((one) => one.textContent),
  ).toEqual(["Guarantee", "Kind", "Limit", "Before", "Now", "Result"]);
});

test("the column Before is there only where an earlier commit was measured", () => {
  render(<GuaranteeTable rows={[ROW]} before={false} />);
  expect(screen.queryByRole("columnheader", { name: "Before" })).toBeNull();
  expect(screen.queryByText("1 MB")).toBeNull();
});

test("a control that is not built is off, and its name says of what it is", () => {
  render(<GuaranteeLater text="Measure again" about="index-size" />);
  const button = screen.getByRole("button", {
    name: /^Measure again ?: index-size$/,
  });
  expect(button.getAttribute("aria-disabled")).toBe("true");
});
