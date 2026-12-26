// @module-tag ordinary
// @walks sections
/** The second half of the workbench's sections under reduced motion, as `sections-moves.test.ts`. */
import { nothingMoves } from "./every-state.js";
import { partOfSections } from "./sections.js";
import { servedSections } from "./support.js";

nothingMoves(servedSections({ onePage: true }), [
  ...partOfSections(3),
  ...partOfSections(4),
]);
