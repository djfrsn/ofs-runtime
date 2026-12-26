/**
 * The second half of the workbench's sections in a real browser: the same check as the first
 * half's (`every-state.ts`), which is in `sections.test.ts`.
 */
import { everyState } from "./every-state.js";
import { SECOND_HALF } from "./sections.js";
import { servedSections } from "./support.js";

everyState(servedSections({ onePage: true }), SECOND_HALF);
