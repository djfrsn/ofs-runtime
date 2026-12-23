/**
 * What the workbench must draw for New task: the kit's composer in every state, and the states of
 * the page. A file of its own, so that `sections.ts` grows by one line for it.
 */
import type { DrawnSection } from "./sections.js";

const touched = (of: string) =>
  ["rest", "hover", "focus-visible", "pressed"].map((how) => `${of}, ${how}`);

export const NEW_TASK_SECTIONS: DrawnSection[] = [
  {
    id: "composer",
    surfaces: ["window", "card"],
    states: [
      ...touched("box"),
      "box, empty",
      "box, with what is not built drawn off",
      "box, with files",
      "box, long text",
      "pick, not known",
      ...touched("suggestions"),
      "suggestions, off",
    ],
  },
  // What a person types there is `new-task.test.ts`'s.
  {
    id: "new-task",
    surfaces: ["window"],
    states: [
      "Nothing written",
      "Several repositories",
      "No repository",
      "Long names",
      "Loading",
      "Unavailable",
    ],
  },
];
