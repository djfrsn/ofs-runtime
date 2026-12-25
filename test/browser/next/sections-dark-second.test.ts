/**
 * The second half of the workbench's sections in a real browser, in dark: what `every-state.ts`
 * checks, as `sections-second.test.ts` does in light. The other half is in `sections-dark.test.ts`.
 */
import { everyState } from "./every-state.js";
import { SECOND_HALF } from "./sections.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), "dark", SECOND_HALF);
