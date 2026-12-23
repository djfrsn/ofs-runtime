/**
 * What the workbench must draw of the Settings page and of the kit parts made for it.
 * `sections.ts` finds this file. Written out here and not read from the app, so a state that is
 * lost there is missed. `settings.test.ts` has what is drawn of the page.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "settings-parts",
    surfaces: PAPER,
    states: [
      "Sections and the way to each",
      "One section alone, its way marked",
      "Values and their states",
      "Controls that are off",
      "Controls that are off, focus",
      "Options, one of them as it is now",
      "Options, none known",
      "Facts",
      "Facts, about",
      "A block, a list, a note",
      "Can and cannot",
      "Other parts, as a page of settings has them",
      "Long text",
    ],
  },
  {
    id: "theme-cards",
    surfaces: PAPER,
    states: [
      "The page's own chosen",
      "A file of the person's chosen",
      "Hover",
      "Focus",
      "One only",
      "Long text",
    ],
  },
  {
    id: "settings",
    surfaces: ["window"],
    states: [
      "Machine",
      "Machine, the runner not running",
      "Machine, read from a branch",
      "Agents",
      "Agents, nothing set up",
      "Gates and autonomy",
      "Gates and autonomy, no delegate",
      "Integrations",
      "Integrations, plugins in every state",
      "Integrations, plugins of the machine and none enabled here",
      "App",
      "App, a theme of the person's",
      "One section: Appearance",
      "One section: Agent sessions",
      "One section: CI",
      "A machine config that cannot be used",
      "Agents, a machine config that cannot be used",
      "Long text",
      "Agents, long text",
      "Gates and autonomy, long text",
      "A part the settings do not have",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
];
