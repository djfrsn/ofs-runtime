/**
 * Measure (`#/measure`): how well each factory's work scores, and what its benchmark runs compared.
 *
 * Read-only, from each factory's own records: the scores in its event log, the agreement record of
 * each scorer, and the benchmark run reports under its folder in `$OFS_HOME`. The page computes no
 * number of its own — every value comes from `/api/measure`, which runs the pure functions of
 * `src/numbers/measure.ts`. A score carries **unvalidated** until its scorer has an agreement
 * record that passes, because an LLM judge is a measurement only after it agrees with a person.
 *
 * Every text here comes from a log or from a run file and is shown as text (`h()` sets
 * `textContent`). The chart is SVG built element by element (`svg.ts`, laid out by
 * `chart-layout.ts`): no HTML string, no library, and the same values stand in a table beside it.
 */
import { getJson } from "../api.js";
import type {
  BenchCellView,
  BenchRunRowView,
  BenchRunView,
  BenchTrialView,
  MeasureResponse,
  ScorerRowView,
  ScoreVerdictView,
} from "../../server/api-types.js";
import { chartLayout } from "../chart-layout.js";
import { h, keepFocus, replace, type Child } from "../dom.js";
import { duration, plural, stamp } from "../format.js";
import { svg, svgText } from "../svg.js";
import { route, type View, type ViewContext } from "../view.js";
import { empty, errorBox } from "../widgets.js";

/** Radius of a point of the chart, in the same units as its viewBox. */
const POINT_R = 5;

const pctText = (value: number | null): string =>
  value === null ? "not reported" : `${Math.round(value * 100)}%`;
/** A benchmark cost, to four decimals as the report of `ofs bench` prints it: these sums are small. */
const usd = (value: number): string => `$${value.toFixed(4)}`;
const costText = (value: number | null): string =>
  value === null ? "not reported" : usd(value);
const msText = (value: number | null): string =>
  value === null ? "not reported" : duration(value);

function section(title: string, id: string, ...children: Child[]): HTMLElement {
  return h(
    "section",
    { class: "measure-section", "aria-labelledby": id },
    h("h2", { id, class: "section-title" }, title),
    ...children,
  );
}

/** Validated or not, as a shape and a word — never a colour alone. */
function stateTag(validated: boolean): HTMLElement {
  return h(
    "span",
    { class: validated ? "tag" : "tag tag-warn" },
    validated ? "validated" : "unvalidated",
  );
}

// ---------------------------------------------------------------------------
// Scorers
// ---------------------------------------------------------------------------

function verdictRow(
  verdict: ScoreVerdictView,
  validated: boolean,
): HTMLElement {
  return h(
    "li",
    { class: "verdict" },
    h(
      "p",
      { class: "verdict-head small" },
      h("span", { class: "chip mono strong" }, verdict.label),
      h("span", { class: "muted" }, verdict.passed ? "pass" : "fail"),
      h("span", { class: "sep" }, "·"),
      h("span", { class: "mono muted" }, verdict.target),
      h("span", { class: "sep" }, "·"),
      h(
        "a",
        {
          href: `#/task/${verdict.taskId}`,
          class: "mono",
          "data-key": `verdict:${verdict.taskId}:${verdict.target}`,
        },
        verdict.taskId,
      ),
      h("span", { class: "muted nowrap" }, stamp(verdict.at)),
      stateTag(validated),
    ),
    h(
      "p",
      { class: "reason" },
      verdict.reason === "" ? "(the judge gave no reason)" : verdict.reason,
    ),
  );
}

function scorerCard(scorer: ScorerRowView): HTMLElement {
  const id = `sc-${scorer.factory.id}-${scorer.slug}`;
  const a = scorer.agreement;
  return h(
    "article",
    {
      class: `scorer-card${scorer.validated ? " is-validated" : ""}`,
      "aria-labelledby": id,
      "data-scorer": `${scorer.factory.id}/${scorer.slug}`,
    },
    h(
      "div",
      { class: "scorer-head" },
      h("h3", { id, class: "scorer-name" }, scorer.name),
      h("span", { class: "mono muted small" }, scorer.slug),
      h("span", { class: "sep" }, "·"),
      h("span", { class: "muted small" }, scorer.factory.name),
      stateTag(scorer.validated),
    ),
    h("p", { class: "muted small scorer-state" }, scorer.state),
    h(
      "p",
      { class: "scorer-rate" },
      h("span", { class: "label" }, "Pass rate"),
      h(
        "span",
        { class: "scorer-rate-value", "data-rate": scorer.slug },
        pctText(scorer.passRate),
      ),
      h(
        "span",
        { class: "muted small" },
        ` over ${plural(scorer.verdicts, "verdict")}${scorer.verdicts > 0 ? ` (${scorer.passed} passed)` : ""}`,
      ),
    ),
    a
      ? h(
          "p",
          { class: "muted small scorer-agreement" },
          `Agreement with a person’s labels: ${a.agreement === null ? "not reported" : pctText(a.agreement)} on n=${a.n}`,
          `, kappa ${a.kappa === null ? "not reported" : a.kappa.toFixed(2)}`,
          a.minSamples !== null || a.minAgreement !== null
            ? ` · thresholds n >= ${a.minSamples ?? "?"}, agreement >= ${pctText(a.minAgreement)}`
            : "",
          a.computedAt !== undefined
            ? ` · computed ${stamp(a.computedAt)}`
            : "",
        )
      : null,
    h(
      "h4",
      { class: "measure-sub" },
      scorer.last.length > 0
        ? `Last ${plural(scorer.last.length, "verdict")}`
        : "Verdicts",
    ),
    scorer.last.length > 0
      ? h(
          "ul",
          { class: "verdicts" },
          scorer.last.map((v) => verdictRow(v, scorer.validated)),
        )
      : h(
          "p",
          { class: "muted" },
          "No score of this scorer is in the log yet.",
        ),
  );
}

// ---------------------------------------------------------------------------
// One benchmark run
// ---------------------------------------------------------------------------

function runLink(
  run: BenchRunRowView,
  shownId: string | undefined,
): HTMLElement {
  const current = run.runId === shownId;
  return h(
    "li",
    { class: `run-row${current ? " is-shown" : ""}` },
    h(
      "a",
      {
        href: `#/measure?run=${run.runId}`,
        class: "mono run-link",
        "data-key": `run:${run.runId}`,
        ...(current ? { "aria-current": "true" } : {}),
      },
      run.runId,
    ),
    h("span", { class: "muted small" }, ` ${run.suite} · ${run.factory.name}`),
    h(
      "span",
      { class: "muted small" },
      run.startedAt !== undefined
        ? ` · ${stamp(run.startedAt)}`
        : " · when it ran is not recorded",
    ),
    run.problem === undefined
      ? h(
          "span",
          { class: "muted small" },
          ` · ${plural(run.configurations, "configuration")}, ${plural(run.tasks, "task")}, ${plural(run.trials, "trial")}`,
        )
      : h("span", { class: "tag tag-warn" }, "report unreadable"),
    run.problem !== undefined
      ? h("p", { class: "muted small reason" }, run.problem)
      : null,
  );
}

function configurationTable(run: BenchRunView): HTMLElement {
  return h(
    "table",
    { class: "num-table bench-table", "data-bench": "configurations" },
    h(
      "caption",
      { class: "sr-only" },
      `Configurations of benchmark run ${run.runId}`,
    ),
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h("th", {}, "Configuration"),
        h("th", {}, "Overrides"),
        h("th", { class: "c-num" }, "Code pass rate"),
        h("th", { class: "c-num" }, "Cost (USD)"),
        h("th", { class: "c-num" }, "Mean duration"),
      ),
    ),
    h(
      "tbody",
      {},
      run.configurations.map((c) =>
        h(
          "tr",
          {},
          h("td", { class: "mono" }, c.name),
          h("td", { class: "small muted" }, c.overrides),
          h(
            "td",
            { class: "c-num" },
            c.notRunReason !== undefined
              ? h("span", {}, "not run")
              : h(
                  "span",
                  {},
                  `${c.pass}/${c.pass + c.fail} (${pctText(c.codePassRate)})`,
                ),
            c.notRunReason !== undefined
              ? h("p", { class: "muted small reason" }, c.notRunReason)
              : null,
          ),
          h(
            "td",
            { class: "c-num" },
            costText(c.costUsd),
            c.costUsd !== null && c.costReported < c.ran
              ? h(
                  "span",
                  { class: "muted small" },
                  ` (${c.costReported} of ${c.ran} trials)`,
                )
              : null,
          ),
          h("td", { class: "c-num" }, msText(c.meanDurationMs)),
        ),
      ),
    ),
  );
}

function trialLine(trial: BenchTrialView, several: boolean): HTMLElement {
  if (!trial.ran) {
    return h(
      "div",
      { class: "bench-cell-trial is-not-run" },
      several
        ? h("span", { class: "muted small" }, `trial ${trial.trial}: `)
        : null,
      h("span", { class: "bench-outcome" }, "not run"),
      h(
        "p",
        { class: "muted small reason" },
        trial.reason ??
          `the report says ${trial.outcome} and that nothing was measured`,
      ),
    );
  }
  return h(
    "div",
    { class: "bench-cell-trial" },
    several
      ? h("span", { class: "muted small" }, `trial ${trial.trial}: `)
      : null,
    h("span", { class: "bench-outcome" }, trial.outcome),
    trial.reason !== undefined
      ? h("p", { class: "muted small reason" }, trial.reason)
      : null,
    h(
      "p",
      { class: "muted small bench-cell-usage" },
      `${msText(trial.durationMs)} · ${costText(trial.costUsd)}`,
    ),
    trial.judge !== undefined
      ? h("p", { class: "muted small" }, `judge: ${trial.judge}`)
      : null,
  );
}

function cellBody(cell: BenchCellView | undefined): Child {
  if (!cell || cell.trials.length === 0) {
    return h(
      "div",
      { class: "bench-cell-trial is-not-run" },
      h("span", { class: "bench-outcome" }, "not run"),
      h(
        "p",
        { class: "muted small reason" },
        "the report holds no trial of this configuration and task",
      ),
    );
  }
  return cell.trials.map((t) => trialLine(t, cell.trials.length > 1));
}

/** The run as a table of configuration (rows) by task (columns). */
function cellTable(run: BenchRunView): HTMLElement {
  const byKey = new Map(
    run.cells.map((c) => [`${c.configuration} ${c.task}`, c]),
  );
  return h(
    "table",
    { class: "num-table bench-table bench-cells", "data-bench": "cells" },
    h(
      "caption",
      { class: "sr-only" },
      `Every trial of benchmark run ${run.runId}, by configuration and task`,
    ),
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h("th", {}, "Configuration"),
        run.tasks.map((t) =>
          h(
            "th",
            {},
            t.slug,
            t.title !== ""
              ? h("span", { class: "muted small bench-task-title" }, t.title)
              : null,
          ),
        ),
      ),
    ),
    h(
      "tbody",
      {},
      run.configurations.map((c) =>
        h(
          "tr",
          {},
          h("th", { class: "mono" }, c.name),
          run.tasks.map((t) =>
            h(
              "td",
              { class: "bench-cell" },
              cellBody(byKey.get(`${c.name} ${t.slug}`)),
            ),
          ),
        ),
      ),
    ),
  );
}

/**
 * Cost against pass rate, one point per configuration, drawn as SVG element by element. A
 * configuration whose cost nobody reported is not a point at zero: it stands under the chart.
 */
function chart(run: BenchRunView): HTMLElement {
  const points = run.chart.points;
  const box = h("div", { class: "chart-box" });
  if (points.length > 0) {
    const layout = chartLayout(points);
    const summary = points
      .map(
        (p) => `${p.configuration}: ${usd(p.costUsd)}, ${pctText(p.passRate)}`,
      )
      .join("; ");
    const canvas = svg("svg", {
      class: "chart-svg",
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: layout.width,
      height: layout.height,
      role: "img",
      "aria-label": `Cost against pass rate, one point per configuration. ${summary}`,
      focusable: "false",
    });
    const axes = svg("g", { class: "chart-axes" });
    for (const tick of layout.yTicks) {
      axes.appendChild(
        svg("line", {
          class: "chart-grid",
          x1: layout.plot.x,
          x2: layout.plot.x + layout.plot.width,
          y1: tick.at,
          y2: tick.at,
        }),
      );
      axes.appendChild(
        svgText(
          layout.plot.x - 8,
          tick.at + 4,
          tick.label,
          "chart-tick",
          "end",
        ),
      );
    }
    for (const tick of layout.xTicks) {
      axes.appendChild(
        svgText(
          tick.at,
          layout.plot.y + layout.plot.height + 16,
          tick.label,
          "chart-tick",
          "middle",
        ),
      );
    }
    axes.appendChild(
      svg("line", {
        class: "chart-axis",
        x1: layout.plot.x,
        x2: layout.plot.x,
        y1: layout.plot.y,
        y2: layout.plot.y + layout.plot.height,
      }),
    );
    axes.appendChild(
      svg("line", {
        class: "chart-axis",
        x1: layout.plot.x,
        x2: layout.plot.x + layout.plot.width,
        y1: layout.plot.y + layout.plot.height,
        y2: layout.plot.y + layout.plot.height,
      }),
    );
    axes.appendChild(
      svgText(
        layout.plot.x + layout.plot.width / 2,
        layout.height - 6,
        "Cost of the trials that reported one (USD)",
        "chart-axis-label",
        "middle",
      ),
    );
    axes.appendChild(
      svgText(
        layout.plot.x - 8,
        layout.plot.y - 6,
        "Code pass rate",
        "chart-axis-label",
        "start",
      ),
    );
    canvas.appendChild(axes);
    const marks = svg("g", { class: "chart-points" });
    for (const point of layout.points) {
      marks.appendChild(
        svg("circle", {
          class: "chart-point",
          cx: point.x,
          cy: point.y,
          r: POINT_R,
          "data-point": point.configuration,
        }),
      );
      marks.appendChild(
        svgText(
          point.x + POINT_R + 4,
          point.y + 4,
          point.configuration,
          "chart-point-label",
          "start",
        ),
      );
    }
    canvas.appendChild(marks);
    box.appendChild(canvas);
  } else {
    box.appendChild(
      h(
        "p",
        { class: "muted" },
        "No configuration of this run reported both a cost and a pass rate, so there is nothing to draw.",
      ),
    );
  }
  if (run.chart.omitted.length > 0) {
    box.appendChild(
      h(
        "ul",
        { class: "chart-omitted small", "data-chart": "omitted" },
        run.chart.omitted.map((o) =>
          h(
            "li",
            {},
            h("span", { class: "mono" }, o.configuration),
            h("span", { class: "muted" }, ` — ${o.reason}`),
          ),
        ),
      ),
    );
  }
  box.appendChild(
    h(
      "table",
      { class: "num-table chart-table", "data-chart": "table" },
      h(
        "caption",
        { class: "chart-caption small muted" },
        "The same values as the chart, as text.",
      ),
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          h("th", {}, "Configuration"),
          h("th", { class: "c-num" }, "Cost (USD)"),
          h("th", { class: "c-num" }, "Code pass rate"),
        ),
      ),
      h(
        "tbody",
        {},
        run.configurations.map((c) =>
          h(
            "tr",
            {},
            h("td", { class: "mono" }, c.name),
            h("td", { class: "c-num" }, costText(c.costUsd)),
            h(
              "td",
              { class: "c-num" },
              c.notRunReason !== undefined
                ? "not run"
                : pctText(c.codePassRate),
            ),
          ),
        ),
      ),
    ),
  );
  return box;
}

function runBlock(run: BenchRunView): HTMLElement {
  return h(
    "div",
    { class: "bench-run", "data-run": run.runId },
    h(
      "div",
      { class: "bench-run-head" },
      h(
        "h3",
        { class: "sub-title" },
        `${run.suite.name} · `,
        h("span", { class: "mono" }, run.runId),
      ),
      h(
        "p",
        { class: "muted small" },
        `Suite ${run.suite.slug} of ${run.factory.name}, target ${run.target}, ${plural(run.trialsPerTask, "trial")} per task`,
        run.startedAt !== undefined ? ` · ${stamp(run.startedAt)}` : "",
        run.endedAt !== undefined ? ` to ${stamp(run.endedAt)}` : "",
      ),
      h(
        "p",
        { class: "muted small" },
        "Every outcome comes from the task’s code checks (exit codes); what an agent claims counts for nothing. The judge verdict is an LLM’s and is always unvalidated.",
      ),
    ),
    h("h4", { class: "measure-sub" }, "Configurations"),
    configurationTable(run),
    h("h4", { class: "measure-sub" }, "Cost against pass rate"),
    chart(run),
    h("h4", { class: "measure-sub" }, "Every trial, by configuration and task"),
    h("div", { class: "table-wrap" }, cellTable(run)),
    h("h4", { class: "measure-sub" }, "The judge"),
    h("p", { class: "muted small", "data-bench": "judge" }, judgeText(run)),
  );
}

/**
 * What the judge did: the verdicts it gave and what it cost, apart from the configurations' cost.
 * The two are counted apart, so a verdict whose adapter reported no cost is still a verdict and a
 * judge turn that gave no label still says what it spent.
 */
function judgeText(run: BenchRunView): string {
  const { verdicts, costUsd, costReported } = run.judge;
  const model =
    run.judgeModel !== undefined ? ` on model ${run.judgeModel}` : "";
  const apart =
    " Kept apart from the configurations’ cost above, never counted in it.";
  const spent =
    costUsd === null
      ? "cost not reported"
      : `cost ${usd(costUsd)} over ${plural(costReported, "judge turn")} that reported one`;
  if (verdicts === 0) {
    return costUsd === null
      ? `No judge verdict was recorded in this run${model}, and no judge turn reported a cost.`
      : `No judge verdict was recorded in this run${model}, but its judge turns ${spent}.${apart}`;
  }
  return `${plural(verdicts, "verdict")}${model}, ${spent}.${apart}`;
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

function body(data: MeasureResponse): HTMLElement {
  const out = h("div", { class: "measure" });
  if (data.scorers.length === 0 && data.runs.length === 0) {
    out.appendChild(
      empty(
        "Nothing has been measured yet",
        "A scorer judges a finished task against a rubric, and a benchmark suite compares configurations on the same tasks. Score a task or run a suite, and what they found appears here.",
        ["ofs score <task>", "ofs bench <suite>"],
      ),
    );
    return out;
  }
  out.appendChild(
    section(
      "Scorers",
      "measure-scorers",
      h(
        "p",
        { class: "muted small measure-note" },
        "One row per scorer of each factory. A scorer is a measurement only once its judge agrees with a person’s labels: until then every score it made carries unvalidated.",
      ),
      data.scorers.length > 0
        ? h("div", { class: "scorer-list" }, data.scorers.map(scorerCard))
        : empty(
            "No scorer has judged anything yet",
            "A scorer judges a task that has completed or failed, against the rubric of its own scorer.md.",
            ["ofs score <task>"],
          ),
    ),
  );
  const runs = section(
    "Benchmarks",
    "measure-benchmarks",
    h(
      "p",
      { class: "muted small measure-note" },
      "Every run under each factory’s own folder, newest first. Choose one to see its configurations, its trials and its cost.",
    ),
  );
  if (data.runs.length === 0) {
    runs.appendChild(
      empty(
        "No benchmark has run here yet",
        "A suite runs every configuration against the same tasks in a clean worktree, and the task’s own checks decide each outcome.",
        ["ofs bench <suite>"],
      ),
    );
  } else {
    runs.appendChild(
      h(
        "ul",
        { class: "run-list", "data-measure": "runs" },
        data.runs.map((r) => runLink(r, data.run?.runId)),
      ),
    );
  }
  if (data.runProblem !== undefined) {
    runs.appendChild(
      errorBox(`Run ${data.runProblem.runId}: ${data.runProblem.message}`),
    );
  }
  if (data.run !== undefined) runs.appendChild(runBlock(data.run));
  out.appendChild(runs);
  return out;
}

export const measureView: View = {
  id: "measure",
  nav: { label: "Measure", href: "#/measure", icon: "measure" },
  match: route(/^\/measure(?:\?(?<query>.*))?$/),
  async render(ctx: ViewContext, params) {
    ctx.setTitle("Measure");
    const asked = new URLSearchParams(params.query ?? "").get("run") ?? "";
    const query = asked === "" ? "" : `?run=${encodeURIComponent(asked)}`;
    const results = h("div", { class: "results" });
    const load = async (): Promise<void> => {
      const data = await getJson<MeasureResponse>(`/api/measure${query}`);
      if (ctx.signal.aborted) return;
      keepFocus(() => replace(results, body(data)));
    };
    replace(
      ctx.main,
      h(
        "div",
        { class: "view-head" },
        h("h1", { class: "view-title" }, "Measure"),
        h(
          "p",
          { class: "muted small" },
          "What each factory’s own records say about its work: the verdicts of its scorers and the benchmark runs that compared its configurations.",
        ),
      ),
      results,
    );
    try {
      await load();
    } catch (error) {
      replace(
        results,
        errorBox(error instanceof Error ? error.message : String(error)),
      );
    }
    // A new score event in any factory shows without a reload, as everywhere else on the page.
    let pending = false;
    ctx.onAppend(() => {
      if (pending) return;
      pending = true;
      void load()
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    });
  },
};
