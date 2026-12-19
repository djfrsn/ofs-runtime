/**
 * Every view of the control room, in navigation order. To add a view (docs/ui.md, "Adding a
 * view"): write `views/<name>.ts` exporting a `View`, import it here and add it to `VIEWS`; its
 * `nav` entry puts it in the navigation. Its server routes go in `src/ui/server/api/<name>.ts`
 * and `src/ui/server/routes.ts`.
 */
import type { View } from "../view.js";
import { overviewView } from "./overview.js";
import { tasksView } from "./tasks.js";
import { inboxView } from "./inbox.js";
import { factoryView } from "./factory.js";
import { numbersView } from "./numbers.js";
import { measureView } from "./measure.js";
import { improveView } from "./improve.js";
import { taskView } from "./task.js";

export const VIEWS: readonly View[] = [
  overviewView,
  tasksView,
  inboxView,
  factoryView,
  numbersView,
  measureView,
  improveView,
  taskView,
];
