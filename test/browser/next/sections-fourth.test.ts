// @module-tag ordinary
// @walks sections states
/**
 * The fourth part of the workbench's sections in a real browser: the same check as the first
 * part's (`every-state.ts`), which is in `sections.test.ts`.
 */
import { everyState } from "./every-state.js";
import { partOfSections } from "./sections.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), partOfSections(4));
