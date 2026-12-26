// @walks sections
/**
 * Every section of the workbench in a real browser, under reduced motion: nothing moves by itself.
 * What moves without it (only the mark of what is live) is read on the visit in light
 * (`every-state.ts`). Here is the first half of them, the other in `sections-moves-second.test.ts`.
 * Every test ends by checking that the server's policy was not violated.
 */
import { nothingMoves } from "./every-state.js";
import { partOfSections } from "./sections.js";
import { servedSections } from "./support.js";

nothingMoves(servedSections({ onePage: true }), [
  ...partOfSections(1),
  ...partOfSections(2),
]);
