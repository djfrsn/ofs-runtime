/**
 * The first half of the workbench's sections in a real browser, in dark: what `sections.test.ts`
 * checks in light (`every-state.ts`). The other half is in `sections-dark-second.test.ts`.
 */
import { everyState } from "./every-state.js";
import { FIRST_HALF } from "./sections.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), "dark", FIRST_HALF);
