/**
 * The second half of the workbench's sections in a real browser, in dark: what `sections.test.ts`
 * checks in light (`every-state.ts`). The other half is in `sections-dark.test.ts`.
 */
import { everyState } from "./every-state.js";
import { SECOND_HALF } from "./sections.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), "dark", SECOND_HALF);
