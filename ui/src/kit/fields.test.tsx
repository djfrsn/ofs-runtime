import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, test, vi } from "vitest";
import { SearchField, SelectField } from "./fields.tsx";

test("a select field is a labelled native select that reports a choice", () => {
  const onChange = vi.fn();
  render(
    <SelectField
      id="f-factory"
      label="Factory"
      value="b"
      options={[
        { value: "a", label: "docs-site" },
        { value: "b", label: "web-app" },
      ]}
      onChange={onChange}
      basis="narrow"
      data-filter="factory"
    />,
  );
  const select = screen.getByRole("combobox", { name: "Factory" });
  expect(select.getAttribute("data-slot")).toBe("select");
  expect(select.getAttribute("data-filter")).toBe("factory");
  expect(select.closest('[data-slot="field"]')?.className).toContain(
    "flex-[0_1_11rem]",
  );
  fireEvent.change(select, { target: { value: "a" } });
  expect(onChange).toHaveBeenCalledWith("a");
});

test("a select's slot name can be given", () => {
  render(
    <SelectField
      id="f-x"
      label="Factory"
      value="a"
      options={[{ value: "a", label: "a" }]}
      onChange={() => undefined}
      slot="field-select"
    />,
  );
  expect(screen.getByRole("combobox").getAttribute("data-slot")).toBe(
    "field-select",
  );
});

test("a search field is a labelled search box with its own accessible name and a ref", () => {
  const onChange = vi.fn();
  const ref = createRef<HTMLInputElement>();
  render(
    <SearchField
      id="f-q"
      label="Search"
      name="Search the tasks by id or request"
      placeholder="id or words"
      value=""
      onChange={onChange}
      inputRef={ref}
      data-filter="tasks"
    />,
  );
  const input = screen.getByRole("searchbox", {
    name: "Search the tasks by id or request",
  });
  expect(ref.current).toBe(input);
  expect(input.getAttribute("data-slot")).toBe("search");
  expect(input.getAttribute("data-filter")).toBe("tasks");
  expect(input.closest('[data-slot="field"]')?.className).toContain(
    "flex-[1_1_16rem]",
  );
  fireEvent.change(input, { target: { value: "t-1" } });
  expect(onChange).toHaveBeenCalledWith("t-1");
});
