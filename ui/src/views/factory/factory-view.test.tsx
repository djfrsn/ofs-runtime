import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { single } from "./layout/test-blueprints.ts";
import { FactoryView } from "./factory-view.tsx";
import { answers, liveResponse, mapResponse } from "./test-data.ts";
import { gateOpening } from "./words.ts";
import { stamp } from "../../format.ts";

function show(hash: string, table: Map<string, FakeAnswer> = answers()) {
  window.history.replaceState(null, "", hash);
  const fake = fakeServices(table);
  const view = render(
    <ServicesProvider services={fake.services}>
      <FactoryView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  const again = (next: string) => {
    window.history.replaceState(null, "", next);
    view.rerender(
      <ServicesProvider services={fake.services}>
        <FactoryView route={parseRoute(next)} />
      </ServicesProvider>,
    );
  };
  return { ...fake, view, again };
}

/** The box of a stage in the diagram (the list under it has buttons with the bare name). */
function box(drawn: string) {
  return screen.getByRole("button", {
    name: new RegExp(`^${drawn} .*Opens its definition\\.`),
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "#/");
});

afterEach(() => {
  window.history.replaceState(null, "", "#/");
});

test("draws a named, focusable box per stage, start and end, and the same blueprint as a list", async () => {
  const { view } = show("#/factory/f-1");
  await screen.findByRole("group", {
    name: /^Blueprint of storefront: 4 stages/,
  });
  const nodes = view.container.querySelectorAll("[data-slot=map-node]");
  expect([...nodes].map((n) => n.getAttribute("data-stage"))).toEqual([
    "plan",
    "build",
    "check",
    "report",
  ]);
  for (const node of nodes) {
    expect(node.getAttribute("tabindex")).toBe("0");
    expect(node.getAttribute("role")).toBe("button");
    expect(node.getAttribute("aria-label")).toMatch(/Opens its definition\.$/);
  }
  expect(
    [...view.container.querySelectorAll("[data-slot=map-term]")].map((t) =>
      t.getAttribute("data-kind"),
    ),
  ).toEqual(["start", "end"]);
  expect(
    view.container.querySelectorAll("[data-slot=map-edge][data-back]"),
  ).toHaveLength(1);
  // The box's name starts with what it shows and says every transition in full.
  expect(box("Check the work").getAttribute("aria-label")).toContain(
    "goes to build when The check failed and the work goes back.; goes to report when Every check passed.",
  );
  expect(box("Check the work").getAttribute("aria-label")).toContain(
    "the review policy chooses the reviewer for each task",
  );
  // The list under the diagram holds every stage and every transition.
  const list = view.container.querySelector<HTMLElement>(
    "[data-slot=map-list]",
  );
  if (list === null) throw new Error("no list");
  const text = list.textContent;
  expect(text).toContain("Stages and transitions as a list (4 stages)");
  expect(text).toContain(
    "The blueprint starts at plan when The request needs a change., report",
  );
  for (const stage of ["plan", "build", "check (Check the work)", "report"])
    expect(within(list).getByRole("button", { name: stage })).toBeTruthy();
  expect(text).toContain(
    "goes to build when The check failed and the work goes back.",
  );
  expect(text).toContain("goes to end always");
  expect(text).toContain("gate ship: always opens");
  expect(text).toContain("gate name: opens when a command exits 0");
  expect(text).toContain("on the reviewer the review policy chooses per task");
  expect(text).toContain("child");
  expect(text).toContain("fresh session");
});

test("the live layer counts the tasks at each stage, in the box's name and beside the list", async () => {
  const { view } = show("#/factory/f-1");
  await screen.findByText("Fix rounding");
  expect(box("build").getAttribute("aria-label")).toMatch(
    /2 tasks here now\.$/,
  );
  expect(box("plan").getAttribute("aria-label")).not.toContain("here now");
  const count = view.container.querySelector(
    '[data-slot=map-count][data-stage="build"]',
  );
  expect(count?.textContent).toBe("2");
  const live = screen.getByRole("region", { name: /Where the tasks are/ });
  expect(
    within(live).getByText("2 unfinished tasks of this factory"),
  ).toBeTruthy();
  expect(within(live).getByText("1h 00m in status")).toBeTruthy();
  expect(
    within(live).getByRole("link", { name: "t-1" }).getAttribute("href"),
  ).toBe("#/task/t-1");
});

test("?stage= opens a stage: its definition, gates with their permitted answers, and its numbers", async () => {
  show("#/factory/f-1?stage=build");
  const panel = await screen.findByRole("region", { name: "build" });
  const p = within(panel);
  expect(p.getByText("npm test")).toBeTruthy();
  expect(p.getByText("600s")).toBeTruthy();
  expect(p.getByText("Gates (3)")).toBeTruthy();
  expect(p.getByText("approve")).toBeTruthy();
  expect(p.getByText("reject")).toBeTruthy();
  expect(p.getByText("Free text: a short name")).toBeTruthy();
  expect(p.getByText("opens when a command exits 0")).toBeTruthy();
  expect(p.getByText("test -f need-name")).toBeTruthy();
  expect(
    p.getByText("opens when the scope worker decides the condition holds"),
  ).toBeTruthy();
  expect(p.getByText("The worker is unsure.")).toBeTruthy();
  expect(p.getByText("child — a run of its own")).toBeTruthy();
  expect(p.getByText("at most 5 visits, 3 attempts per visit")).toBeTruthy();
  expect(
    p.getByRole("group", { name: "Prompt" }).getAttribute("tabindex"),
  ).toBe("0");
  expect(p.getByText("deny by default")).toBeTruthy();
  await p.findByText("2 tasks here now · 5 entries in the log");
  await p.findByText("visit 2 · 1d 0h ago");
  expect(p.getAllByText("here now")).toHaveLength(2);
  expect(p.getByRole("link", { name: "t-9" }).getAttribute("href")).toBe(
    "#/task/t-9",
  );
  expect(box("build").getAttribute("data-selected")).toBe("true");
});

test("opening a stage with the keyboard writes the address and moves focus; closing clears both back", async () => {
  show("#/factory/f-1");
  await screen.findByText("Fix rounding");
  const build = box("build");
  build.focus();
  fireEvent.keyDown(build, { key: "Enter" });
  const panel = await screen.findByRole("region", { name: "build" });
  expect(window.location.hash).toBe("#/factory/f-1?stage=build");
  expect(document.activeElement).toBe(panel);
  // Activating the open stage's box again takes the keyboard back to its definition.
  build.focus();
  fireEvent.click(build);
  expect(document.activeElement).toBe(panel);
  fireEvent.keyDown(box("plan"), { key: "x" });
  expect(window.location.hash).toBe("#/factory/f-1?stage=build");
  fireEvent.keyDown(box("plan"), { key: " " });
  await screen.findByRole("region", { name: "plan" });
  expect(window.location.hash).toBe("#/factory/f-1?stage=plan");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(window.location.hash).toBe("#/factory/f-1"));
  expect(screen.queryByRole("region", { name: "plan" })).toBeNull();
  expect(document.activeElement).toBe(box("plan"));
  // The list under the diagram opens the same panel.
  fireEvent.click(screen.getByRole("button", { name: "report" }));
  await screen.findByRole("region", { name: "report" });
  expect(screen.getByText("No check runs after this stage.")).toBeTruthy();
  expect(screen.getByText("No gate on this stage.")).toBeTruthy();
  await screen.findByText("Nothing in the log for this stage.");
  expect(screen.getByText("No task has entered this stage yet.")).toBeTruthy();
});

test("a review stage names who reviews: the candidates in order, never one model", async () => {
  show("#/factory/f-1?stage=check");
  const panel = await screen.findByRole("region", {
    name: "check (Check the work)",
  });
  const p = within(panel);
  expect(
    p.getByText(/the reviewer the review policy chooses for each task/),
  ).toBeTruthy();
  expect(p.getByText("(role reviewer)")).toBeTruthy();
  expect(
    [...panel.querySelectorAll("[data-slot=reviewer-candidates] li")].map(
      (li) => li.textContent,
    ),
  ).toEqual([
    "codex · gpt-x family openai",
    "claude-code · opus · high family anthropic",
  ]);
  expect(p.getByText(/a fresh conversation on every visit/)).toBeTruthy();
});

test("a person who left for another view before the map loaded keeps the address they went to", async () => {
  const fake = fakeServices(answers());
  render(
    <ServicesProvider services={fake.services}>
      <FactoryView route={parseRoute("#/factory")} />
    </ServicesProvider>,
  );
  // The address moved on while the map was still loading; the view has not been told yet.
  window.history.replaceState(null, "", "#/numbers");
  await screen.findByRole("group", { name: /^Blueprint of storefront/ });
  expect(window.location.hash).toBe("#/numbers");
});

test("#/factory is the first factory: its address is written, and Map again closes the stage and keeps the diagram", async () => {
  const { again, fetcher } = show("#/factory");
  await screen.findByRole("group", { name: /^Blueprint of storefront/ });
  await waitFor(() => expect(window.location.hash).toBe("#/factory/f-1"));
  again("#/factory/f-1?stage=plan");
  await screen.findByRole("region", { name: "plan" });
  const svg = document.querySelector("[data-slot=map-svg]");
  again("#/factory");
  await waitFor(() => expect(window.location.hash).toBe("#/factory/f-1"));
  expect(screen.queryByRole("region", { name: "plan" })).toBeNull();
  expect(document.querySelector("[data-slot=map-svg]")).toBe(svg);
  expect(screen.queryByText("Loading the map…")).toBeNull();
  expect(fetcher.asked).toContain("/api/factory");
});

test("the picker moves to another factory's map", async () => {
  show("#/factory/f-1");
  const picker = await screen.findByRole<HTMLSelectElement>("combobox", {
    name: "Factory",
  });
  expect(picker.value).toBe("f-1");
  fireEvent.change(picker, { target: { value: "f-2" } });
  expect(window.location.hash).toBe("#/factory/f-2");
});

test("a new event reloads the map and keeps the open stage, its focus and a folded disclosure", async () => {
  const table = answers();
  const { source, fetcher } = show("#/factory/f-1?stage=build", table);
  const panel = await screen.findByRole("region", { name: "build" });
  const rules = panel.querySelector("details");
  if (rules === null) throw new Error("no rules");
  expect(rules.open).toBe(true);
  rules.open = false;
  fireEvent(rules, new Event("toggle"));
  const prompt = within(panel).getByRole("group", { name: "Prompt" });
  prompt.focus();
  table.set("/api/factory/f-1/live", json(liveResponse({ positions: [] })));
  const asked = fetcher.asked.length;
  act(() => source.connection().onFactories());
  // The live layer and the stage's visits reload; the blueprint, drawn once, does not.
  await waitFor(() => expect(fetcher.asked.length).toBeGreaterThan(asked + 1));
  await screen.findByText("0 unfinished tasks of this factory");
  expect(screen.getByRole("region", { name: "build" })).toBe(panel);
  expect(document.activeElement).toBe(prompt);
  expect(rules.open).toBe(false);
  expect(window.location.hash).toBe("#/factory/f-1?stage=build");
});

test("text from the log that holds markup is shown as text", async () => {
  const { view } = show("#/factory/f-1?stage=build");
  await screen.findAllByText("Add a <b>gift</b> message");
  expect(screen.getByText("Changes to the <i>shop</i>.")).toBeTruthy();
  expect(screen.getByText("Ship this <b>change</b>?")).toBeTruthy();
  expect(screen.getByText("Build it. <script>alert(1)</script>")).toBeTruthy();
  for (const tag of ["script", "b", "i"])
    expect(view.container.querySelector(tag)).toBeNull();
});

test("zoom shrinks, enlarges and fits the drawing, and says the scale", async () => {
  show("#/factory/f-1");
  const svg = await screen.findByRole("group", { name: /^Blueprint of/ });
  const width = () => Number(svg.getAttribute("width"));
  const full = width();
  expect(screen.getByRole("status").textContent).toBe("100%");
  fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(width()).toBeLessThan(full);
  expect(screen.getByRole("status").textContent).toBe("80%");
  for (let i = 0; i < 9; i += 1)
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByRole("status").textContent).toBe("150%");
  fireEvent.click(
    screen.getByRole("button", { name: "Fit the graph to the window" }),
  );
  expect(width()).toBe(full);
});

test("a press on zoom at the moment the drawing appears is kept", async () => {
  // The first fit used to run after the drawing was shown, so it undid a press made before it.
  const seen = new MutationObserver(() => {
    const out = screen.queryByRole("button", { name: "Zoom out" });
    if (out === null) return;
    seen.disconnect();
    out.click();
  });
  seen.observe(document.body, { childList: true, subtree: true });
  show("#/factory/f-1");
  await screen.findByText("Fix rounding");
  expect(screen.getByRole("status").textContent).toBe("80%");
});

test("a factory with one stage", async () => {
  const map = mapResponse({ blueprint: single() });
  show("#/factory/f-1", answers(map));
  await screen.findByRole("group", { name: /: 1 stage\./ });
  expect(box("only")).toBeTruthy();
  expect(screen.getByText("The blueprint starts at")).toBeTruthy();
});

test("a factory that no longer loads shows its diagnostics and the command, and no diagram", async () => {
  const map = mapResponse({
    diagnostics: [
      {
        code: "schema/required",
        severity: "error",
        message: "blueprint is missing",
        file: "factory.yaml",
        pointer: "/blueprint",
      },
      { code: "roles/partial", severity: "warning", message: "a warning" },
    ],
  });
  delete map.blueprint;
  const { view } = show("#/factory/f-1", answers(map));
  await screen.findByText(/does not load or does not validate/);
  expect(screen.getByText("ofs validate <path-to-factory>")).toBeTruthy();
  expect(view.container.querySelector("svg[data-slot=map-svg]")).toBeNull();
  expect(screen.getAllByText("factory.yaml/blueprint")).toHaveLength(2);
  expect(screen.getByText("1 error")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Zoom/ })).toBeNull();
  const empty = mapResponse({ diagnostics: [] });
  delete empty.blueprint;
  view.unmount();
  show("#/factory/f-1", answers(empty));
  await screen.findByText(
    "Validation reported nothing: the factory has no blueprint.",
  );
});

test("no factory registered says how to register one", async () => {
  const none = mapResponse({ factories: [] });
  show("#/factory", new Map([["/api/factory", json(none)]]));
  await screen.findByText("No factory is registered on this machine");
  expect(screen.getByText("ofs register <path-to-factory>")).toBeTruthy();
  expect(screen.queryByLabelText("Factory")).toBeNull();
});

test("a factory that is not registered, or a live layer that fails, says why", async () => {
  show("#/factory/gone");
  expect(screen.getByText("Loading the map…")).toBeTruthy();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The map could not be loaded");
  expect(alert.textContent).toContain("no route /api/factory/gone");
});

test("a live layer that fails says so; visits that fail say nothing is in the log", async () => {
  const table = answers();
  table.set("/api/factory/f-1/live", json({ error: "store locked" }, 500));
  table.set("/api/factory/f-1/live?stage=build", json({ error: "x" }, 500));
  show("#/factory/f-1?stage=build", table);
  await screen.findByText(
    /Where the tasks are could not be loaded: store locked/,
  );
  await screen.findByText("Nothing in the log for this stage.");
  expect(screen.getByText("No task has entered this stage yet.")).toBeTruthy();
  // A count that could not be loaded is not shown as zero.
  expect(screen.queryByText(/unfinished task/)).toBeNull();
});

test("a gate only the agent asks for says so", () => {
  const gate = { name: "blocked", prompt: "", outputs: "" };
  expect(gateOpening({ ...gate, opens: "requested" })).toBe(
    "opens only when the agent asks",
  );
});

test("a visit's time is in its tooltip as a local date and time", async () => {
  show("#/factory/f-1?stage=build");
  const when = await screen.findByText("visit 2 · 1d 0h ago");
  expect(when.getAttribute("title")).toMatch(/^2026-03-0[78] \d\d:\d\d:\d\d$/);
  expect(stamp("not a time")).toBe("not a time");
});
