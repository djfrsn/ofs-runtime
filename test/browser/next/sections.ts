/**
 * What the workbench must draw: each section with every state of its component, by the state's label.
 * Written out here and not read from the app, so a state that is lost there is missed here.
 */
interface DrawnSection {
  id: string;
  surfaces: string[];
  states: string[];
  /** Drawn on the first surface only. */
  once?: string;
  /** What comes after the page itself, and how many of it: a test that reads the page waits for it. */
  late?: { part: string; count: number };
}

const EVERY = ["window", "card", "sidebar", "canvas"];
const PAPER = ["window", "card"];

const touched = (of: string) =>
  ["rest", "hover", "focus-visible", "pressed"].map((how) => `${of}, ${how}`);

const GAPS = ["none", "small", "snug", "medium", "large"].map(
  (gap) => `Gap ${gap}`,
);
const FORCED = ["Hover", "Focus", "Pressed"];
const NO_DATA = ["Loading", "Empty", "Error"];

const viewStates = (file: string) =>
  ["ready", "loading", "empty", "stale", "unavailable", "error"].map(
    (state) => `${file}.view.json, ${state}`,
  );

export const SECTIONS: DrawnSection[] = [
  {
    id: "button",
    surfaces: EVERY,
    states: [
      ...touched("primary"),
      ...touched("secondary"),
      ...touched("ghost"),
      ...["disabled", "loading"].flatMap((how) =>
        ["primary", "secondary", "ghost"].map((look) => `${look}, ${how}`),
      ),
      "dense",
      "small",
      "large",
      ...touched("a link"),
      "not built yet",
      "on until the next press",
      "turns to loading and back",
      "long text",
      ...touched("icon"),
      "icon, disabled",
      "icon, off and still focusable",
    ],
  },
  { id: "link-button", surfaces: PAPER, states: touched("link") },
  {
    id: "field",
    surfaces: PAPER,
    states: ["field", "textarea"].flatMap((of) => [
      ...touched(of),
      `${of}, empty`,
      `${of}, disabled`,
      `${of}, error`,
      `${of}, long text`,
    ]),
  },
  {
    id: "select",
    surfaces: PAPER,
    once: "open",
    states: [
      "open",
      ...touched("select"),
      "nothing chosen",
      "disabled",
      "error",
      "long text",
      "empty",
    ],
    late: { part: "[role=option]", count: 4 },
  },
  {
    id: "choice",
    surfaces: EVERY,
    states: [
      ...touched("switch on"),
      ...touched("switch off"),
      "switch, disabled",
      "switch, long text",
      ...touched("checkbox selected"),
      ...touched("checkbox"),
      "checkbox, disabled",
      "checkbox, long text",
      ...["radio", "option card"].flatMap((of) => [
        ...touched(`${of}, one selected`),
        `${of}, nothing selected`,
        `${of}, disabled`,
        `${of}, long text`,
      ]),
    ],
  },
  {
    id: "filter",
    surfaces: PAPER,
    states: [
      "In a view",
      "Selected",
      ...FORCED,
      "Disabled",
      "Not a range",
      "Loading",
      "Error",
      "Empty",
      "Long text",
    ],
  },
  {
    id: "tabs",
    surfaces: EVERY,
    states: ["underline", "pill"].flatMap((look) => [
      ...touched(`${look}, one selected`),
      `${look}, disabled`,
      `${look}, long text`,
    ]),
  },
  {
    id: "pill",
    surfaces: EVERY,
    states: [
      "ok",
      "fail",
      "run",
      "warn",
      "merge",
      "held",
      "run, live",
      "with its own word",
      "with no word",
      "the word alone",
      "turns from run to fail",
      "badge",
      "badge, identifier",
      "count",
      "count, large",
      "count, over the most it writes out",
      "source",
      "chip",
      "long text",
    ],
  },
  {
    id: "tooltip",
    surfaces: EVERY,
    states: [
      "closed",
      "open",
      "open, long text",
      "open, beside its control",
      "no text",
    ],
    late: { part: ".kit-tooltip", count: 12 },
  },
  {
    id: "popover",
    surfaces: ["window", "canvas"],
    states: ["closed", "open", "open, long text"],
    late: { part: ".kit-popover", count: 4 },
  },
  {
    id: "dialog",
    surfaces: ["window"],
    states: [
      "closed",
      "open",
      "open, with a field in error",
      "open, long text",
    ],
    late: { part: ".kit-dialog", count: 3 },
  },
  {
    id: "toast",
    surfaces: ["window"],
    states: [
      "ok, fail, run, warn, merge (five, the most shown at once)",
      "no description, long text",
      "with a link",
      "arrives",
    ],
    late: { part: ".kit-toast", count: 8 },
  },
  {
    id: "nav",
    surfaces: ["sidebar"],
    states: [
      ...touched("row"),
      "row, where the reader is",
      "row, count of 0",
      "row, count over 99",
      "row, with nowhere to go",
      "rail, something waits",
      "rail, nothing waits",
      "rail, something waits where the reader is",
      ...touched("button"),
      "long text",
    ],
  },
  {
    id: "menu",
    surfaces: ["window", "sidebar"],
    states: ["few", "many", "long text"],
  },
  {
    id: "command-list",
    surfaces: ["window"],
    states: ["closed", "open, long text", "open, nothing found"],
    late: { part: ".kit-command-list", count: 2 },
  },
  {
    id: "card",
    surfaces: EVERY,
    states: [
      "card",
      "card, long text",
      "card, empty",
      "card, a line",
      "section",
      "section, with a control",
      "section, over rows",
      "section, one of several things",
      "section, things with a tile in each tint",
      "section, a group of cards",
      "section, long text",
      ...["", ", tight", ", quiet"].map((how) => `divider${how}`),
    ],
  },
  {
    id: "data-state",
    surfaces: PAPER,
    states: ["loading", "empty", "stale", "unavailable", "error", "long text"],
  },
  {
    id: "command",
    surfaces: EVERY,
    states: [...touched("command"), "copied", "not copied", "long text"],
  },
  {
    id: "stack",
    surfaces: PAPER,
    states: [...GAPS, "Long text", "Empty"],
  },
  {
    id: "row",
    surfaces: PAPER,
    states: [...GAPS, "Apart", "Sizes", "Long text", "Empty"],
  },
  {
    id: "grid",
    surfaces: PAPER,
    states: ["Column spans", ...GAPS, "Long text", "Empty"],
  },
  {
    id: "split",
    surfaces: PAPER,
    states: [
      ...["small", "medium", "large", "fill"].map((size) => `First ${size}`),
      "Long text",
      "Empty",
    ],
  },
  {
    id: "heading",
    surfaces: PAPER,
    states: [
      ...["display", "page", "section", "group", "card", "overline"].map(
        (look) => `Look ${look}`,
      ),
      "Long text",
      "No text",
    ],
  },
  {
    id: "text",
    surfaces: PAPER,
    states: [
      "Plain",
      "Figures",
      "Lead",
      "Note",
      "Code",
      "Hint",
      "Long text",
      "Long code",
      "No text",
    ],
  },
  {
    id: "link",
    surfaces: PAPER,
    states: [
      "Rest",
      ...FORCED,
      "Small",
      "Not followed",
      "Long text",
      "No text",
    ],
  },
  {
    id: "key-value",
    surfaces: PAPER,
    states: ["Every type", "Long text", "No text", "Empty"],
  },
  {
    id: "progress",
    surfaces: PAPER,
    states: [
      "Bar",
      "Segments",
      "Nothing done",
      "All done",
      "Total not known",
      "Long text",
    ],
  },
  {
    id: "stat",
    surfaces: PAPER,
    states: [
      "Up",
      "Down",
      "Unchanged",
      "Value alone",
      ...FORCED,
      ...NO_DATA,
      "Long text",
    ],
  },
  {
    id: "table",
    surfaces: PAPER,
    states: [
      "Rest",
      ...FORCED,
      "Sorted",
      ...NO_DATA,
      "Long text",
      "Long text in full",
      "No text",
    ],
  },
  {
    id: "link-list",
    surfaces: PAPER,
    states: [
      "Rest",
      ...FORCED,
      "More than fit",
      "Narrow",
      "Empty",
      "Long text",
      "States without a form of their own",
    ],
  },
  {
    id: "state-counts",
    surfaces: PAPER,
    states: [
      "Every state",
      "In two columns",
      "All zero",
      "Not available",
      "Long text",
    ],
  },
  {
    id: "facts",
    surfaces: PAPER,
    states: [
      "Lead",
      "Note",
      "Mono",
      "Label and value",
      "Apart, with no dot",
      "More slots than pips",
      "Long text",
    ],
  },
  {
    id: "banner",
    surfaces: PAPER,
    states: [...touched("fix"), ...touched("fail"), "long text"],
  },
  {
    id: "disclosure",
    surfaces: PAPER,
    states: [...touched("row"), "long text"],
  },
  {
    id: "timeline",
    surfaces: PAPER,
    states: [
      "Rest",
      "Focus",
      "Hover",
      "Pressed",
      "5,000 rows",
      ...NO_DATA,
      "Long text",
      "No text",
    ],
  },
  {
    id: "chart",
    surfaces: PAPER,
    states: [
      "Bars",
      "All series",
      "Stacked bars",
      "Line",
      "Distribution",
      "Focus",
      "Hover",
      "Hover on bars",
      "Pressed",
      "Table open",
      "More than five series",
      ...NO_DATA,
      "Long text",
    ],
    late: { part: ".ofs-chart-values", count: 4 },
  },
  {
    id: "views",
    surfaces: ["window"],
    // By file name, as the page lists them.
    states: [
      ...viewStates("every-component"),
      "over-components.view.json",
      "over-depth.view.json",
      "over-points.view.json",
      "over-rows.view.json",
      "over-size.view.json",
      "over-text.view.json",
      ...viewStates("productivity"),
      ...viewStates("task-quality"),
      ...viewStates("unknown-component"),
    ],
  },
  {
    id: "shell",
    surfaces: ["window"],
    // Each leads to a page of its own; what is drawn there is `shell-states.test.ts`'s.
    states: [
      "Runner alive",
      "Runner not alive",
      "Live",
      "Paused and retrying",
      "Never connected",
      "No factory",
      "One factory",
      "Many factories",
      "A factory with a very long name",
      "Counts of 0",
      "Counts of 1",
      "Counts over 99",
      "A gate opens",
      "Several gates open at once",
      "Collapsed to a rail",
      "With the name of the actor",
      "Without the name of the actor",
      "An address with no page",
      "With the page of a plugin",
      "Not answered yet",
      "The server does not answer",
    ],
  },
  // The parts of a page that is one long list.
  {
    id: "state-tabs",
    surfaces: PAPER,
    states: [
      ...touched("one shown"),
      "the one that waits is shown",
      "none shown",
      "more than fit in a line",
    ],
  },
  {
    id: "list-bar",
    surfaces: PAPER,
    states: [
      ...touched("bar"),
      "bar, narrowed",
      "bar, with a note",
      "bar, long text",
      ...touched("buttons beside a title"),
      "tabs, bar and list of a page",
    ],
  },
  {
    id: "long-rows",
    surfaces: PAPER,
    states: ["Rest", ...FORCED, "Long text", "Two thousand rows"],
    once: "Two thousand rows",
  },
  {
    id: "first-use",
    surfaces: PAPER,
    states: [
      "With the ways on and what will do the work",
      "What will do the work is not ready",
      "Words alone",
      "Long text",
    ],
  },
  // Each page that is built, its states as links too: `dashboard.test.ts` has what is drawn there.
  {
    id: "dashboard",
    surfaces: ["window"],
    states: [
      "Nothing waiting",
      "One of each kind waiting",
      "Fifty waiting",
      "No factory",
      "One factory",
      "Six factories",
      "A factory that cannot run",
      "A factory whose files do not validate",
      "A factory that cannot be shown",
      "Runner not running",
      "Long names",
      "A server that does not say everything",
      "Loading",
      "Unavailable",
    ],
  },
  // `tasks.test.ts` has what is drawn there.
  {
    id: "tasks",
    surfaces: ["window"],
    states: [
      "One task of each kind",
      "No task yet",
      "No task yet, runner not running",
      "The tab of failed tasks",
      "A tab with no task",
      "A search that finds nothing",
      "The tasks a link chose",
      "Runner not running",
      "Five thousand tasks",
      "Long names",
      "A server that does not say everything",
      "The page of one task",
      "Loading",
      "Unavailable",
    ],
  },
];
