/**
 * Numbers (`#/numbers`): what finished in a time range, what it cost, what needed a person, how
 * long it took and what had to be done again, over one factory or all of them together.
 *
 * The page computes no number of its own: every value, every definition and every list of tasks
 * behind a number comes from `/api/numbers`, which runs the pure functions of `src/numbers/`.
 * This module only picks the controls (range, scope, split), lays the numbers out and links each
 * one to the task list filtered to the tasks it counted (`#/tasks?ids=…`).
 */
import { getJson } from "../api.js";
import type {
  DenialMeasureView,
  MeasureView,
  NamedMeasureView,
  NumbersGroupView,
  NumbersResponse,
  RangeKindView,
  SplitKindView,
} from "../../server/api-types.js";
import { h, keepFocus, replace, type Child } from "../dom.js";
import { duration, money, plural, turnsWithNoCost } from "../format.js";
import { route, type View, type ViewContext } from "../view.js";
import { empty, errorBox } from "../widgets.js";

interface Controls {
  range: RangeKindView;
  factory: string;
  split: SplitKindView;
}

const RANGES: Array<[RangeKindView, string]> = [
  ["today", "Today"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["all", "All"],
];

const SPLITS: Array<[SplitKindView, string]> = [
  ["none", "None"],
  ["worker", "By worker"],
  ["model", "By model"],
  ["adapter", "By adapter"],
];

function readControls(query: string): Controls {
  const p = new URLSearchParams(query);
  const range = p.get("range") ?? "";
  const split = p.get("split") ?? "";
  return {
    range: (RANGES.some(([k]) => k === range) ? range : "7d") as RangeKindView,
    factory: p.get("factory") ?? "",
    split: (SPLITS.some(([k]) => k === split)
      ? split
      : "none") as SplitKindView,
  };
}

function query(c: Controls): string {
  const p = new URLSearchParams();
  p.set("range", c.range);
  if (c.factory) p.set("factory", c.factory);
  if (c.split !== "none") p.set("split", c.split);
  return p.toString();
}

function writeAddress(c: Controls): void {
  // replaceState does not fire hashchange: the view stays, only the address follows the controls.
  history.replaceState(null, "", `#/numbers?${query(c)}`);
}

function select(
  id: string,
  label: string,
  value: string,
  options: Array<[string, string]>,
  onChange: (v: string) => void,
): HTMLElement {
  const el = h("select", { id, class: "select" });
  for (const [v, text] of options) {
    const option = h("option", {}, text);
    option.value = v;
    if (v === value) option.selected = true;
    el.appendChild(option);
  }
  el.addEventListener("change", () => onChange(el.value));
  return h(
    "label",
    { class: "field", for: id },
    h("span", { class: "field-label" }, label),
    el,
  );
}

// ---------------------------------------------------------------------------
// One number
// ---------------------------------------------------------------------------

/** The address of the task list filtered to the tasks behind a number. */
function tasksLink(ids: readonly string[]): string {
  return `#/tasks?${new URLSearchParams({ ids: ids.join(",") }).toString()}`;
}

interface TileOptions {
  /** The tasks the number counted; the value links to them when there are any. */
  measure: MeasureView;
  /** One line from the server, exactly as the code computes the number. */
  definition: string;
  /** Shown under the value: the mean for each task, or what the number is over. */
  note?: string;
}

/**
 * One number: its label, its value (a link to the tasks behind it), a note and its definition.
 * `key` names the number for the tests and keeps the keyboard focus over a live refresh.
 */
function tile(
  key: string,
  label: string,
  value: string,
  options: TileOptions,
): HTMLElement {
  const { measure, definition, note } = options;
  const shown =
    measure.tasks.length > 0
      ? h(
          "a",
          {
            class: "stat-value is-link",
            href: tasksLink(measure.tasks),
            "data-key": `num:${key}`,
            "aria-label": `${label}: ${value}. Show the tasks behind it.`,
          },
          value,
        )
      : h("span", { class: "stat-value" }, value);
  return h(
    "div",
    { class: "stat", "data-number": key },
    h("span", { class: "stat-label" }, label),
    shown,
    note !== undefined
      ? h("span", { class: "stat-note muted small" }, note)
      : null,
    h("p", { class: "stat-def muted small" }, definition),
  );
}

const countText = (m: MeasureView): string =>
  m.value === null ? "not reported" : String(m.value);
const meanText = (mean: number | null): string =>
  mean === null ? "no task in this range" : `${mean.toFixed(2)} per task`;
const costText = (m: MeasureView): string =>
  m.value === null ? "not reported" : money(m.value);
const msText = (m: MeasureView): string =>
  m.value === null ? "not reported" : duration(m.value);
const shareText = (m: MeasureView): string =>
  m.value === null ? "not reported" : `${Math.round(m.value * 100)}%`;

/** A list of named numbers (stages, checks, commands), each linking to its tasks. */
function namedList(
  key: string,
  rows: readonly NamedMeasureView[],
  caption: string,
  nameHead: string,
  emptyText: string,
): HTMLElement {
  if (rows.length === 0)
    return h("p", { class: "muted small", "data-number": key }, emptyText);
  return h(
    "table",
    { class: "num-table", "data-number": key },
    h("caption", { class: "sr-only" }, caption),
    h(
      "thead",
      {},
      h("tr", {}, h("th", {}, nameHead), h("th", { class: "c-num" }, "Count")),
    ),
    h(
      "tbody",
      {},
      rows.map((row) =>
        h(
          "tr",
          {},
          h("td", { class: "mono" }, row.name),
          h(
            "td",
            { class: "c-num" },
            row.tasks.length > 0
              ? h(
                  "a",
                  {
                    href: tasksLink(row.tasks),
                    "aria-label": `${row.name}: ${String(row.value)}. Show the tasks behind it.`,
                  },
                  String(row.value),
                )
              : String(row.value),
          ),
        ),
      ),
    ),
  );
}

/**
 * Refused requests, by the class of the request: one line per row, and the examples a row can be
 * opened on — the whole command of one of them may be long, and a group label never holds a path
 * of this machine.
 */
function denialList(rows: readonly DenialMeasureView[]): HTMLElement {
  if (rows.length === 0)
    return h(
      "p",
      { class: "muted small", "data-number": "denials" },
      "No tool request was refused in this range.",
    );
  return h(
    "table",
    { class: "num-table denial-table", "data-number": "denials" },
    h(
      "caption",
      { class: "sr-only" },
      "Permission denials by the class of the request",
    ),
    h(
      "thead",
      {},
      h("tr", {}, h("th", {}, "Request"), h("th", { class: "c-num" }, "Count")),
    ),
    h(
      "tbody",
      {},
      rows.map((row) =>
        h(
          "tr",
          {},
          h(
            "td",
            {},
            h(
              "span",
              { class: "mono ellipsis denial-name", title: row.name },
              row.name,
            ),
            row.examples.length > 0
              ? h(
                  "details",
                  { class: "fold denial-examples" },
                  h(
                    "summary",
                    { "data-key": `denial:${row.name}` },
                    `${plural(row.examples.length, "example")}`,
                  ),
                  h(
                    "ul",
                    { class: "paths mono small" },
                    row.examples.map((example) => h("li", {}, example)),
                  ),
                )
              : null,
          ),
          h(
            "td",
            { class: "c-num" },
            row.tasks.length > 0
              ? h(
                  "a",
                  {
                    href: tasksLink(row.tasks),
                    "aria-label": `${row.name}: ${String(row.value)}. Show the tasks behind it.`,
                  },
                  String(row.value),
                )
              : String(row.value),
          ),
        ),
      ),
    ),
  );
}

function section(title: string, ...children: Child[]): HTMLElement {
  return h(
    "section",
    { class: "num-section" },
    h("h3", { class: "num-section-title" }, title),
    ...children,
  );
}

function grid(...tiles: Child[]): HTMLElement {
  return h("div", { class: "stat-grid" }, ...tiles);
}

// ---------------------------------------------------------------------------
// The numbers of one set of tasks
// ---------------------------------------------------------------------------

/** Numbers 4 to 9 of one group: the whole range, or one worker, model or adapter. */
function groupBlock(
  group: NumbersGroupView,
  definitions: Record<string, string>,
): HTMLElement {
  const def = (key: string): string => definitions[key] ?? "";
  const {
    interventions: iv,
    cost,
    clean,
    timeToCompletion: ttc,
    rework,
  } = group;
  return h(
    "div",
    { class: "num-block" },
    section(
      "Tasks that finished",
      grid(
        tile("completed", "Completed", countText(group.completed), {
          measure: group.completed,
          definition: def("completed"),
        }),
        tile("failed", "Failed", countText(group.failed), {
          measure: group.failed,
          definition: def("failed"),
        }),
        tile("cancelled", "Cancelled", countText(group.cancelled), {
          measure: group.cancelled,
          definition: def("cancelled"),
        }),
      ),
    ),
    section(
      "Cost of the completed tasks",
      grid(
        tile("costSum", "Sum", costText(cost.sum), {
          measure: cost.sum,
          definition: def("costSum"),
        }),
        tile("costMedian", "Median per task", costText(cost.median), {
          measure: cost.median,
          definition: def("costMedian"),
          note: "over the completed tasks that reported a cost",
        }),
        tile(
          "costTasksNotReported",
          "Tasks that reported no cost",
          countText(cost.tasksNotReported),
          {
            measure: cost.tasksNotReported,
            definition: def("costTasksNotReported"),
          },
        ),
        // The same words a cost carries wherever it has a gap ("2 turns reported no cost").
        tile(
          "costTurnsNotReported",
          "Turns that reported no cost",
          countText(cost.turnsNotReported),
          {
            measure: cost.turnsNotReported,
            definition: def("costTurnsNotReported"),
            ...(cost.turnsNotReported.value !== null
              ? { note: turnsWithNoCost(cost.turnsNotReported.value) }
              : {}),
          },
        ),
      ),
    ),
    section(
      "Human interventions",
      grid(
        tile("gateAnswers", "Gate answers", countText(iv.gateAnswers.count), {
          measure: iv.gateAnswers.count,
          definition: def("gateAnswers"),
          note: meanText(iv.gateAnswers.mean),
        }),
        tile(
          "gateAnswersPerson",
          "Gate answers by a person",
          countText(iv.gateAnswersPerson.count),
          {
            measure: iv.gateAnswersPerson.count,
            definition: def("gateAnswersPerson"),
            note: meanText(iv.gateAnswersPerson.mean),
          },
        ),
        tile(
          "gateAnswersNonInteractive",
          "Gate answers not a person’s",
          countText(iv.gateAnswersNonInteractive.count),
          {
            measure: iv.gateAnswersNonInteractive.count,
            definition: def("gateAnswersNonInteractive"),
            note: meanText(iv.gateAnswersNonInteractive.mean),
          },
        ),
        tile("kickbacks", "Kickbacks", countText(iv.kickbacks.count), {
          measure: iv.kickbacks.count,
          definition: def("kickbacks"),
          note: meanText(iv.kickbacks.mean),
        }),
        tile("retries", "Retries", countText(iv.retries.count), {
          measure: iv.retries.count,
          definition: def("retries"),
          note: meanText(iv.retries.mean),
        }),
        tile("cancels", "Cancels", countText(iv.cancels.count), {
          measure: iv.cancels.count,
          definition: def("cancels"),
          note: meanText(iv.cancels.mean),
        }),
      ),
    ),
    section(
      "Completed with no intervention but a required gate answer",
      grid(
        tile("clean", "Share of completed tasks", shareText(clean.share), {
          measure: clean.share,
          definition: def("clean"),
          note: `of ${plural(clean.of, "completed task")} in this range`,
        }),
      ),
    ),
    section(
      "Time to completion",
      grid(
        tile("ttcMedian", "Median", msText(ttc.median), {
          measure: ttc.median,
          definition: def("ttcMedian"),
          note: "over the completed tasks in this range",
        }),
        tile("ttcP90", "90th percentile", msText(ttc.p90), {
          measure: ttc.p90,
          definition: def("ttcP90"),
          note: "over the completed tasks in this range",
        }),
      ),
    ),
    section(
      "Rework",
      // The one definition of rework, the same the task list states under its Rework column.
      h(
        "p",
        { class: "muted small num-def", "data-number": "reworkMeaning" },
        def("rework"),
      ),
      grid(
        tile(
          "rejectedOutputs",
          "Rejected outputs",
          countText(rework.rejectedOutputs),
          {
            measure: rework.rejectedOutputs,
            definition: def("rejectedOutputs"),
          },
        ),
      ),
      h("h4", { class: "num-sub" }, "Stage visits above one"),
      namedList(
        "reworkStages",
        rework.stages,
        "Stage visits above one",
        "Stage",
        "No stage was entered twice in this range.",
      ),
      h("p", { class: "muted small num-def" }, def("reworkStages")),
      h("h4", { class: "num-sub" }, "Failed checks"),
      namedList(
        "failedChecks",
        rework.failedChecks,
        "Failed checks by name",
        "Check",
        "No check failed in this range.",
      ),
      h("p", { class: "muted small num-def" }, def("failedChecks")),
    ),
  );
}

function groupTitle(group: NumbersGroupView, split: SplitKindView): string {
  const what =
    split === "worker" ? "Worker" : split === "model" ? "Model" : "Adapter";
  return `${what}: ${group.key} — ${plural(group.tasks, "task")}`;
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/**
 * The window the numbers are of, in words. `all` has no start of its own, so it says "all time"
 * with the dates of the first and the last task that finished — never the epoch.
 */
function rangeWords(data: NumbersResponse): string {
  const day = (iso: string) => iso.slice(0, 10);
  if (data.range.allTime !== true)
    return `${day(data.range.from)} to ${day(data.range.to)}`;
  if (data.finished === undefined)
    return "all time · nothing has finished here yet";
  return `all time · first finished ${day(data.finished.first)}, last finished ${day(data.finished.last)}`;
}

/** The address of this view with one control changed. */
function rangeLink(data: NumbersResponse, range: RangeKindView): string {
  const p = new URLSearchParams();
  p.set("range", range);
  if (data.factory !== undefined) p.set("factory", data.factory);
  if (data.split !== "none") p.set("split", data.split);
  return `#/numbers?${p.toString()}`;
}

function body(data: NumbersResponse): HTMLElement {
  const out = h("div", { class: "numbers" });
  if (data.unreadable !== undefined) {
    // The scope control offers every registered factory; one whose state cannot be read has no
    // numbers at all, and says why rather than showing an empty range.
    out.appendChild(
      empty(
        "No numbers: the state of this factory cannot be read",
        data.unreadable.message,
      ),
    );
    return out;
  }
  if (data.tasks === 0) {
    if (data.finishedEver === 0) {
      out.appendChild(
        empty(
          "No task has finished here yet",
          "The numbers count tasks that completed, failed or were cancelled. Hand a factory some work, and they appear here as its tasks finish.",
          ['ofs run "<what you want done>"'],
        ),
      );
      return out;
    }
    const where =
      data.range.allTime === true
        ? "in this scope"
        : `between ${data.range.from.slice(0, 10)} and ${data.range.to.slice(0, 10)}`;
    const box = empty(
      `No task finished in this range (${data.range.label.toLowerCase()})`,
      `Nothing finished ${where}, so there is nothing to count. ${plural(data.finishedEver, "task")} finished in this scope in all.`,
    );
    // A dead end is no answer: the next wider range that has something is one click away.
    box.appendChild(
      data.wider !== undefined
        ? h(
            "p",
            {},
            h(
              "a",
              {
                href: rangeLink(data, data.wider.kind),
                class: "btn-link",
                "data-key": `range:${data.wider.kind}`,
              },
              `Show ${data.wider.label.toLowerCase()}`,
            ),
            h(
              "span",
              { class: "muted" },
              ` — ${plural(data.wider.tasks, "task")} finished in it.`,
            ),
          )
        : h(
            "p",
            { class: "muted" },
            "No wider range has anything either: another scope does.",
          ),
    );
    out.appendChild(box);
    return out;
  }
  out.appendChild(
    h(
      "h2",
      { class: "section-title" },
      `All tasks that finished · ${plural(data.tasks, "task")}`,
    ),
  );
  out.appendChild(groupBlock(data.total, data.definitions));
  out.appendChild(
    section(
      "Permission denials",
      denialList(data.denials),
      h("p", { class: "muted small num-def" }, data.definitions.denials ?? ""),
    ),
  );
  for (const group of data.groups) {
    out.appendChild(
      h("h2", { class: "section-title" }, groupTitle(group, data.split)),
    );
    out.appendChild(groupBlock(group, data.definitions));
  }
  return out;
}

export const numbersView: View = {
  id: "numbers",
  nav: { label: "Numbers", href: "#/numbers", icon: "numbers" },
  match: route(/^\/numbers(?:\?(?<query>.*))?$/),
  async render(ctx: ViewContext, params) {
    ctx.setTitle("Numbers");
    const controls = readControls(params.query ?? "");
    let data: NumbersResponse;
    try {
      data = await getJson<NumbersResponse>(`/api/numbers?${query(controls)}`);
    } catch (error) {
      replace(
        ctx.main,
        h("h1", { class: "view-title" }, "Numbers"),
        errorBox(error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    if (ctx.signal.aborted) return;

    const results = h("div", { class: "results" });
    const summary = h("p", {
      class: "muted small",
      role: "status",
      "aria-live": "polite",
    });
    const paint = () => {
      summary.textContent = `${plural(data.tasks, "task")} finished in this range · ${rangeWords(data)}`;
      replace(results, body(data));
    };
    const load = async (): Promise<void> => {
      writeAddress(controls);
      try {
        const next = await getJson<NumbersResponse>(
          `/api/numbers?${query(controls)}`,
        );
        if (ctx.signal.aborted) return;
        data = next;
        keepFocus(paint);
      } catch (error) {
        if (ctx.signal.aborted) return;
        replace(
          results,
          errorBox(error instanceof Error ? error.message : String(error)),
        );
      }
    };
    const set =
      <K extends keyof Controls>(key: K) =>
      (value: string) => {
        controls[key] = value as Controls[K];
        void load();
      };

    const toolbar = h(
      "div",
      { class: "toolbar" },
      select("n-range", "Range", controls.range, RANGES, set("range")),
      select(
        "n-factory",
        "Scope",
        controls.factory,
        [
          ["", "All factories together"],
          ...data.factories.map((f): [string, string] => [f.id, f.name]),
        ],
        set("factory"),
      ),
      select("n-split", "Split", controls.split, SPLITS, set("split")),
    );
    replace(
      ctx.main,
      h(
        "div",
        { class: "view-head" },
        h("h1", { class: "view-title" }, "Numbers"),
        summary,
      ),
      toolbar,
      h(
        "p",
        { class: "muted small num-range-note" },
        `${data.definitions.range ?? ""} ${data.definitions.split ?? ""}`,
      ),
      results,
    );
    writeAddress(controls);
    paint();

    let pending = false;
    ctx.onAppend(() => {
      if (pending) return;
      pending = true;
      void load().finally(() => {
        pending = false;
      });
    });
  },
};
