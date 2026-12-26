/** What the Blueprint says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BENCH } from "./blueprint.bench.ts";
import {
  boxes,
  chosen,
  main,
  node,
  open,
  panel,
  pass,
  press,
  tab,
} from "./blueprint.testing.tsx";
import { addressOf, chosenIn } from "./blueprint.tsx";
import { madeUpGate, madeUpStage, NESTED } from "./layout/blueprints.ts";
import { lookOfStage } from "./looks.ts";
import { opensWords } from "./pane-parts.tsx";
import { FACTORY } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("every state of the workbench is one the page can open", () => {
  expect([...BENCH.keys()]).toEqual([
    "overview",
    "landing",
    "landing-stage",
    "groups",
    "stage",
    "scope",
    "gate",
    "decides",
    "end",
    "chosen-icons",
    "unknown-icon",
    "checkpoints",
    "three-stages",
    "twenty-stages",
    "forty-stages",
    "long-names",
    "no-tasks",
    "no-tasks-stage",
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
    "Extends ofs/core@^1 · 8 stages · 14 routes",
  );
  expect(
    node(/^Stage Triage, 1 waiting on a person, 1 way to skip ahead$/),
  ).toBeTruthy();
  expect(node(/^Stage Ship, .*a person decides$/)).toBeTruthy();
  expect(node(/^Scope Work$/)).toBeTruthy();
  // A gate is a part of its stage, and no box of its own.
  expect(boxes().some((one) => one.dataset["id"]?.startsWith("gate:"))).toBe(
    false,
  );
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
  // The lists of the panel: every stage with its tasks, and the gates by themselves.
  expect(panel().textContent).toContain("Stages8Path");
  expect(panel().textContent).toContain("Triage12 tasks");
  expect(panel().textContent).toContain(
    "Human gates3scopingafter Triage · opens when: The scope is not clear from the request.1 waiting",
  );
  expect(within(panel()).getByRole("tab", { name: "Tasks 6" })).toBeTruthy();
  expect(main().textContent).not.toMatch(/\bruns?\b/i);
});

test.each(["Permissions", "Reviewers"])(
  "%s, not built yet, says so to the keyboard, and a press does nothing",
  async (name) => {
    const server = await open("overview");
    const was = server.services.addresses.current();
    const off = within(panel()).getByRole("button", {
      name: `${name}: not built yet`,
    });
    act(() => off.focus());
    await pass();
    expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
    await press(off);
    expect(server.services.addresses.current()).toBe(was);
    expect(panel().getAttribute("aria-label")).toBe("About the blueprint");
  },
);

test("a stage is chosen by a press, is in the address, and Escape lets go of it", async () => {
  const server = await open("overview");
  await press(node(/^Stage Triage/));
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY}/blueprint?at=stage%3Atriage`,
  );
  expect(chosen()).toEqual(["stage:triage"]);
  expect(panel().getAttribute("aria-label")).toBe("About the stage Triage");
  expect(panel().textContent).toContain("Stage in Work · worker task-worker");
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

test("the end lists what comes to it", async () => {
  await open("landing");
  await press(node(/^End$/));
  expect(panel().getAttribute("aria-label")).toBe("About the end");
  expect(panel().textContent).toContain(
    "A task that arrives here is complete.",
  );
  expect(panel().textContent).toContain("LandThe change is on main.");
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
  // Its model by its name, and by its id on hover (AC1).
  expect(within(panel()).getByText("Sonnet 5.6").title).toBe(
    "claude-sonnet-5-6",
  );
  expect(panel().textContent).toContain("Goes on to2in priority order");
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
    "Human gate after Triage · opens when: The scope is not clear from the request.",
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
    within(panel()).getByRole("button", { name: "Triage › scoping" }),
  );
  expect(server.services.addresses.current()).toContain("stage%3Atriage");
});

test("a scope: who orchestrates it and what is in it; a row leads to the stage", async () => {
  await open("scope");
  expect(panel().textContent).toContain("Scope · orchestrated by task-worker");
  expect(panel().textContent).toContain("Nested stages5");
  await press(within(panel()).getByRole("button", { name: /^Implement/ }));
  expect(chosen()).toEqual(["stage:implement"]);
});

test("the panel closes and opens again, and choosing something opens it", async () => {
  await open("overview");
  await press(within(panel()).getByRole("button", { name: "Close the panel" }));
  expect(within(main()).queryByRole("complementary")).toBeNull();
  await press(within(main()).getByRole("button", { name: "Open the panel" }));
  expect(panel()).toBeTruthy();
  await press(within(panel()).getByRole("button", { name: "Close the panel" }));
  await press(node(/^Stage Review/));
  expect(panel().getAttribute("aria-label")).toBe("About the stage Review");
});

const scale = () =>
  within(main()).getByRole("status", { name: "Zoom" }).textContent;

test("the drawing is made larger and smaller by 10%, from 40% to 150%", async () => {
  await open("three-stages");
  expect(scale()).toBe("100%");
  await press(within(main()).getByRole("button", { name: "Zoom in" }));
  expect(scale()).toBe("110%");
  for (const [name, limit] of [
    ["Zoom in", "150%"],
    ["Zoom out", "40%"],
  ] as const) {
    const button = within(main()).getByRole("button", { name });
    while (!button.hasAttribute("disabled")) await press(button);
    expect(scale()).toBe(limit);
  }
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

test("without where the tasks are, the cards have no mark and the panel says it cannot be read", async () => {
  await open("fields-absent");
  expect(node(/^Stage Triage, 1 way to skip ahead$/)).toBeTruthy();
  await tab("Tasks");
  await pass(60_000);
  expect(panel().textContent).toContain("Where the tasks are cannot be read.");
});

test("no task yet: every stage has none, and the panel says so", async () => {
  await open("no-tasks");
  expect(node(/^Stage Triage, 1 way to skip ahead$/)).toBeTruthy();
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
    "The control room's server does not answer",
  );
  cleanup();
  await open("cannot-be-read");
  await pass(60_000);
  expect(main().textContent).toContain(
    "The blueprint of this factory cannot be read.",
  );
  expect(main().textContent).toContain("ofs ui");
  expect(main().textContent).not.toContain("ofs ui --");
});

test("what is chosen is read from the address and written to it", () => {
  expect(chosenIn("/a/blueprint")).toBeUndefined();
  expect(chosenIn("/a/blueprint?at=gate%3Atriage%2Fscoping")).toBe(
    "gate:triage/scoping",
  );
  expect(addressOf("a", undefined)).toBe("/a/blueprint");
  expect(chosenIn(addressOf("a", "work:review:0"))).toBe("work:review:0");
});

test("a gate only the agent asks for says so", () => {
  const gate = madeUpGate("blocked", { opens: "requested" });
  expect(opensWords(gate)).toBe("opens only when the agent asks");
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
