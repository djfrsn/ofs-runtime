/** What the Blueprint says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BLUEPRINT_BENCH } from "./blueprint.bench.ts";
import { addressOf, chosenIn } from "./blueprint.tsx";
import { madeUpStage, NESTED } from "./layout/blueprints.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { lookOfStage } from "./looks.ts";
import { diagramOf, listed, markOf, plural, tasksText } from "./model.ts";
import { FACTORY, madeUpLive } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`blueprint/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./blueprint.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const panel = () => within(main()).getByRole("complementary");
const drawing = () =>
  within(main()).getByRole("group", { name: /^The blueprint of/ });
// The boxes are found by what they are called: happy-dom does not say that a part of a drawing is shown.
const boxes = () => [...drawing().querySelectorAll('[role="button"]')];
function node(name: RegExp): Element {
  const found = boxes().filter((one) =>
    name.test(one.getAttribute("aria-label") ?? ""),
  );
  const [one] = found;
  if (found.length !== 1 || one === undefined)
    throw new Error(`${found.length} boxes are called ${name}`);
  return one;
}
const chosen = () =>
  boxes()
    .filter((one) => one.getAttribute("aria-pressed") === "true")
    .map((one) => one.getAttribute("data-id"));
const press = async (element: Element) => {
  fireEvent.click(element);
  await pass();
};
const tab = async (name: string) => {
  // Base UI's tab answers to the pointer going down.
  // A tab may say how many it holds after its name.
  const one = within(panel()).getByRole("tab", {
    name: new RegExp(`^${name}( \\d+)?$`),
  });
  fireEvent.mouseDown(one);
  fireEvent.click(one);
  await pass();
};

test("every state of the workbench is one the page can open", () => {
  expect([...BLUEPRINT_BENCH.keys()]).toEqual([
    "overview",
    "stage",
    "scope",
    "gate",
    "transition",
    "end",
    "chosen-icons",
    "unknown-icon",
    "three-stages",
    "twenty-stages",
    "long-names",
    "no-tasks",
    "fields-absent",
    "problems",
    "invalid-files",
    "cannot-be-read",
    "cannot-run",
    "long-stage",
    "loading",
    "unavailable",
  ]);
});

test("the whole blueprint: the title for a reader, every box, the lists, and what is not built yet", async () => {
  await open("overview");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Blueprint",
  );
  expect(panel().getAttribute("aria-label")).toBe("About the blueprint");
  expect(within(panel()).getByRole("heading", { level: 2 }).textContent).toBe(
    "storefront",
  );
  expect(panel().textContent).toContain(
    "Extends ofs/core@^1 · 7 stages · 11 transitions",
  );
  expect(
    node(/^Stage triage, 12 tasks, 1 task here, 1 waiting on a person/),
  ).toBeTruthy();
  expect(node(/^Gate scoping$/)).toBeTruthy();
  expect(node(/^Scope work, 5 nested stages$/)).toBeTruthy();
  expect(chosen()).toEqual([]);
  for (const name of [
    "Autonomy",
    "Checkpoints",
    "Permissions",
    "Reviewers",
    "Gate owners",
    "Components",
  ])
    expect(
      within(panel())
        .getByRole("button", { name: `${name}: not built yet` })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  // The tour is opened from the frame, as the design has it: the canvas has no button for it.
  expect(within(main()).queryByLabelText(/^Tour/)).toBeNull();
  expect(main().textContent).toContain(
    "Read-only · edit factory.yaml in your editor",
  );
  // The lists of the panel: every stage with its tasks, and the gates by themselves.
  expect(panel().textContent).toContain("Stages7");
  expect(panel().textContent).toContain("triage12 tasks");
  expect(panel().textContent).toContain(
    "Human gates1scopingafter triage · opens when: The scope is not clear from the request.1 waiting",
  );
  expect(within(panel()).getByRole("tab", { name: "Tasks 4" })).toBeTruthy();
  for (const name of ["Map", "Code"])
    expect(
      within(main())
        .getByLabelText(`${name}: not built yet`)
        .getAttribute("aria-disabled"),
    ).toBe("true");
  expect(main().textContent).not.toMatch(/\bruns?\b/i);
});

test("a stage is chosen by a press, is in the address, and Escape lets go of it", async () => {
  const server = await open("overview");
  await press(node(/^Stage triage/));
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY}/blueprint?at=stage%3Atriage`,
  );
  expect(chosen()).toEqual(["stage:work", "stage:triage"].slice(1));
  expect(panel().getAttribute("aria-label")).toBe("About the stage triage");
  expect(panel().textContent).toContain("Stage in work · worker task-worker");
  // What is known is a figure; what the control room cannot say yet is there, and off.
  expect(panel().textContent).toContain("Tasks12");
  for (const name of ["Median time", "Sent back"])
    expect(
      within(panel())
        .getByRole("group", { name: `${name}: not built yet` })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(server.services.addresses.current()).toBe(`/${FACTORY}/blueprint`);
  expect(panel().getAttribute("aria-label")).toBe("About the blueprint");
});

test("a box is chosen by the keyboard, with Enter and with Space", async () => {
  await open("overview");
  fireEvent.keyDown(node(/^Stage spec/), { key: "Enter" });
  await pass();
  expect(chosen()).toEqual(["stage:spec"]);
  fireEvent.keyDown(node(/^End$/), { key: " " });
  await pass();
  expect(chosen()).toEqual(["end:root"]);
  expect(panel().textContent).toContain(
    "A task that arrives here is complete.",
  );
  expect(panel().textContent).toContain("Incoming transitions2");
});

test("a stage: its prompt as it reads and as written, its settings, and the tasks at it", async () => {
  await open("stage");
  await tab("Config");
  expect(panel().textContent).toContain("Do the work of triage.");
  await press(within(panel()).getByRole("button", { name: "Show its source" }));
  expect(
    within(panel()).getByRole("button", { name: "Show it rendered" }),
  ).toBeTruthy();
  for (const name of ["Entry conditions", "Exit conditions"])
    expect(
      within(panel()).getByRole("button", { name: `${name}: not built yet` }),
    ).toBeTruthy();
  expect(panel().textContent).toMatch(/Worker.*task-worker/);
  expect(panel().textContent).toContain("Transitions1in priority order");
  expect(panel().textContent).toMatch(
    /Max visits\d+of a taskMax attempts\d+per visit/,
  );
  // What no board has a card for is kept, each a list that folds.
  for (const name of ["Checks", "Icon", "Settings"])
    expect(panel().textContent).toContain(name);
  await tab("Tasks");
  const links = within(panel()).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    `/${FACTORY}/tasks/t-gift`,
    `/${FACTORY}/tasks/t-gift`,
    `/${FACTORY}/tasks/t-coupon`,
  ]);
  expect(panel().textContent).toContain("Waiting on a person");
  expect(panel().textContent).toContain("Completed · visit 2");
});

test("a gate: of which stage, when it opens, and the way back to its stage", async () => {
  const server = await open("gate");
  expect(panel().getAttribute("aria-label")).toBe("About the gate scoping");
  expect(panel().textContent).toContain(
    "Human gate after triage · opens when: The scope is not clear from the request.",
  );
  expect(panel().textContent).toContain(
    "Human gatePauses the task until a person answers",
  );
  // The task that waits here, with the way to it.
  expect(panel().textContent).toContain("Waiting here now: 1 task");
  expect(
    within(panel()).getByRole("link", { name: "Review" }).getAttribute("href"),
  ).toBe(`/${FACTORY}/tasks/t-gift`);
  expect(
    within(panel())
      .getByRole("tab", { name: /^Tasks/ })
      .hasAttribute("disabled") ||
      within(panel())
        .getByRole("tab", { name: /^Tasks/ })
        .getAttribute("aria-disabled") === "true",
  ).toBe(true);
  expect(panel().textContent).toContain(
    "Opens whenThe scope is not clear from the request.",
  );
  expect(
    within(panel()).getByRole("button", {
      name: "Who may answer: not built yet",
    }),
  ).toBeTruthy();
  await press(
    within(panel()).getByRole("button", { name: "triage › scoping" }),
  );
  expect(server.services.addresses.current()).toContain("stage%3Atriage");
});

test("a transition: where from, where to, its rule, and its place among those of its stage", async () => {
  await open("transition");
  const text = panel().textContent ?? "";
  expect(text).toContain("Transition in work · leads back");
  expect(text).toContain("Transition startreviewin work2 tasks");
  expect(text).toContain("Transition endtriagein work12 tasks");
  expect(text).toContain("Transition ruleThe review asked for changes.");
  expect(text).toContain(
    "Transition priority2from review1review → triageThe review asked for changes.Viewing",
  );
  expect(text).toContain("How it is chosen: by task-worker.");
  await press(within(panel()).getByRole("button", { name: /review → end/ }));
  expect(panel().textContent).toContain("Transition endEndin work");
});

test("a scope: who orchestrates it and what is in it; a row leads to the stage", async () => {
  await open("scope");
  expect(panel().textContent).toContain("Scope · orchestrated by task-worker");
  expect(panel().textContent).toContain("Nested stages5");
  await press(within(panel()).getByRole("button", { name: /^implement/ }));
  expect(chosen()).toEqual(["stage:implement"]);
});

test("the panel closes and opens again, and choosing something opens it", async () => {
  await open("overview");
  await press(within(panel()).getByRole("button", { name: "Close the panel" }));
  expect(within(main()).queryByRole("complementary")).toBeNull();
  await press(within(main()).getByRole("button", { name: "Open the panel" }));
  expect(panel()).toBeTruthy();
  await press(within(panel()).getByRole("button", { name: "Close the panel" }));
  await press(node(/^Stage review/));
  expect(panel().getAttribute("aria-label")).toBe("About the stage review");
});

test("the drawing is made larger and smaller in steps, between its limits", async () => {
  await open("three-stages");
  const scale = () =>
    within(main()).getByRole("status", { name: "Zoom" }).textContent;
  expect(scale()).toBe("100%");
  await press(within(main()).getByRole("button", { name: "Zoom in" }));
  expect(scale()).toBe("125%");
  for (let times = 0; times < 9; times += 1)
    await press(within(main()).getByRole("button", { name: "Zoom out" }));
  expect(scale()).toBe("25%");
  await press(
    within(main()).getByRole("button", { name: "Fit to the window" }),
  );
  expect(scale()).toMatch(/%$/);
});

test("files that do not validate: no drawing, what is wrong, and the command that checks them", async () => {
  await open("invalid-files");
  expect(within(main()).queryByRole("group")).toBeNull();
  const text = main().textContent ?? "";
  expect(text).toContain("This blueprint can't be drawn");
  expect(text).toMatch(/The factory's files have \d+ errors?\./);
  expect(text).toMatch(/Errors\d/);
  for (const name of ["Validate again", "Open in editor"])
    expect(
      within(main())
        .getByRole("button", { name: new RegExp(`^${name} ?: not built yet$`) })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  expect(text).toContain("ofs validate .");
  expect(text).toContain("blueprint.transition.unknown-stage");
  expect(text).toContain("factory.yaml /blueprint/stages/review/to/0");
  expect(text).toContain("Warning");
});

test("warnings beside a blueprint that is drawn are a list of the panel", async () => {
  await open("problems");
  expect(panel().textContent).toContain("Problems1");
  expect(panel().textContent).toContain("roles.unmapped");
});

test("without where the tasks are, the boxes have no count and the panel says it cannot be read", async () => {
  await open("fields-absent");
  expect(node(/^Stage triage$/)).toBeTruthy();
  await tab("Tasks");
  await pass(60_000);
  expect(panel().textContent).toContain("Where the tasks are cannot be read.");
});

test("no task yet: every stage has none, and the panel says so", async () => {
  await open("no-tasks");
  expect(node(/^Stage triage, 0 tasks$/)).toBeTruthy();
  await tab("Tasks");
  expect(panel().textContent).toContain(
    "No task of this factory is under way.",
  );
});

test("loading and unavailable say so in the canvas's place", async () => {
  await open("loading");
  expect(within(main()).getByRole("status").textContent).toContain(
    "Loading the blueprint",
  );
  cleanup();
  // A server that does not answer at all is the frame's to say.
  await open("unavailable");
  await pass(60_000);
  expect(main().textContent).toContain(
    "The control room's server does not answer.",
  );
  cleanup();
  await open("cannot-be-read");
  await pass(60_000);
  expect(main().textContent).toContain(
    "The blueprint of this factory cannot be read.",
  );
  expect(main().textContent).toContain("ofs ui --next");
});

test("what is chosen is read from the address and written to it", () => {
  expect(chosenIn("/a/blueprint")).toBeUndefined();
  expect(chosenIn("/a/blueprint?at=gate%3Atriage%2Fscoping")).toBe(
    "gate:triage/scoping",
  );
  expect(addressOf("a", undefined)).toBe("/a/blueprint");
  expect(chosenIn(addressOf("a", "work:review:0"))).toBe("work:review:0");
});

test("the words for how many", () => {
  expect(plural(1, "stage")).toBe("1 stage");
  expect(plural(0, "stage")).toBe("0 stages");
  expect(tasksText(1)).toBe("1 task");
  expect(tasksText(999)).toBe("999 tasks");
  expect(tasksText(12_340)).toBe("12.3k tasks");
  expect(tasksText(250_000)).toBe("250k tasks");
});

const stage = (name: string) => NESTED.stages.find((one) => one.name === name);

test("a stage's icon follows its kind and name; a scope and an unknown name are neutral", () => {
  expect(lookOfStage(stage("triage"))).toEqual({
    icon: "triage",
    hue: "triage",
  });
  expect(lookOfStage(stage("security-check")).hue).toBe("security");
  expect(lookOfStage(stage("work"))).toEqual({
    icon: "blueprint",
    hue: "neutral",
  });
  expect(lookOfStage(stage("research")).hue).toBe("neutral");
  expect(lookOfStage(undefined).hue).toBe("neutral");
  const reviewing = madeUpStage("check", ["end"], {
    review: { maxDiffBytes: 1 },
  });
  expect(lookOfStage(reviewing).icon).toBe("review");
});

test("the drawing's parts: a count only once it is known, a mark where a task is, the scopes around what is chosen", () => {
  const drawn = layoutBlueprint(NESTED);
  const live = madeUpLive(NESTED);
  const before = diagramOf(NESTED, drawn, undefined, undefined);
  expect(before.nodes.every((one) => one.count === undefined)).toBe(true);
  expect(before.nodes.filter((one) => one.counted).length).toBe(6);
  const after = diagramOf(NESTED, drawn, live, "stage:spec");
  expect(after.nodes.find((one) => one.id === "stage:implement")?.mark).toBe(
    "run",
  );
  expect(after.nodes.find((one) => one.id === "stage:triage")?.mark).toBe(
    "warn",
  );
  expect(after.cards.map((card) => card.active)).toEqual([true]);
  expect(after.lines.filter((line) => line.fixed).length).toBe(1);
  // A chosen transition: its way is lit back through the gate to its stage, those boxes and the
  // card of its scope stay as they are, and everything else is fainter.
  const way = diagramOf(NESTED, drawn, live, "work:triage:0");
  expect(way.lines.filter((line) => line.lit).map((line) => line.id)).toEqual([
    "link:gate:triage/scoping",
    "work:triage:0",
  ]);
  expect(way.lines.every((line) => line.lit !== line.faded)).toBe(true);
  expect(
    way.nodes.filter((one) => one.faded !== true).map((one) => one.id),
  ).toEqual(["stage:triage", "gate:triage/scoping", "stage:spec"]);
  expect(way.cards.map((card) => [card.active, card.faded])).toEqual([
    [true, false],
  ]);
  // With no transition chosen nothing is fainter.
  expect(after.nodes.some((one) => one.faded)).toBe(false);
  expect(after.lines.some((line) => line.faded || line.lit)).toBe(false);
  expect(markOf("spec", live)).toBeUndefined();
  expect(markOf("implement", live)?.words).toBe("2 tasks here");
  expect(
    listed(NESTED, drawn).map((row) => `${row.depth} ${row.name}`),
  ).toEqual([
    "0 Start",
    "0 research",
    "0 work",
    "1 Start",
    "1 triage",
    "1 spec",
    "1 implement",
    "1 security-check",
    "1 review",
    "1 End",
    "0 End",
  ]);
});

test("what this machine lacks to run the factory is a list of the panel, each with what it concerns", async () => {
  await open("cannot-run");
  const text = panel().textContent ?? "";
  expect(text).toContain("To fix on this machine3");
  expect(text).toContain(
    "reviewA role this machine's config does not map. Used by reviewer",
  );
  expect(text).toContain(
    "codexNo adapter for it on this machine. Used by task-worker",
  );
  expect(text).toContain("acme/storefrontNo checkout of it on this machine");
  expect(text).toContain("ofs checkout add acme/storefront ~/code/storefront");
});

test("the keyboard meets the boxes in the order a task does, what a scope holds before the end", async () => {
  await open("overview");
  expect(
    [...drawing().querySelectorAll(".kit-diagram-node [data-id]")].map((one) =>
      one.getAttribute("data-id"),
    ),
  ).toEqual([
    "start:root",
    "stage:research",
    "start:work",
    "stage:triage",
    "gate:triage/scoping",
    "stage:spec",
    "stage:implement",
    "stage:security-check",
    "stage:review",
    "end:work",
    "end:root",
  ]);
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
