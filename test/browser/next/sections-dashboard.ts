/**
 * What the workbench must draw of the Dashboard: its states, as links to a page of their own.
 * `sections.ts` finds this file; `dashboard.test.ts` has what is drawn there.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "dashboard",
    surfaces: ["window"],
    states: [
      "Nothing waiting",
      "One of each kind waiting",
      "Fifty waiting",
      "No factory",
      "One factory",
      "One factory, three wait",
      "Six factories",
      "A factory that cannot run",
      "What a factory lacks, row by row",
      "A folder that is refused",
      "A factory whose files do not validate",
      "A factory that cannot be shown",
      "Runner not running",
      "Long names",
      "A server that does not say everything",
      "The numbers of 30 days are not here yet",
      "A factory that merged nothing in 30 days",
      "Nothing merged in 30 days",
      "A server that does not say the numbers of 30 days",
      "A task looks finished",
      "Six tasks look finished",
      "Only tasks that look finished wait",
      "A failed task, a person may retry it",
      "A failed task, a delegate may retry it",
      "A failed task, a server that only reads gives the command",
      "A failed task that somebody retried first",
      "Counts as the lists have them",
      "Runner not running, a person may start it",
      "Runner starting",
      "Runner not started: the server refused",
      "Runner not running, a delegate gets the command",
      "Runner running, a person may stop it",
      "Runner running, and it serves this page",
      "Runner stopping after its running steps",
      "Runner stopping at once",
      "Runner running, a server that only reads gives the commands",
      "Loading",
      "Unavailable",
    ],
  },
];
