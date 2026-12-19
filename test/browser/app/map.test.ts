/**
 * The factory map of the new page in a real browser: the blueprint drawn as a graph (flat and
 * nested), a stage opened with the keyboard only, the live counts, a review stage's candidates,
 * zoom and fit, the ways to reach it, a factory this machine cannot run, and one that does not
 * load. Ported from "the factory map" of `../ui.test.ts`.
 */
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { watchedPage, type Setup } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";
import {
  WAIT,
  drawing,
  factoryId,
  ownHome,
  sidewaysScroll,
  stageBox,
  tabUntil,
  taskId,
  type FactoryRole,
} from "./support-factory.js";

let s: Setup;
const f = (role: FactoryRole) => factoryId(s, role);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

async function drawsTheGraph(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/factory/${f("storefront")}`, "Factory map");
    const graph = drawing(w.page, "storefront");
    // One box per stage, each a button, plus start and end.
    await expect.poll(() => graph.getByRole("button").count(), WAIT).toBe(3);
    for (const stage of ["plan", "implement", "report"])
      expect(await stageBox(graph, stage).count(), stage).toBe(1);
    expect(await graph.locator('[data-kind="start"]').count()).toBe(1);
    expect(await graph.locator('[data-kind="end"]').count()).toBe(1);
    // The transition conditions are drawn as text on the graph.
    const text = (await graph.textContent()) ?? "";
    expect(text).toContain("A person approved the change.");
    expect(text).toContain("fixture-model");
    expect(text).toContain("implementer");
    // The loop implement -> plan is drawn as a back edge, and it is the only one here.
    expect(
      await graph.locator('[data-slot="map-edge"][data-back="true"]').count(),
    ).toBe(1);
    // The drawing is laid out: no two boxes sit at the same place.
    const places: string[] = [];
    for (const box of await graph.getByRole("button").all()) {
      const rect = box.locator("rect").first();
      places.push(
        `${await rect.getAttribute("x")},${await rect.getAttribute("y")}`,
      );
    }
    expect(new Set(places).size).toBe(3);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function nestedScopes(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(
      s,
      w,
      `#/factory/${f("release")}`,
      "Triage, a nested build scope",
    );
    const graph = drawing(w.page, "release-train");
    await stageBox(graph, "build").waitFor();
    const text = await mainText(w);
    // A scope stage is a container holding the stages of its scope.
    expect(await stageBox(graph, "build").getAttribute("data-kind")).toBe(
      "scope",
    );
    for (const stage of [
      "triage",
      "clarify",
      "build",
      "compile",
      "verify",
      "release",
      "announce",
      "answer",
    ])
      expect(await stageBox(graph, stage).count(), stage).toBe(1);
    expect((await graph.textContent()) ?? "").toContain("max 3 visits");
    // The worker list, what came from `extends`, and the readiness of this machine.
    expect(text).toContain("warp/core/triage@^1");
    expect(text).toContain("path:../../components");
    expect(text).toContain("warp/core/triage@1.0.0");
    expect(text).toContain("This machine can run this factory");
    expect(text).toMatch(/codex/); // the reviewer role, mapped by the machine config
    expect(text).toContain("runs scope build, compile");
    // A gate a command opens says so, in the list under the graph.
    expect(text).toContain("gate cut: opens when a command exits 0");
    // A rule the factory adds is shown as the factory's, beside the runtime's own.
    await stageBox(graph, "compile").click();
    const panel = w.page.locator("#map-stage");
    await panel.getByRole("heading", { name: "compile" }).waitFor();
    const rules = panel.locator('[data-slot="map-rule-list"] > li');
    await rules.first().waitFor();
    const added = rules.filter({
      hasText: "publishing a package is a person’s decision",
    });
    expect(await added.count()).toBe(1);
    expect((await added.textContent()) ?? "").toContain("the factory");
    expect(
      await rules.filter({ hasText: "the runtime" }).count(),
    ).toBeGreaterThan(0);
    // The list under the graph names every stage and every transition.
    expect(text).toContain("Stages and transitions as a list");
    expect(text).toContain(
      "goes to compile when A criterion failed and nobody waived it.",
    );
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function stageByKeyboard(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/factory/${f("storefront")}`, "Factory map");
    const graph = drawing(w.page, "storefront");
    const box = stageBox(graph, "implement");
    await box.waitFor();
    const stroke = () =>
      box
        .locator("rect")
        .first()
        .evaluate((r) => {
          const style = r.ownerDocument.defaultView.getComputedStyle(r);
          return `${style.stroke} ${style.strokeWidth}`;
        });
    const before = await stroke();
    const found = await tabUntil(
      w.page,
      "(a.getAttribute('aria-label') || '').includes('stage implement,')",
      60,
    );
    expect(found, "the implement stage is reachable with Tab").toBe(true);
    // The box draws no outline of its own: its frame changes instead, so focus is seen.
    expect(await stroke()).not.toBe(before);
    await w.page.keyboard.press("Enter");
    const panel = w.page.locator("#map-stage");
    await panel.getByRole("heading", { name: "implement" }).waitFor();
    // The keyboard went to the definition.
    expect(
      await w.page.evaluate<string | null>("document.activeElement.id"),
    ).toBe("map-stage");
    const text = (await panel.textContent()) ?? "";
    expect(text).toContain("Make the change and write change.txt.");
    expect(text).toContain("test -f change.txt");
    expect(text).toContain("Ship this change to the storefront?");
    expect(text).toContain("always opens");
    expect(text).toContain("child");
    // The permission policy its agent runs under, rule by rule, not a description of one.
    expect(text).toContain("deny by default");
    // The rules are there without a click; the disclosure only lets a person fold them away.
    const rules = panel.locator('[data-slot="map-rule-list"] > li');
    await rules.first().waitFor({ state: "visible" });
    const ruleText =
      (await panel.locator('[data-slot="map-rule-list"]').textContent()) ?? "";
    expect(ruleText).toContain("read inside the workspace");
    expect(ruleText).toContain("pushing is the runtime’s job, not the agent’s");
    expect(ruleText).toContain("\\bsudo\\b");
    expect(await rules.count()).toBeGreaterThanOrEqual(8);
    expect(
      await rules
        .filter({
          has: w.page.locator('[data-slot="map-rule-action"]', {
            hasText: /^deny$/,
          }),
        })
        .count(),
    ).toBeGreaterThanOrEqual(4);
    // Its recent visits link to the tasks that made them.
    const visits = panel
      .locator('[data-slot="map-stage-part"]', { hasText: "Recent visits" })
      .getByRole("listitem")
      .filter({ hasText: /visit \d+ · / })
      .getByRole("link");
    await expect.poll(() => visits.count(), WAIT).toBeGreaterThan(0);
    expect(await visits.first().getAttribute("href")).toMatch(/^#\/task\/t-/);
    // The selection is in the address, so the stage can be linked to.
    expect(w.page.url()).toContain("?stage=implement");
    // Closing gives the keyboard back to the box the stage was opened from.
    await panel.getByRole("button", { name: "Close" }).click();
    await expect.poll(() => panel.count(), WAIT).toBe(0);
    await expect
      .poll(
        () =>
          w.page.evaluate<string | null>(
            "document.activeElement && document.activeElement.getAttribute('aria-label')",
          ),
        WAIT,
      )
      .toContain("stage implement,");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function liveCounts(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/factory/${f("storefront")}`, "Where the tasks are");
    const graph = drawing(w.page, "storefront");
    // Two tasks sit at `implement` (one running, one at its gate); none at `plan`.
    const counts = graph.locator('[data-slot="map-count"]');
    await expect.poll(() => counts.count(), WAIT).toBe(1);
    expect(await counts.getAttribute("data-stage")).toBe("implement");
    expect(await counts.textContent()).toBe("2");
    expect(
      await stageBox(graph, "implement").getAttribute("aria-label"),
    ).toContain("2 tasks here now");
    expect(
      await stageBox(graph, "plan").getAttribute("aria-label"),
    ).not.toContain("here now");
    const side =
      (await w.page
        .getByRole("complementary", { name: "About this factory" })
        .textContent()) ?? "";
    expect(side).toContain(taskId(s, "waiting"));
    expect(side).toContain(taskId(s, "running"));
    expect(side).not.toContain(taskId(s, "completed"));
    // The count beside the panel's heading says what it counts.
    const heading = w.page.getByRole("heading", {
      name: /^Where the tasks are/,
    });
    expect(
      await heading.locator('[data-slot="count-what"]').textContent(),
    ).toBe("2 unfinished tasks of this factory");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function reviewStage(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/factory/${f("docs")}?stage=review`, "Who reviews");
    const panel = w.page.locator("#map-stage");
    const text = (await panel.textContent()) ?? "";
    // Not "runs on codex / fixture-reviewer": the policy picks one of the candidates per task.
    expect(text).toContain(
      "the reviewer the review policy chooses for each task",
    );
    expect(text).toContain(
      "The reviewer is chosen for each task by the review policy",
    );
    expect(text).toContain("(role reviewer)");
    expect(
      await panel
        .locator('[data-slot="reviewer-candidates"]')
        .first()
        .getByRole("listitem")
        .allTextContents(),
    ).toEqual([
      "codex · fixture-reviewer family openai",
      "claude-code · fixture-second-reviewer family anthropic",
    ]);
    // The box in the graph and the list under it say the same.
    const graph = drawing(w.page, "docs-site");
    expect(
      await stageBox(graph, "review").getAttribute("aria-label"),
    ).toContain("the review policy chooses the reviewer for each task");
    // The drawn line is cut to the width of the box, so only its start is asserted here; the
    // whole of it is in the box's name and in the list under the graph.
    expect((await graph.textContent()) ?? "").toContain("reviewer chosen per");
    expect(
      (await w.page.locator('[data-slot="map-list"]').textContent()) ?? "",
    ).toContain("on the reviewer the review policy chooses per task");
    // The workers list says it too, instead of naming the first mapping as the model.
    const worker =
      (await w.page
        .getByRole("region", { name: /^Workers/ })
        .getByRole("listitem")
        .filter({ hasText: "role reviewer" })
        .first()
        .textContent()) ?? "";
    expect(worker).toContain(
      "The reviewer is chosen for each task by the review policy",
    );
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function zoomAndFit(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/factory/${f("release")}`, "Factory map");
    const graph = drawing(w.page, "release-train");
    await graph.waitFor();
    const width = async () =>
      Number((await graph.getAttribute("width")) ?? "0");
    const canvas = await w.page
      .getByRole("region", { name: "Blueprint of release-train" })
      .evaluate((el) => el.clientWidth);
    // It opens fitted: this blueprint is wider than the window, so it is shrunk to it.
    await expect.poll(width, WAIT).toBeLessThanOrEqual(canvas);
    const zoom = w.page.getByRole("group", { name: "Zoom" });
    await zoom.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(width, WAIT).toBeGreaterThan(canvas);
    const bigger = await width();
    await zoom.getByRole("button", { name: "Zoom out" }).click();
    await expect.poll(width, WAIT).toBeLessThan(bigger);
    await zoom
      .getByRole("button", { name: "Fit the graph to the window" })
      .click();
    await expect.poll(width, WAIT).toBeLessThanOrEqual(canvas);
    expect(await zoom.getByRole("status").textContent()).toMatch(/^\d+%$/);
    // The page itself never scrolls sideways, however large the blueprint.
    expect(await sidewaysScroll(w.page)).toBeLessThanOrEqual(1);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function reachedFromNavigation(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/", "Needs you");
    await w.page.getByRole("link", { name: "Map of docs-site" }).click();
    await w.page.getByRole("heading", { name: "Factory map" }).waitFor();
    const picker = w.page.getByRole("combobox", { name: "Factory" });
    await expect.poll(() => picker.inputValue(), WAIT).toBe(f("docs"));
    const nav = w.page.getByRole("navigation", { name: "Views" });
    const map = nav.getByRole("link", { name: "Map" });
    expect(await map.getAttribute("aria-current")).toBe("page");
    // The picker moves to another factory.
    await picker.selectOption(f("release"));
    await w.page.getByRole("heading", { name: "release-train" }).waitFor();
    expect(w.page.url()).toContain(`#/factory/${f("release")}`);
    // The Map link means the first registered factory, from whichever factory it is clicked.
    await map.click();
    await w.page.getByRole("heading", { name: "storefront" }).waitFor();
    await expect.poll(() => picker.inputValue(), WAIT).toBe(f("storefront"));
    await expect
      .poll(() => w.page.url(), WAIT)
      .toContain(`#/factory/${f("storefront")}`);
    // Clicking it again, already on the first factory, closes the open stage and keeps the graph.
    const graph = drawing(w.page, "storefront");
    await stageBox(graph, "plan").click();
    await expect.poll(() => w.page.url(), WAIT).toContain("?stage=plan");
    await w.page.locator("#map-stage").waitFor();
    const svg = await graph.getAttribute("width");
    await map.click();
    // The view rewrites the address once it has read the route, so this waits for it to react.
    await expect
      .poll(() => w.page.url(), WAIT)
      .toBe(`${s.base}/#/factory/${f("storefront")}`);
    await expect.poll(() => w.page.locator("#map-stage").count(), WAIT).toBe(0);
    expect(await picker.inputValue()).toBe(f("storefront"));
    expect(await graph.getAttribute("width")).toBe(svg);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function checkoutGone(): Promise<void> {
  const w = await watchedPage(s);
  const checkout = join(s.dir, "repos", "platform");
  const away = `${checkout}.away`;
  renameSync(checkout, away);
  try {
    await open(s, w, `#/factory/${f("release")}`, "cannot run this factory");
    const side =
      (await w.page
        .getByRole("complementary", { name: "About this factory" })
        .textContent()) ?? "";
    expect(side).toContain("The checkout of example-org/platform is gone");
    expect(side).toContain("ofs checkout example-org/platform <directory>");
    expect(
      await w.page
        .getByRole("heading", {
          name: "This machine cannot run this factory yet",
        })
        .count(),
    ).toBe(1);
    expect(
      await w.page
        .getByRole("heading", { name: "This machine can run this factory" })
        .count(),
    ).toBe(0);
    // The files are fine, so the blueprint is still drawn.
    expect(
      await stageBox(drawing(w.page, "release-train"), "compile").count(),
    ).toBe(1);
    await expectClean(w);
  } finally {
    renameSync(away, checkout);
    await w.context.close();
  }
}

async function doesNotLoad(): Promise<void> {
  let id = "";
  const own = await ownHome(s, {
    before: (home) => {
      const entry = home.registered().find((e) => e.name === "release-train");
      if (!entry) throw new Error("release-train");
      id = entry.id;
      writeFileSync(
        join(entry.path, "factory.yaml"),
        'schemaVersion: "0.2.0"\nname: release-train\nblueprint:\n  worker: nobody\n  start:\n    to: nowhere\n',
      );
    },
  });
  const w = await watchedPage(own);
  try {
    await open(own, w, `#/factory/${id}`, "does not load");
    const text = await mainText(w);
    expect(text).toContain("ofs validate");
    expect(text).toMatch(/blueprint|worker/);
    expect(
      await w.page.getByRole("group", { name: /^Blueprint of / }).count(),
    ).toBe(0);
    expect(
      await w.page.locator('[data-slot="map-diagnostic"]').count(),
    ).toBeGreaterThan(0);
    await expectClean(w);
  } finally {
    await w.context.close();
    await own.close();
  }
}

describe("the factory map", () => {
  it(
    "draws the blueprint as a graph: a box per stage, the transitions with their conditions, loops as back edges",
    drawsTheGraph,
  );
  it(
    "shows nested scopes, visit limits, the gate a command opens, what `extends` resolved to, and the workers",
    nestedScopes,
  );
  it(
    "opens a stage with the keyboard only and shows its definition and recent visits",
    stageByKeyboard,
  );
  it(
    "shows where the tasks are now, with a count on each stage, and follows the event stream",
    liveCounts,
  );
  it(
    "a review stage says the review policy chooses the reviewer per task, with its candidates in order",
    reviewStage,
  );
  it(
    "zooms and fits, and the graph scrolls instead of stretching the page",
    zoomAndFit,
  );
  it(
    "is reached from the navigation and from each factory card of the overview",
    reachedFromNavigation,
  );
  it(
    "says this machine cannot run the factory when a mapped checkout is gone, and still draws the graph",
    checkoutGone,
  );
  it(
    "shows the diagnostics instead of a graph when the factory does not load, never a blank page",
    doesNotLoad,
    120_000,
  );
});
