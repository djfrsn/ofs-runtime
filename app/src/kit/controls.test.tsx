/**
 * What the controls do and say, without a browser: button, field, select, switch, checkbox, radio,
 * option cards, tabs. Their look, their motion and the keys the browser itself handles (Tab, Space
 * on a checkbox, the arrows of radio buttons) are in `test/browser/next/controls.test.ts`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Button, IconButton } from "./button.tsx";
import { Checkbox, OptionCards, RadioGroup, Switch } from "./choice.tsx";
import { TextArea, TextField } from "./field.tsx";
import { Icon } from "./icon.tsx";
import { Select } from "./select.tsx";
import { Tabs } from "./tabs.tsx";

test("a button is a button, and does not submit unless it says so", () => {
  const click = vi.fn<() => void>();
  render(
    <>
      <Button onClick={click}>Retry</Button>
      <Button type="submit">Send</Button>
      <IconButton label="Close" icon={<Icon name="close" />} onClick={click} />
    </>,
  );
  const retry = screen.getByRole("button", { name: "Retry" });
  expect(retry.getAttribute("type")).toBe("button");
  fireEvent.click(retry);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(click).toHaveBeenCalledTimes(2);
  const send = screen.getByRole("button", { name: "Send" });
  expect(send.getAttribute("type")).toBe("submit");
});

test("a button that works says so, keeps the focus and refuses a second click", () => {
  const click = vi.fn<() => void>();
  const submit = vi.fn<() => void>();
  const saves = (loading: boolean) => (
    <form onSubmit={submit}>
      <Button
        type="submit"
        loading={loading}
        loadingLabel="Saving"
        onClick={click}
      >
        Save
      </Button>
    </form>
  );
  const page = render(saves(false));
  const button = screen.getByRole("button", { name: "Save" });
  button.focus();
  page.rerender(saves(true));
  expect(screen.getByRole("button", { name: "Saving" })).toBe(button);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(click).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

test.each([
  ["a field", TextField],
  ["a textarea", TextArea],
])(
  "%s is named by its label and described by its hint or its error",
  (_, Field) => {
    const page = render(<Field label="Name" hint="A few words" />);
    const field = screen.getByLabelText("Name");
    const described = () =>
      document.getElementById(field.getAttribute("aria-describedby") ?? "");
    expect(described()?.textContent).toBe("A few words");
    expect(field.getAttribute("aria-invalid")).toBe("false");
    page.rerender(
      <Field label="Name" hint="A few words" error="Give a name." />,
    );
    // The word is there, not only the colour.
    expect(described()?.textContent).toBe("Error: Give a name.");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    page.rerender(<Field label="Name" />);
    expect(field.hasAttribute("aria-describedby")).toBe(false);
  },
);

const EFFORTS = [
  { value: "high", label: "High" },
  { value: "low", label: "Low" },
];

test("a select shows its choice and gives the next one", async () => {
  const change = vi.fn<(value: string) => void>();
  render(
    <Select
      label="Effort"
      options={EFFORTS}
      value={null}
      onChange={change}
      error="Choose one."
    />,
  );
  const control = screen.getByRole("combobox", { name: "Effort" });
  expect(control.textContent).toBe("Choose one");
  expect(control.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(control);
  const low = await screen.findByRole("option", { name: "Low" });
  fireEvent.pointerDown(low);
  fireEvent.click(low);
  expect(change).toHaveBeenCalledExactlyOnceWith("low");
  // The policy refuses a <style> element; the component turns Base UI's off by itself.
  expect(document.querySelector("style")).toBeNull();
});

test("a select with nothing to choose says so", async () => {
  render(
    <Select label="Effort" options={[]} value={null} onChange={() => {}} />,
  );
  fireEvent.click(screen.getByRole("combobox"));
  expect(await screen.findByText("There is nothing to choose.")).toBeTruthy();
});

function Turns() {
  const [on, setOn] = useState(false);
  return <Switch label="Notify me" checked={on} onChange={() => setOn(!on)} />;
}

test("a switch is turned by its label, and says its state itself", () => {
  render(<Turns />);
  const control = screen.getByRole<HTMLInputElement>("switch", {
    name: "Notify me",
  });
  expect(control.checked).toBe(false);
  fireEvent.click(screen.getByText("Notify me"));
  expect(control.checked).toBe(true);
});

test("a checkbox is ticked by its label", () => {
  render(<Checkbox label="Draft" />);
  fireEvent.click(screen.getByText("Draft"));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
});

test.each([
  ["radio buttons", RadioGroup],
  ["option cards", OptionCards],
])("%s are one group with one choice", (_, Group) => {
  const change = vi.fn<(value: string) => void>();
  render(
    <Group
      legend="At a gate"
      value="ask"
      onChange={change}
      options={[
        { value: "ask", label: "Ask", detail: "A person answers." },
        { value: "go", label: "Go on" },
        { value: "never", label: "Never", disabled: true },
      ]}
    />,
  );
  expect(screen.getByRole("group", { name: "At a gate" })).toBeTruthy();
  const radios = screen.getAllByRole<HTMLInputElement>("radio");
  expect(radios.map((radio) => radio.checked)).toEqual([true, false, false]);
  expect(radios.map((radio) => radio.disabled)).toEqual([false, false, true]);
  // One name: that is what makes the arrow keys move between them.
  expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
  fireEvent.click(screen.getByLabelText("Go on"));
  expect(change).toHaveBeenCalledExactlyOnceWith("go");
});

function Views() {
  const [value, setValue] = useState("log");
  return (
    <Tabs
      label="Parts"
      value={value}
      onChange={setValue}
      items={[
        { value: "log", label: "Log", content: "What it did" },
        { value: "changes", label: "Changes", content: "What it changed" },
      ]}
    />
  );
}

test("the head of a page has its title and what stands after the tabs, outside the row", () => {
  render(
    <Tabs
      label="Parts"
      look="head"
      head={{ title: "Page", end: <button type="button">More</button> }}
      value="log"
      onChange={vi.fn()}
      items={[{ value: "log", label: "Log", content: "What it did" }]}
    />,
  );
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Page");
  const row = screen.getByRole("tablist", { name: "Parts" });
  expect(row.contains(screen.getByRole("button", { name: "More" }))).toBe(
    false,
  );
  expect(screen.getByRole("tabpanel").textContent).toBe("What it did");
});

test("the arrow keys move between tabs and show each", async () => {
  render(<Views />);
  expect(screen.getByRole("tablist", { name: "Parts" })).toBeTruthy();
  const log = screen.getByRole("tab", { name: "Log" });
  expect(screen.getByRole("tabpanel").textContent).toBe("What it did");
  log.focus();
  fireEvent.keyDown(log, { key: "ArrowRight" });
  expect(await screen.findByText("What it changed")).toBeTruthy();
  const changes = screen.getByRole("tab", { name: "Changes" });
  expect(changes.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(changes);
});
