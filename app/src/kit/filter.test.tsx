import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { ChoiceFilter, type Range, RangeFilter, readRange } from "./filter.tsx";

const OPTIONS = [
  { id: "web", label: "Web" },
  { id: "api", label: "API" },
];

const checked = () =>
  screen.getAllByRole<HTMLInputElement>("radio").map((radio) => radio.checked);

const field = (name: string) =>
  screen.getByRole<HTMLInputElement>("textbox", { name });

const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });

test("the owner is told the choice, and the filter shows what the owner gives it", () => {
  const onChange = vi.fn();
  const filter = (value: string | null) => (
    <ChoiceFilter
      label="Blueprint"
      options={OPTIONS}
      value={value}
      onChange={onChange}
    />
  );
  const { rerender } = render(filter(null));
  expect(screen.getByRole("group", { name: "Blueprint" })).toBeTruthy();
  expect(checked()).toEqual([true, false, false]);
  fireEvent.click(screen.getByRole("radio", { name: "API" }));
  expect(onChange).toHaveBeenLastCalledWith("api");
  expect(checked()).toEqual([true, false, false]);
  rerender(filter("api"));
  expect(checked()).toEqual([false, false, true]);
  fireEvent.click(screen.getByRole("radio", { name: "All" }));
  expect(onChange).toHaveBeenLastCalledWith(null);
});

test("a filter that loads, failed or has no options says so", () => {
  const { rerender } = render(
    <ChoiceFilter
      label="Blueprint"
      options={[]}
      value={null}
      onChange={() => undefined}
    />,
  );
  expect(screen.getByText("Nothing to choose from")).toBeTruthy();
  rerender(
    <RangeFilter
      label="Time"
      value={{ from: null, to: null }}
      onChange={() => undefined}
      state={{ kind: "loading" }}
    />,
  );
  expect(screen.getByText("Loading")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});

test.each([
  ["", "", { from: null, to: null }],
  ["-1.5", " 20 ", { from: -1.5, to: 20 }],
  ["5", "5", { from: 5, to: 5 }],
  ["6", "5", "6 is more than 5"],
  ["six", "", '"six" is not a number'],
  ["", "Infinity", '"Infinity" is not a number'],
])("from %o to %o is read", (from, to, range) => {
  expect(readRange({ from, to })).toEqual(range);
});

/** The owner of the view, with what it was told. */
function openRange() {
  const told: Range[] = [];
  function Owner() {
    const [value, setValue] = useState<Range>({ from: 1, to: 5 });
    return (
      <RangeFilter
        label="Time"
        unit="minutes"
        value={value}
        onChange={(range) => {
          told.push(range);
          setValue(range);
        }}
      />
    );
  }
  render(<Owner />);
  return told;
}

test("a range is told as it is typed; one that is none is said and not told", () => {
  const told = openRange();
  expect(screen.getByRole("group", { name: "Time (minutes)" })).toBeTruthy();
  type("to", "9");
  expect(told).toEqual([{ from: 1, to: 9 }]);
  type("from", "12");
  expect(told).toHaveLength(1);
  expect(screen.getByRole("status").textContent).toBe(
    "Not used: 12 is more than 9. Still used: 1 to 9",
  );
  expect(field("from").getAttribute("aria-invalid")).toBe("true");
  // It stays to be corrected when the field is left.
  fireEvent.blur(field("from"));
  expect(field("from").value).toBe("12");
  fireEvent.keyDown(field("from"), { key: "Escape" });
  expect(field("from").value).toBe("1");
  expect(screen.getByRole("status").textContent).toBe("");
});

test.each([
  ["", "9", "up to 9"],
  ["2", "", "from 2"],
  ["", "", "no bounds"],
])(
  "from %o to %o still holds when what follows is no range",
  (from, to, used) => {
    openRange();
    type("from", from);
    type("to", to);
    type("from", "x");
    expect(screen.getByRole("status").textContent).toBe(
      `Not used: "x" is not a number. Still used: ${used}`,
    );
  },
);

test("what was typed becomes the number when the field is left", () => {
  const told = openRange();
  type("to", "7.50");
  expect(field("to").value).toBe("7.50");
  fireEvent.blur(field("to"));
  expect(field("to").value).toBe("7.5");
  type("to", "");
  expect(told.at(-1)).toEqual({ from: 1, to: null });
});
