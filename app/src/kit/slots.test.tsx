// @module-tag ordinary
/** The bar of slots and its lines, and the stepper of a number of slots. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SlotStepper } from "./slot-stepper.tsx";
import { type SlotCell, SlotsBar } from "./slots-bar.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const part = (name: string, ...cells: SlotCell[]) => ({
  id: name,
  name,
  cells,
});

function bar() {
  const lines = { onMove: vi.fn(), onDrop: vi.fn(), onLeave: vi.fn() };
  render(
    <SlotsBar
      lanes={[
        part("Main", "used", "used", "free"),
        part("Side", { lentTo: "Main" }),
      ]}
      kept={[]}
      lines={lines}
    />,
  );
  const line = screen.getByRole("slider");
  // A slot is a hundred wide: four of them in the two parts beside the line.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 10),
  );
  line.setPointerCapture = vi.fn();
  return { lines, line };
}

test("AC6: a line says who has how many, and the arrow keys move a slot over it and stop at its ends", () => {
  const { lines, line } = bar();
  expect(line.getAttribute("aria-label")).toBe("Slots between Main and Side");
  expect(line.getAttribute("aria-valuetext")).toBe("Main 3, Side 1");
  for (const key of ["ArrowRight", "ArrowLeft", "End", "Home", "a"])
    fireEvent.keyDown(line, { key });
  expect(lines.onDrop.mock.calls).toEqual([
    [0, 4],
    [0, 2],
    [0, 4],
    [0, 0],
  ]);
});

test("a line that is dragged says each whole slot once, and is dropped or let go", () => {
  const { lines, line } = bar();
  const drag = (...at: number[]) => {
    fireEvent.pointerDown(line, { button: 0, clientX: 300, pointerId: 1 });
    for (const clientX of at) fireEvent.pointerMove(line, { clientX });
  };
  drag(280, 220, 190, 110, -900);
  expect(lines.onMove.mock.calls).toEqual([
    [0, 2],
    [0, 1],
    [0, 0],
  ]);
  fireEvent.pointerUp(line);
  expect(lines.onDrop.mock.calls).toEqual([[0, 0]]);
  drag(210);
  fireEvent.keyDown(line, { key: "Escape" });
  fireEvent.pointerUp(line);
  expect(lines.onLeave).toHaveBeenCalledTimes(1);
  // Where it began nothing is changed.
  drag(200, 300);
  fireEvent.pointerUp(line);
  expect(lines.onDrop).toHaveBeenCalledTimes(1);
  expect(lines.onLeave).toHaveBeenCalledTimes(2);
});

test("AC4: a lent slot says to whom, to who reads it and to who presses it", async () => {
  bar();
  const lent = screen.getByRole("button", { name: "Lent to Main" });
  fireEvent.click(lent);
  expect((await screen.findByRole("tooltip")).textContent).toBe("Lent to Main");
});

test("a step that is not to be had keeps its button and does nothing", () => {
  const onChange = vi.fn();
  render(
    <SlotStepper
      of="for Main"
      value={0}
      least={0}
      most={0}
      onChange={onChange}
    />,
  );
  for (const name of ["Fewer slots for Main", "More slots for Main"]) {
    const step = screen.getByRole("button", { name });
    expect(step.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(step);
  }
  expect(onChange).not.toHaveBeenCalled();
});
