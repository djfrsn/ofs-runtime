/** What a select says and does; its look and its keys are in `test/browser/next/controls*.test.ts`. */
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Select } from "./select.tsx";

const OPTIONS = [
  { value: "day", label: "Every day" },
  { value: "landing", label: "After each landing", off: "Not built yet" },
];

test("a select has its name and its value, and says what is chosen", () => {
  const chosen = vi.fn<(value: string) => void>();
  render(
    <Select
      label="Repeat"
      hint="How often it looks."
      options={[...OPTIONS, { value: "hour", label: "Every hour" }]}
      value="day"
      onChange={chosen}
    />,
  );
  const select = screen.getByRole("combobox", {
    name: "Repeat",
    description: "How often it looks.",
  });
  expect(select).toHaveProperty("value", "day");
  fireEvent.change(select, { target: { value: "hour" } });
  expect(chosen.mock.calls).toEqual([["hour"]]);
});

test("what cannot be chosen stays in the list, off, with why", () => {
  render(<Select label="Repeat" options={OPTIONS} value="day" />);
  expect(
    screen.getByRole("option", { name: "After each landing · Not built yet" }),
  ).toHaveProperty("disabled", true);
  expect(screen.getByRole("option", { name: "Every day" })).toHaveProperty(
    "disabled",
    false,
  );
});

test("an error takes the place of the hint and is read with the select", () => {
  render(
    <Select
      label="Scorer"
      hint="One of them."
      error="Choose a scorer."
      options={OPTIONS}
      value="day"
    />,
  );
  const select = screen.getByRole("combobox", {
    description: "Error: Choose a scorer.",
  });
  expect(select.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("One of them.")).toBeNull();
});

test("a select that is off takes the focus, and no press and no key opens it", () => {
  render(
    <Select label="Repeat" off="Not built yet" options={OPTIONS} value="day" />,
  );
  const select = screen.getByRole("combobox", { name: "Repeat" });
  expect(select.getAttribute("aria-disabled")).toBe("true");
  const stopped = (event: Event) => {
    fireEvent(select, event);
    return event.defaultPrevented;
  };
  expect(stopped(createEvent.mouseDown(select))).toBe(true);
  expect(document.activeElement).toBe(select);
  for (const key of [" ", "Enter", "ArrowDown", "ArrowUp"])
    expect(stopped(createEvent.keyDown(select, { key }))).toBe(true);
  expect(stopped(createEvent.keyDown(select, { key: "Tab" }))).toBe(false);
});
