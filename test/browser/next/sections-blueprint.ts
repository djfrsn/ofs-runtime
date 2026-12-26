/**
 * What the workbench must draw of the Blueprint and of the kit parts it brought: in a file
 * of its own, which `sections.ts` finds. Written out here and not read from the app.
 */
import type { DrawnSection } from "./sections.js";

const touched = (of: string) =>
  ["rest", "hover", "focus-visible", "pressed"].map((how) => `${of}, ${how}`);

/** The diagram and the panel beside it, as components. */
const BLUEPRINT_KIT = [
  {
    id: "diagram",
    surfaces: ["canvas"],
    states: [
      ...touched("drawing"),
      "a stage chosen, and one of its ways pointed at",
      "a scope chosen",
      "a scope closed",
      "checkpoints at stages and at a scope",
      "a name in several lines",
      "a group open, one closed, and the label of a stage outside",
    ],
  },
  {
    id: "inspector",
    surfaces: ["card", "canvas"],
    states: [
      "panel",
      "panel of what is inside another",
      "panel, long text",
      ...touched("rows"),
      ...touched("list"),
      "list, not built yet",
      "tiles",
      "tiles, in a tint a factory chose",
      "the icon, as a field",
      "the icon, as a field, long text",
      "findings",
      "written text, and its source",
      "paper on the canvas",
      "rows with what is there now",
      "cards of the panel",
      "the ways of a stage, and what a person can answer",
      "a notice on the canvas",
    ],
  },
];

/** The page, its states as links. */
const BLUEPRINT_PAGE = {
  id: "blueprint",
  surfaces: ["window"],
  states: [
    "A blueprint with a scope",
    "A factory that lands its own work",
    "A stage with routes back chosen",
    "A factory whose file names groups",
    "A stage chosen",
    "A scope chosen",
    "A gate chosen",
    "A stage where a person decides chosen",
    "The end chosen",
    "Icons and tints the factory chose",
    "An icon the control room does not have",
    "A blueprint with checkpoints",
    "Three stages",
    "Twenty stages",
    "Forty stages",
    "Long names",
    "No task yet",
    "A stage no task has come to",
    "A server that does not say where the tasks are",
    "Files with warnings",
    "Files that do not validate",
    "A blueprint that cannot be read",
    "A factory this machine cannot run",
    "A stage with a long name chosen",
    "Loading",
    "Unavailable",
  ],
};

export const SECTIONS: DrawnSection[] = [...BLUEPRINT_KIT, BLUEPRINT_PAGE];
