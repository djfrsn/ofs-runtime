/** What the diagram does with a press and a key; its look: `test/browser/next/blueprint.test.ts`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Diagram, type DiagramNode, focusDrawn } from "./diagram.tsx";
import { pathOf } from "./diagram-marks.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("the canvas begins with the cards in its middle, with the first at its left where they do not fit, and shows what is chosen", () => {
  const into = vi.fn();
  // The browser of this test has no such function.
  Object.assign(Element.prototype, { scrollIntoView: into });
  let wide = 600;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => wide,
  );
  // The cards are from 200 to 700 of 1000.
  const draw = () =>
    render(
      <Diagram
        label="A drawing"
        width={1000}
        height={200}
        nodes={["a", "b"].map((id, at) => ({
          ...BOX,
          x: 200 + 232 * at,
          id,
          drawn: "card",
          name: [id],
          what: "Stage",
          icon: "stage",
        }))}
        lines={[]}
        selected="b"
        onSelect={vi.fn()}
      />,
    ).container.querySelector(".kit-diagram-area")?.scrollLeft;
  expect(draw()).toBe(150);
  expect(into).toHaveBeenCalled();
  cleanup();
  into.mockClear();
  // No smaller than 75%: the cards have 375 px and the canvas 300.
  wide = 300;
  expect(draw()).toBe(150);
  // Again after the canvas was measured and put at its beginning.
  expect(into.mock.calls.length).toBeGreaterThan(1);
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const BOX = { x: 0, y: 0, w: 268, h: 46 };

const NODES: readonly DiagramNode[] = [
  {
    ...BOX,
    id: "work",
    drawn: "box",
    name: ["Work"],
    what: "Scope",
    icon: "blueprint",
    open: true,
    checkpoints: ["made"],
  },
  {
    ...BOX,
    id: "plan",
    drawn: "card",
    name: ["Plan the", "change"],
    what: "Stage",
    icon: "stage",
    back: 3,
    ahead: 1,
    running: 2,
    waiting: 1,
    decides: true,
  },
  {
    ...BOX,
    id: "end",
    drawn: "pill",
    name: ["End"],
    what: "End",
    icon: "end",
  },
];

function drawn(selected?: string) {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  const onChange = vi.fn();
  const { container } = render(
    <Diagram
      label="A drawing"
      width={300}
      height={200}
      nodes={NODES}
      lines={[
        {
          id: "line",
          look: "side",
          dashed: true,
          state: "strong",
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 40 },
          ],
        },
      ]}
      selected={selected}
      onSelect={onSelect}
      onToggle={onToggle}
      all={{ on: false, onChange }}
    />,
  );
  return { onSelect, onToggle, onChange, container };
}

test("a card says all its marks, and is chosen by a press; the canvas lets go", () => {
  const { onSelect, container } = drawn();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Stage Plan the change, 2 tasks here, 1 waiting on a person, 1 way to skip ahead, 3 ways back, a person decides",
    }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Scope Work, checkpoint made" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  expect(onSelect.mock.calls).toEqual([["plan"], ["work"], ["end"]]);
  onSelect.mockClear();
  const area = container.querySelector(".kit-diagram-area");
  if (area === null) throw new Error("no canvas");
  fireEvent.click(area);
  expect(onSelect.mock.calls).toEqual([[undefined]]);
});

test("a scope is closed by a button of its own, and every route is asked for by the switch", () => {
  const { onSelect, onToggle, onChange } = drawn();
  const toggle = screen.getByRole("button", { name: "The stages of Work" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(toggle);
  expect(onToggle.mock.calls).toEqual([["work"]]);
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("switch", { name: "Show all routes" }));
  expect(onChange.mock.calls).toEqual([[true]]);
});

test("a group is one button: it opens and closes, is never chosen, and closed says what is in it", () => {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  const draw = (open: boolean) => (
    <Diagram
      label="A drawing"
      width={300}
      height={200}
      nodes={[
        {
          ...BOX,
          id: "group",
          drawn: "group",
          name: ["Build"],
          what: "Group",
          icon: "blueprint",
          open,
          note: open ? undefined : "2 stages",
          running: open ? 0 : 1,
          decidesInside: !open,
        },
      ]}
      lines={[]}
      selected={undefined}
      onSelect={onSelect}
      onToggle={onToggle}
    />
  );
  const { container, rerender } = render(draw(true));
  const button = screen.getByRole("button", { name: "Group Build" });
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(button.querySelector('[data-icon="gather"]')).not.toBeNull();
  expect(container.querySelectorAll(".kit-diagram-frame")).toHaveLength(1);
  button.focus();
  fireEvent.click(button);
  expect(onToggle.mock.calls).toEqual([["group"]]);
  expect(onSelect).not.toHaveBeenCalled();
  rerender(draw(false));
  const closed = screen.getByRole("button", {
    name: "Group Build, 2 stages, 1 task here, a person decides inside",
  });
  expect(closed.getAttribute("aria-expanded")).toBe("false");
  expect(closed.querySelector('[data-icon="spread"]')).not.toBeNull();
  expect(closed.querySelector('[data-hand="true"]')).not.toBeNull();
  expect(closed.querySelector(".kit-stage-tile")).toBeNull();
  expect(container.querySelectorAll(".kit-diagram-frame")).toHaveLength(0);
  expect(document.activeElement).toBe(closed);
});

test("what is chosen says so; a line has its strength and the arrow of it", () => {
  const { container } = drawn("plan");
  expect(
    screen.getByRole("button", { pressed: true }).getAttribute("data-id"),
  ).toBe("plan");
  const line = container.querySelector('[data-line="line"]');
  expect(line?.getAttribute("data-state")).toBe("strong");
  expect(line?.getAttribute("data-dashed")).toBe("true");
  expect(line?.getAttribute("marker-end")).toMatch(/-strong\)$/);
});

test("a mark says its words to the pointer", async () => {
  vi.useFakeTimers();
  const { container } = drawn();
  const mark = [...container.querySelectorAll(".kit-diagram-mark")].find(
    (one) => one.textContent === "3",
  );
  if (mark === undefined) throw new Error("no mark");
  fireEvent.mouseEnter(mark);
  fireEvent.mouseMove(mark);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole("tooltip").textContent).toBe("3 ways back");
  vi.useRealTimers();
});

test("the focus is put on what is drawn, for a list beside the drawing", () => {
  drawn();
  focusDrawn("plan");
  expect(document.activeElement?.getAttribute("data-id")).toBe("plan");
});

test("a path of straight parts has its corners rounded, by no more than half a part, and ends 2 px short", () => {
  expect(pathOf([])).toBe("");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 10 },
    ]),
  ).toBe("M0 0L0 8");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 20 },
      { x: 30, y: 20 },
    ]),
  ).toBe("M0 0L0 12Q0 20 8 20L28 20");
  expect(
    pathOf([
      { x: 0, y: 0 },
      { x: 0, y: 4 },
      { x: 30, y: 4 },
    ]),
  ).toBe("M0 0L0 2Q0 4 8 4L28 4");
});
