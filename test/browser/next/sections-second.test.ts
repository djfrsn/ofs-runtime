/**
 * The second half of the workbench's sections in a real browser, in light: the same check as the
 * first half's (`every-state-light.ts`), which is in `sections.test.ts`.
 */
import { everyStateInLight } from "./every-state-light.js";
import { SECOND_HALF } from "./sections.js";
import { servedSections } from "./support.js";

everyStateInLight(servedSections({ onePage: true }), SECOND_HALF);
