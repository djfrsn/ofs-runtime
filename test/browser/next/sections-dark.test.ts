/**
 * Every section of the workbench in a real browser, in dark: what `sections.test.ts` checks in
 * light (`every-state.ts`).
 */
import { everyState } from "./every-state.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), "dark");
