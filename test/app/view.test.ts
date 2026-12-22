/**
 * The schema and the limits of a plugin's view (`src/app/view.ts`): for each component a case that is
 * accepted and one that is refused, each limit, each kind of field no view may carry, and the links.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkView,
  COMPONENT_TYPES,
  isEmptyBody,
  VIEW_LIMITS,
} from "../../src/app/view.js";

const viewOf = (...body: unknown[]) => ({
  id: "example.qa/test",
  attach: "task",
  title: "Test",
  components: 0,
  body,
});

/** The paths and messages a view is refused for; none for one that is accepted. */
const refusals = (view: unknown): string[] => {
  const checked = checkView(view);
  return checked.ok
    ? []
    : checked.problems.map(({ path, message }) => `${path}: ${message}`);
};

const TEXT = { type: "text", text: "a" };
const STATE = { tone: "good", word: "Passed" };
const OUTSIDE = { kind: "outside", url: "https://example.com/1" };
const TABLE = {
  type: "table",
  label: "Tasks",
  columns: [
    { id: "name", label: "Name", type: "text", size: "medium" },
    { id: "minutes", label: "Minutes", type: "number" },
  ],
  rows: [
    {
      id: "t-1",
      cells: {
        name: { type: "text", text: "a" },
        minutes: { type: "number", value: 3, unit: "min" },
      },
      to: OUTSIDE,
    },
  ],
};
const BARS = {
  kind: "bars",
  categories: ["a", "b"],
  series: [{ label: "Tasks", values: [1, null] }],
  fields: { minutes: [1, 2] },
};
const CHART = { type: "chart", title: "Tasks", axis: "Day", data: BARS };
const RANGE = {
  type: "filter",
  label: "Minutes",
  field: "minutes",
  by: { kind: "range", unit: "min" },
};

/** For each component: one that is accepted, one that is refused, and where. */
const CASES = {
  stack: [
    { gap: "small", children: [TEXT] },
    { gap: "8px", children: [] },
    "gap",
  ],
  row: [
    { sizes: ["fill"], children: [TEXT] },
    { sizes: ["fill", "small"], children: [TEXT] },
    "sizes",
  ],
  grid: [
    { columns: 3, spans: [2], children: [TEXT] },
    { columns: 0, children: [TEXT] },
    "columns",
  ],
  split: [
    { first: "large", children: [TEXT, TEXT] },
    { children: [TEXT] },
    "children",
  ],
  section: [
    { title: "Checks", children: [TEXT] },
    { title: " ", children: [] },
    "title",
  ],
  card: [{ children: [TEXT] }, { children: TEXT }, "children"],
  tabs: [
    { label: "Ways", items: [{ label: "One", children: [TEXT] }] },
    { label: "Ways", items: [] },
    "items",
  ],
  divider: [{}, { width: 2 }, "width"],
  heading: [{ text: "Checks" }, { text: "Checks", level: 1 }, "level"],
  text: [{ text: "npm test", kind: "code" }, { text: "", kind: "md" }, "kind"],
  keyvalue: [
    { pairs: [{ label: "At", value: { type: "time", at: null } }] },
    { pairs: [{ label: "At", value: { type: "time", at: "yesterday" } }] },
    "pairs[0].value.at",
  ],
  badge: [{ text: "Draft" }, { text: 3 }, "text"],
  progress: [
    { label: "Done", done: 1, total: null },
    { label: "Done", done: -1, total: 3 },
    "done",
  ],
  status: [STATE, { tone: "green", word: "Passed" }, "tone"],
  stat: [
    {
      label: "Returns",
      value: 2,
      unit: "a week",
      tasks: { count: 1, to: { kind: "inside", path: "/tasks" } },
    },
    { label: "Returns", value: "2" },
    "value",
  ],
  table: [
    TABLE,
    {
      ...TABLE,
      rows: [{ id: "t-1", cells: { minutes: { type: "text", text: "3" } } }],
    },
    "rows[0].cells.minutes",
  ],
  timeline: [
    {
      label: "History",
      rows: [{ id: "1", at: "2026-12-22T10:00:00Z", status: STATE, text: "a" }],
    },
    {
      label: "History",
      rows: [{ id: "1", at: "2026-12-22T10:00:00Z", status: "ok", text: "a" }],
    },
    "rows[0].status",
  ],
  link: [
    { text: "Ticket", to: OUTSIDE },
    { text: "Ticket", to: { kind: "outside", url: "ftp://example.com" } },
    "to.url",
  ],
  chart: [
    CHART,
    { ...CHART, data: { ...BARS, categories: ["a"] } },
    "data.series[0].values",
  ],
  filter: [RANGE, { ...RANGE, by: { kind: "search" } }, "by.kind"],
} satisfies Record<string, [good: object, bad: object, path: string]>;

const times = <Item>(count: number, item: Item): Item[] =>
  Array.from({ length: count }, () => item);

describe("the components", () => {
  it("every one of the set has a case here", () => {
    expect(Object.keys(CASES)).toEqual(COMPONENT_TYPES);
  });

  it.each(Object.entries(CASES))(
    "%s: one is accepted, one is refused with its path",
    (type, [good, bad, path]) => {
      // The table is what the filter narrows.
      const rest = type === "filter" ? [TABLE] : [];
      expect(refusals(viewOf({ ...good, type }, ...rest))).toEqual([]);
      const [first, ...more] = refusals(viewOf({ ...bad, type }, ...rest));
      expect(first).toMatch(`body[0].${path}: `);
      // A chart whose categories are too few is wrong in its fields too.
      expect(more.length).toBe(type === "chart" ? 1 : 0);
    },
  );

  it("a distribution is a chart, and an unknown kind of chart is refused", () => {
    const bins = [{ from: 0, to: 5, count: 2 }];
    const chart = (kind: string) =>
      viewOf({ ...CHART, data: { kind, counted: "Tasks", bins } });
    expect(refusals(chart("distribution"))).toEqual([]);
    expect(refusals(chart("pie"))).toEqual([
      "body[0].data.kind: is bars, stacked, line or distribution",
    ]);
  });

  it("a name that is used twice is refused, and so is a reserved one", () => {
    const pair = { label: "a", value: { type: "text", text: "" } };
    expect(refusals(viewOf({ type: "keyvalue", pairs: [pair, pair] }))).toEqual(
      ["body[0].pairs[1].label: is used twice in pairs"],
    );
    const columns = [{ id: "constructor", label: "a", type: "text" }];
    expect(refusals(viewOf({ ...TABLE, columns, rows: [] }))).toEqual([
      "body[0].columns[0].id: is a reserved word",
    ]);
  });

  it("a cell without a column is refused", () => {
    const cells = { other: { type: "text", text: "" } };
    expect(refusals(viewOf({ ...TABLE, rows: [{ id: "a", cells }] }))).toEqual([
      "body[0].rows[0].cells.other: has no column of this id",
    ]);
  });

  it("a filter that narrows nothing is refused, and a second one of a field", () => {
    expect(refusals(viewOf(RANGE, { ...CHART, data: { ...BARS } }))).toEqual(
      [],
    );
    expect(refusals(viewOf({ ...RANGE, field: "name" }, TABLE))[0]).toMatch(
      "body[0].field: narrows nothing",
    );
    expect(refusals(viewOf(RANGE, RANGE, TABLE))).toEqual([
      "body[1].field: has a filter already",
    ]);
  });

  it("a filter whose only target is one the set lacks does not refuse the view", () => {
    const heatmap = { type: "heatmap", field: "minutes" };
    expect(checkView(viewOf(RANGE, heatmap, TEXT))).toMatchObject({
      ok: true,
      missing: [{ path: "body[1]", name: "heatmap" }],
    });
  });

  it("one the set lacks is accepted and reported, without what it held", () => {
    const checked = checkView(
      viewOf(TEXT, { type: "card", children: [{ type: "map", html: "<b>" }] }),
    );
    expect(checked).toMatchObject({
      ok: true,
      view: {
        body: [TEXT, { children: [{ type: "unknown", name: "map" }] }],
      },
      missing: [{ path: "body[1].children[0]", name: "map" }],
    });
    expect(JSON.stringify(checked)).not.toContain("<b>");
  });

  it("what is no component is refused", () => {
    for (const part of [{}, { type: 3 }, { type: "a b" }, { type: "" }])
      expect(refusals(viewOf(part))).toEqual([
        "body[0].type: is no name of a component",
      ]);
    expect(refusals(viewOf("text"))).toHaveLength(1);
  });
});

describe("the view around them", () => {
  it.each([
    ["id", "no-plugin"],
    ["id", "Example/View"],
    ["attach", "sidebar"],
    ["title", ""],
    ["components", "0"],
    ["body", {}],
  ])("%s: %o is refused", (field, value) => {
    const [first, ...more] = refusals({ ...viewOf(TEXT), [field]: value });
    expect(first).toMatch(`${field}: `);
    expect(more).toEqual([]);
  });

  it("a summary holds a status and up to two statistics, and none is for a page", () => {
    const one = { label: "Returns", value: 2 };
    const withSummary = (count: number, attach = "task") => ({
      ...viewOf(TEXT),
      attach,
      summary: { status: STATE, statistics: times(count, one) },
    });
    expect(refusals(withSummary(2))).toEqual([]);
    expect(refusals(withSummary(3))[0]).toMatch("summary.statistics: ");
    expect(refusals(withSummary(1, "page"))[0]).toMatch("summary: ");
  });

  it("what is not a view at all is refused", () => {
    for (const given of [null, 3, "view", []])
      expect(refusals(given)[0]).toMatch("the view: ");
  });
});

/** A field that no component and no view has, and a value of each kind that a size may not have. */
const FORBIDDEN: [what: string, part: object, path: string][] = [
  ["HTML", { ...TEXT, html: "<b>a</b>" }, "body[0].html"],
  ["Markdown", { ...TEXT, markdown: "**a**" }, "body[0].markdown"],
  ["a style", { ...TEXT, style: { top: "0" } }, "body[0].style"],
  ["a class", { ...TEXT, className: "big" }, "body[0].className"],
  ["a class", { ...TEXT, class: "big" }, "body[0].class"],
  ["a script", { ...TEXT, onClick: "alert(1)" }, "body[0].onClick"],
  ["a colour", { type: "badge", text: "a", color: "#f00" }, "body[0].color"],
  [
    "a colour of a series",
    {
      ...CHART,
      data: { ...BARS, series: [{ label: "a", values: [1, 2], fill: "red" }] },
    },
    "body[0].data.series[0].fill",
  ],
  [
    "a pixel value",
    { type: "stack", gap: "12px", children: [] },
    "body[0].gap",
  ],
  ["a number of pixels", { ...TEXT, width: 320 }, "body[0].width"],
  [
    "a column's pixels",
    {
      ...TABLE,
      rows: [],
      columns: [{ id: "a", label: "a", type: "text", size: "90px" }],
    },
    "body[0].columns[0].size",
  ],
];

describe("what no field can carry", () => {
  it.each(FORBIDDEN)("%s is refused by its path", (_, part, path) => {
    expect(refusals(viewOf(part)).map((one) => one.split(": ")[0])).toEqual([
      path,
    ]);
  });

  it("also outside the body, and each of several is named", () => {
    expect(refusals({ ...viewOf(TEXT), style: "", script: "" })).toEqual([
      "style: is no field of the schema",
      "script: is no field of the schema",
    ]);
  });
});

describe("a link", () => {
  const link = (to: { kind: string; url?: string; path?: string }) =>
    refusals(viewOf({ type: "link", text: "a", to }));

  it.each([
    { kind: "outside", url: "http://example.com" },
    { kind: "outside", url: "https://example.com/a?b=c#d" },
    { kind: "inside", path: "/tasks/t-1?tab=log" },
  ])("%o is accepted", (to) => {
    expect(link(to)).toEqual([]);
  });

  it.each([
    ["url", "javascript:alert(1)"],
    ["url", "data:text/html,a"],
    ["url", "file:///etc/hosts"],
    ["url", "/tasks"],
    ["path", "//example.com"],
    ["path", "/\\example.com"],
    ["path", "https://example.com"],
    ["path", "tasks"],
  ])("%s %s is refused", (field, value) => {
    const kind = field === "url" ? "outside" : "inside";
    expect(link({ kind, [field]: value })).toEqual([
      `body[0].to.${field}: is not followed: a link is an http or https address, or a path inside the control room`,
    ]);
  });

  it("of another kind is refused", () => {
    expect(link({ kind: "mail", url: "mailto:a@example.com" })[0]).toMatch(
      "body[0].to.kind: ",
    );
  });
});

const fixture = (name: string): string =>
  readFileSync(
    new URL(`../../app/src/view/fixtures/${name}.view.json`, import.meta.url),
    "utf8",
  );

/** A view, as JSON, whose one text is on this level: `open` and `close` are what each other one is. */
const nested = (levels: number, open: string, close: string): string =>
  JSON.stringify(viewOf("here")).replace(
    '"here"',
    open.repeat(levels - 1) + JSON.stringify(TEXT) + close.repeat(levels - 1),
  );

describe("the limits", () => {
  it.each([
    ["over-components", "components", 201, "body[200]"],
    ["over-depth", "depth", 9, `body[0]${".children[0]".repeat(8)}`],
    ["over-rows", "rows", 201, "body[0].rows"],
    ["over-points", "points", 367, "body[0].pairs[0].value.values"],
    ["over-text", "characters", 2001, "body[0].text"],
  ] as const)(
    "%s is refused whole, with the limit, the value and the path",
    (name, limit, found, path) => {
      const most = VIEW_LIMITS[limit];
      expect(checkView(JSON.parse(fixture(name)))).toEqual({
        ok: false,
        problems: [
          {
            path,
            message: expect.stringMatching(
              new RegExp(`^over the limit of ${most} .*: ${found} found$`),
            ),
            limit: { name: limit, most, found },
          },
        ],
      });
    },
  );

  it("over-size is refused whole, with its bytes as compact JSON", () => {
    const view: unknown = JSON.parse(fixture("over-size"));
    const found = Buffer.byteLength(JSON.stringify(view));
    expect(found).toBeGreaterThan(65_536);
    expect(checkView(view)).toMatchObject({
      ok: false,
      problems: [
        { path: "the view", limit: { name: "bytes", most: 65_536, found } },
      ],
    });
  });

  it("at each limit a view is accepted", () => {
    const deep = nested(8, '{"type":"card","children":[', "]}");
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: `r-${i}`,
      cells: {},
    }));
    const values = times(366, 1);
    expect(refusals(JSON.parse(deep))).toEqual([]);
    for (const body of [
      times(200, TEXT),
      [{ ...TABLE, rows }],
      [
        {
          type: "keyvalue",
          pairs: [{ label: "a", value: { type: "sparkline", values } }],
        },
      ],
      // A character outside the first plane is one character.
      [{ type: "text", text: "😀".repeat(2000) }],
    ])
      expect(refusals(viewOf(...body))).toEqual([]);
  });

  it("the components in tabs count, and the points of a chart", () => {
    const items = [{ label: "a", children: times(200, TEXT) }];
    expect(refusals(viewOf({ type: "tabs", label: "a", items }))).toEqual([
      "body[0].items[0].children[199]: over the limit of 200 components in a view: 201 found",
    ]);
    const bins = times(367, { from: 0, to: 1, count: 1 });
    const data = { kind: "distribution", counted: "Tasks", bins };
    expect(refusals(viewOf({ ...CHART, data }))).toEqual([
      "body[0].data.bins: over the limit of 366 points in a series: 367 found",
    ]);
  });

  it("a chart's data under the name children is no component", () => {
    const values = times(250, 1);
    const chart = {
      ...CHART,
      data: {
        kind: "bars",
        categories: times(250, "a"),
        series: [{ label: "Families", values }],
        fields: { children: values, items: values, body: values },
      },
    };
    expect(refusals(viewOf(chart))).toEqual([]);
    // Nor is it a level: the chart is on the last one that is allowed.
    const deep = nested(8, '{"type":"card","children":[', "]}").replace(
      JSON.stringify(TEXT),
      JSON.stringify(chart),
    );
    expect(refusals(JSON.parse(deep))).toEqual([]);
  });

  it("nothing is nested so deeply that the check fails instead of refusing", () => {
    const stacks = nested(20_000, '{"type":"stack","children":[', "]}");
    expect(refusals(JSON.parse(stacks))).toContain(
      `body[0]${".children[0]".repeat(8)}: over the limit of 8 levels of components: 20000 found`,
    );
    // Lists that hold no component: too deep to be read, or no component at all.
    expect(refusals(JSON.parse(nested(20_000, "[", "]")))).toHaveLength(1);
  });
});

describe("an empty body", () => {
  it("is one with no component, or only ones that hold others and hold none", () => {
    const empty = (...body: unknown[]) => {
      const checked = checkView(viewOf(...body));
      return checked.ok && isEmptyBody(checked.view.body);
    };
    expect(empty()).toBe(true);
    expect(
      empty(
        {
          type: "section",
          title: "a",
          children: [{ type: "stack", children: [] }],
        },
        { type: "tabs", label: "a", items: [{ label: "a", children: [] }] },
      ),
    ).toBe(true);
    expect(empty({ type: "card", children: [TEXT] })).toBe(false);
  });
});
