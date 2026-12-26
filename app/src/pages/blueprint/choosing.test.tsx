// @module-tag ordinary
/** The drawing under the pointer and the keyboard: what is chosen, pointed at, closed and switched on. */
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import {
  boxes,
  chosen,
  main,
  node,
  open,
  panel,
  pass,
  press,
} from "./blueprint.testing.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const part = (name: string) => within(panel()).getByRole("region", { name });
const rows = (name: string) =>
  within(part(name))
    .getAllByRole("button")
    .map((row) => row.textContent);
const line = (id: string) =>
  main().querySelector(`[data-line="${id}"]`)?.getAttribute("data-state");

test("a chosen stage lists its routes, each with where it leads and its condition", async () => {
  await open("landing-stage");
  expect(rows("Goes on to")).toEqual([
    "MendThe change is a repair, and it landed.",
    "EndThe change is on main.",
    "MergeAfter 4 visits, when a person accepts the work as it is.",
  ]);
  expect(rows("Goes back to")).toEqual([
    "ImplementThe change fails the check on main.",
    "ShipMain did not take the push.",
  ]);
  expect(rows("Comes from")).toEqual([
    "DeliverA person said 'ship' for this change before.",
    "ShipThe ship gate was answered 'ship'.",
  ]);
});

test("a route that is pointed at, or has the focus, has the strongest line; choosing it goes to its other end", async () => {
  const server = await open("landing-stage");
  const back = within(part("Goes back to")).getByRole("button", {
    name: /^Implement/,
  });
  const came = within(part("Comes from")).getByRole("button", {
    name: /^Deliver/,
  });
  expect(line("root:land>implement:other")).toBe("strong");
  expect(line("root:deliver>land:other")).toBeUndefined();
  fireEvent.pointerEnter(back);
  expect(line("root:land>implement:other")).toBe("pointed");
  fireEvent.pointerLeave(back);
  expect(line("root:land>implement:other")).toBe("strong");
  act(() => came.focus());
  expect(line("root:deliver>land:other")).toBe("pointed");
  await press(came);
  expect(server.services.addresses.current()).toContain("stage%3Adeliver");
  // The row went with the panel of the other stage: the drawn stage has the focus.
  expect(document.activeElement?.getAttribute("data-id")).toBe("stage:deliver");
  expect(line("root:deliver>land:other")).toBe("strong");
});

test("what a gate means for its stage: a person decides, or is asked only when needed", async () => {
  await open("decides");
  expect(panel().textContent).toContain("A person decidesshiprework");
  await press(node(/^Stage Implement/));
  expect(panel().textContent).toContain(
    "Asks a person only when neededgo-onstop",
  );
  expect(node(/^Stage Implement/).textContent).not.toContain("person");
});

const places = () =>
  [...main().querySelectorAll(".kit-diagram-node")].map((one) =>
    one.getAttribute("style"),
  );

test("every route is drawn when it is asked for, and no stage moves", async () => {
  await open("landing");
  const was = places();
  expect(
    main().querySelector('[data-dashed="true"][data-look="side"]'),
  ).not.toBeNull();
  expect(
    main().querySelector('[data-line="root:deliver>implement:other"]'),
  ).toBeNull();
  await press(within(main()).getByRole("switch", { name: "Show all routes" }));
  expect(
    main().querySelector('[data-line="root:deliver>implement:other"]'),
  ).not.toBeNull();
  expect(places()).toEqual(was);
});

const toggle = () =>
  within(main()).getByRole("button", { name: "The stages of Work" });

test("a scope is closed and opened by its button; a stage in it that is chosen opens it", async () => {
  await open("stage");
  await press(toggle());
  // The chosen stage went with it.
  expect(panel().getAttribute("aria-label")).toBe("About the blueprint");
  expect(boxes().map((one) => one.dataset["id"])).toEqual([
    "start:root",
    "stage:research",
    "stage:work",
    "stage:ship",
    "end:root",
  ]);
  expect(node(/^Scope Work, 5 stages, /)).toBeTruthy();
  await press(within(panel()).getByRole("button", { name: /^Spec/ }));
  expect(chosen()).toEqual(["stage:spec"]);
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(toggle().getAttribute("aria-expanded")).toBe("true");
});

test("on a phone the panel is there for what is chosen, and goes with it", async () => {
  const wide = window.innerWidth;
  window.innerWidth = 375;
  await open("landing");
  expect(within(main()).queryByRole("complementary")).toBeNull();
  await press(node(/^Stage Land/));
  expect(panel().getAttribute("aria-label")).toBe("About the stage Land");
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(within(main()).queryByRole("complementary")).toBeNull();
  window.innerWidth = wide;
});

test("the keyboard meets the stages in the order a task does, what a scope holds before the end", async () => {
  await open("overview");
  expect(
    boxes().map((one) => [one.localName, one.tabIndex, one.dataset["id"]]),
  ).toEqual(
    [
      "start:root",
      "stage:research",
      "stage:work",
      "stage:triage",
      "stage:spec",
      "stage:implement",
      "stage:security-check",
      "stage:review",
      "stage:ship",
      "end:root",
    ].map((id) => ["button", 0, id]),
  );
});

test("Escape lets go of a stage and leaves the focus on it", async () => {
  await open("landing");
  const land = node(/^Stage Land/);
  land.focus();
  await press(land);
  within(panel()).getByRole("button", { name: /^Mend/ }).focus();
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(chosen()).toEqual([]);
  expect(document.activeElement).toBe(land);
});

test("Escape closes what lies over the page before it lets go of what is chosen", async () => {
  const server = await open("stage");
  const over = document.createElement("div");
  over.setAttribute("role", "tooltip");
  document.body.append(over);
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(server.services.addresses.current()).toContain("at=stage");
  over.remove();
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(server.services.addresses.current()).not.toContain("at=");
});

test("a toast lies over nothing: Escape lets go beside it, and closes only the toast that has the focus", async () => {
  const server = await open("stage");
  const toast = document.createElement("div");
  toast.className = "kit-toast";
  toast.setAttribute("role", "dialog");
  toast.append(document.createElement("button"));
  document.body.append(toast);
  onTestFinished(() => toast.remove());
  fireEvent.keyDown(within(toast).getByRole("button"), { key: "Escape" });
  await pass();
  expect(server.services.addresses.current()).toContain("at=stage");
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(server.services.addresses.current()).not.toContain("at=");
});
