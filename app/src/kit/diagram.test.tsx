/** What the diagram does with a press and a key; its look: `test/browser/next/blueprint.test.ts`. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Diagram } from "./diagram.tsx";
import { fitted, pathOf } from "./diagram-marks.tsx";

const WIDE = window.innerWidth;

afterEach(() => {
  cleanup();
  window.innerWidth = WIDE;
});

const BOX = { x: 0, y: 0, w: 264, h: 34 };

function drawn(selected?: string) {
  const onSelect = vi.fn();
  const { container } = render(
    <Diagram
      label="A drawing"
      width={300}
      height={200}
      cards={[
        {
          ...BOX,
          id: "card",
          name: "work",
          what: "Scope",
          note: "· 2 nested stages",
          foot: "",
          active: false,
        },
      ]}
      nodes={[
        { ...BOX, id: "box", name: "plan", what: "Stage", icon: "stage" },
      ]}
      lines={[
        {
          id: "line",
          name: "plan → build",
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 40 },
          ],
        },
        {
          id: "link",
          name: "a gate",
          fixed: true,
          points: [
            { x: 9, y: 0 },
            { x: 9, y: 40 },
          ],
        },
      ]}
      selected={selected}
      onSelect={onSelect}
    />,
  );
  const part = (id: string) => {
    const found = container.querySelector(`[data-id="${id}"]`);
    if (found === null) throw new Error(`no ${id}`);
    return found;
  };
  return { onSelect, part, container };
}

test("a box, a card and a line are chosen by a press; a line that only joins is not; the canvas lets go", () => {
  const { onSelect, part, container } = drawn();
  fireEvent.click(part("box"));
  fireEvent.click(part("card"));
  fireEvent.click(part("line"));
  expect(onSelect.mock.calls).toEqual([["box"], ["card"], ["line"]]);
  onSelect.mockClear();
  // The press on a line that cannot be chosen reaches the canvas.
  fireEvent.click(part("link"));
  const area = container.querySelector(".kit-diagram-area");
  if (area === null) throw new Error("no canvas");
  fireEvent.click(area);
  expect(onSelect.mock.calls).toEqual([[undefined], [undefined]]);
});

test("Enter and Space choose a card; another key does not", () => {
  const { onSelect, part } = drawn();
  fireEvent.keyDown(part("card"), { key: "a" });
  fireEvent.keyDown(part("card"), { key: "Enter" });
  fireEvent.keyDown(part("card"), { key: " " });
  expect(onSelect.mock.calls).toEqual([["card"], ["card"]]);
});

test("what is chosen says so, and its line has the arrow of a chosen line", () => {
  const { part } = drawn("line");
  expect(part("line").getAttribute("data-selected")).toBe("true");
  expect(
    drawn("box").part("box").parentElement?.getAttribute("data-selected"),
  ).toBe("true");
  expect(
    part("line").querySelector(".kit-diagram-wire")?.getAttribute("marker-end"),
  ).toMatch(/-on\)$/);
  expect(part("box").getAttribute("aria-pressed")).toBe("false");
  expect(drawn("card").part("card").getAttribute("aria-pressed")).toBe("true");
});

test("on a phone the drawing opens at its first box, and in a wider window where it starts", () => {
  const seen = vi.fn();
  Element.prototype.scrollIntoView = function (this: Element) {
    seen(this.getAttribute("class"));
  };
  drawn();
  expect(seen).not.toHaveBeenCalled();
  window.innerWidth = 390;
  drawn();
  expect(seen.mock.calls).toEqual([["kit-diagram-node"]]);
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

test("a path of straight parts has its corners rounded, by no more than half a part", () => {
  expect(pathOf([])).toBe("");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 10 },
    ]),
  ).toBe("M0 0L0 10");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 20 },
      { x: 30, y: 20 },
    ]),
  ).toBe("M0 0L0 14Q0 20 6 20L30 20");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 4 },
      { x: 30, y: 4 },
    ]),
  ).toBe("M0 0L0 2Q0 4 6 4L30 4");
});

test("text is cut to the room it has", () => {
  expect(fitted("triage", 100)).toBe("triage");
  expect(fitted("a-long-name-of-a-stage", 60, 6)).toBe("a-long-na…");
  expect(fitted("ab", 0)).toBe("…");
});
