import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { STAGE_ICONS, STAGE_TINTS } from "../../../../src/app/stage-looks.ts";
import { Icon, type IconName } from "../../kit/icon.tsx";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { madeUpGate, madeUpStage } from "./layout/blueprints.ts";
import { ICON_OF, lookOfGate, lookOfStage, lookWords } from "./looks.ts";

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
}

const drawn = (name: IconName) =>
  /<path d="([^"]+)"/.exec(renderToStaticMarkup(<Icon name={name} />))?.[1];
const main = () => screen.getByRole("main");
const panel = () => within(main()).getByRole("complementary");
/** The box of a stage in the drawing: its hue, and the path of its icon. */
function box(stage: string) {
  const one = main().querySelector(`[data-id="stage:${stage}"]`);
  const whole = one?.closest("[data-hue]");
  return {
    hue: whole?.getAttribute("data-hue"),
    icon: whole?.querySelector(".kit-icon path")?.getAttribute("d"),
  };
}

test("the list of icons a factory may name: each is drawn by the kit, and no two the same", () => {
  expect(Object.keys(ICON_OF)).toEqual([...STAGE_ICONS]);
  const paths = STAGE_ICONS.map((name) => drawn(ICON_OF[name]));
  expect(paths.every((path) => path !== undefined && path !== "")).toBe(true);
  expect(new Set(paths).size).toBe(STAGE_ICONS.length);
  expect(STAGE_ICONS.length).toBeGreaterThanOrEqual(20);
});

test("each tint a factory may name is a hue of the box, of the tile and of a row", () => {
  const sheets = ["diagram.css", "inspector.css"].map((file) =>
    readFileSync(join("src", "kit", file), "utf8"),
  );
  for (const tint of STAGE_TINTS) {
    // Neutral is what a box, a tile and a row are without a hue.
    if (tint === "neutral") continue;
    const rules = [
      `.kit-diagram-node[data-hue="tile-${tint}"] .kit-icon {\n  color: var(--ofs-tile-${tint});`,
      `.kit-stage-tile[data-hue="tile-${tint}"] {\n  background: var(--ofs-tile-${tint}-wash);\n  color: var(--ofs-tile-${tint});`,
      `.kit-diagram-node[data-hue="tile-${tint}"] .kit-diagram-tile {\n  fill: var(--ofs-tile-${tint}-wash);`,
    ];
    const found = rules.filter((rule) => sheets.join("").includes(rule));
    expect(found.length, tint).toBe(3);
  }
});

test("what the file chose comes first, each key by itself; then the stage's kind and name; then the cube", () => {
  const plain = madeUpStage("research", ["end"]);
  expect(lookOfStage(plain)).toEqual({ icon: "stage", hue: "neutral" });
  expect(lookOfStage({ ...plain, icon: "trophy", tint: "rose" })).toEqual({
    icon: "benchmarks",
    hue: "tile-rose",
  });
  const triage = madeUpStage("triage", ["end"]);
  expect(lookOfStage({ ...triage, tint: "blue" })).toEqual({
    icon: "triage",
    hue: "tile-blue",
  });
  expect(lookOfStage({ ...triage, icon: "map" })).toEqual({
    icon: "map",
    hue: "triage",
  });
  expect(lookOfStage({ ...triage, tint: "neutral" }).hue).toBe("neutral");
  // A name this page does not know, from a newer server, is as none.
  expect(lookOfStage({ ...triage, icon: "rocket", tint: "mauve" })).toEqual({
    icon: "triage",
    hue: "triage",
  });
  const scope = madeUpStage("work", ["end"], { kind: "scope" });
  expect(lookOfStage({ ...scope, icon: "factory" }).icon).toBe("factory");
  expect(lookOfGate(madeUpGate("approve"))).toEqual({
    icon: "gate",
    hue: "gate",
  });
  expect(lookOfGate(madeUpGate("approve", { icon: "check" })).icon).toBe(
    "check",
  );
  expect(lookWords(plain).name).toBe("Not chosen");
  expect(lookWords({ ...plain, icon: "map", tint: "teal" })).toEqual({
    name: "map · teal",
    from: "Chosen in the factory's file",
  });
  expect(lookWords({ ...plain, tint: "teal" }).name).toBe("teal");
});

test("a factory's chosen icons: on the boxes, on the panel's tile, and as a row with a Change that is not built", async () => {
  await open("chosen-icons");
  expect(box("research")).toEqual({ hue: "tile-teal", icon: drawn("search") });
  expect(box("intake")).toEqual({ hue: "tile-sand", icon: drawn("inbox") });
  expect(box("proofread").hue).toBe("tile-rose");
  expect(box("hand-over")).toEqual({ hue: "neutral", icon: drawn("stage") });
  const tile = panel().querySelector(".kit-stage-tile");
  expect(tile?.getAttribute("data-hue")).toBe("tile-teal");
  expect(tile?.querySelector("path")?.getAttribute("d")).toBe(drawn("search"));
  const config = within(panel()).getByRole("tab", { name: "Config" });
  fireEvent.mouseDown(config);
  fireEvent.click(config);
  await pass();
  expect(panel().textContent).toContain("Iconsearch · teal");
  expect(panel().textContent).toContain("Chosen in the factory's file");
  const change = within(panel()).getByRole("button", { name: /^Change/ });
  expect(change.textContent).toBe("Change: the icon of research");
  expect(change.getAttribute("aria-disabled")).toBe("true");
});

test("an icon the control room does not have: the cube, the tint that was right, and the warning among the problems", async () => {
  await open("unknown-icon");
  expect(box("research")).toEqual({ hue: "tile-teal", icon: drawn("stage") });
  const text = panel().textContent ?? "";
  expect(text).toContain("Problems1");
  expect(text).toContain("x-ofs/unknown-icon");
  expect(text).toContain('x-ofs.ui.icon is "rocket"');
  expect(text).toContain(
    "factory.yaml /blueprint/stages/research/x-ofs/ui/icon",
  );
});
