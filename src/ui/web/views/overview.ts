/**
 * Overview (`#/`): what needs a person (open gates, oldest first, and failed tasks), what runs,
 * and what it cost, per factory; run slots and the runtime process.
 */
import { getJson } from "../api.js";
import type {
  FactoryCardView,
  FailedTaskView,
  GateView,
  OverviewResponse,
  TaskStatus,
} from "../../server/api-types.js";
import { h, keepFocus, replace, srOnly } from "../dom.js";
import { age, costText, plural, statusLabel } from "../format.js";
import { icon, statusIcon } from "../icons.js";
import { route, type View, type ViewContext } from "../view.js";
import { command, empty, errorBox } from "../widgets.js";

/** The question's first line as the heading of the card; any further lines (a proof plan, say) below it, quieter. */
function question(gate: GateView): HTMLElement[] {
  const text = gate.question.trim();
  const cut = text.indexOf("\n");
  const first = cut < 0 ? text : text.slice(0, cut).trim();
  const rest = cut < 0 ? "" : text.slice(cut + 1).trim();
  const out: HTMLElement[] = [
    h(
      "p",
      { class: "gate-question", id: `gq-${gate.id}` },
      first || "(the gate asks no question)",
    ),
  ];
  if (rest) out.push(h("pre", { class: "text-block gate-detail" }, rest));
  return out;
}

export function gateCard(gate: GateView, now: string): HTMLElement {
  const presented = gate.presented.trim();
  return h(
    "article",
    { class: "gate-card", "aria-labelledby": `gq-${gate.id}` },
    h(
      "div",
      { class: "gate-meta" },
      h("span", { class: "gate-pill" }, statusIcon("waiting_gate"), "gate"),
      h("span", { class: "mono" }, gate.gate),
      h("span", { class: "sep" }, "·"),
      h("span", {}, gate.factory.name),
      h("span", { class: "sep" }, "·"),
      h("a", { href: `#/task/${gate.taskId}`, class: "mono" }, gate.taskId),
      h("span", { class: "muted ellipsis gate-task-title" }, gate.taskTitle),
      h(
        "span",
        { class: "gate-age", title: `opened ${gate.openedAt}` },
        `waiting ${age(gate.openedAt, now)}`,
      ),
    ),
    ...question(gate),
    h(
      "div",
      { class: "gate-answers" },
      h(
        "span",
        { class: "label" },
        gate.answers ? "Permitted answers" : "Answer",
      ),
      gate.answers
        ? gate.answers.map((a) => h("span", { class: "chip mono" }, a))
        : h(
            "span",
            { class: "muted" },
            `free text: ${gate.expectedOutputs.trim()}`,
          ),
    ),
    presented !== ""
      ? h(
          "details",
          { class: "presented" },
          h(
            "summary",
            {},
            `What ${gate.mode === "requested" ? "the worker asked" : "the stage presented"}`,
          ),
          h("pre", { class: "text-block" }, presented),
        )
      : null,
    h(
      "div",
      { class: "gate-commands" },
      gate.answerCommands.map((c) => command(c)),
    ),
    h(
      "p",
      { class: "gate-note" },
      icon("person"),
      "Only a person answers a gate, in their own terminal. This page cannot answer.",
    ),
  );
}

/** The exact command that makes a failed task runnable again, with the note that only a person runs it. */
export function retryBlock(taskId: string): HTMLElement {
  return h(
    "div",
    { class: "retry-block" },
    command(`ofs retry ${taskId}`, {
      label: `ofs retry ${taskId} (continue the failed task)`,
    }),
    h(
      "p",
      { class: "gate-note" },
      icon("person"),
      "Only a person retries a task, in their own terminal. This page cannot retry it.",
    ),
  );
}

function failedRow(task: FailedTaskView, now: string): HTMLElement {
  return h(
    "li",
    { class: "failed-row" },
    h(
      "div",
      { class: "failed-head" },
      h(
        "span",
        { class: "status status-failed" },
        statusIcon("failed"),
        h("span", { class: "status-label" }, "failed"),
      ),
      h("a", { href: `#/task/${task.id}`, class: "mono" }, task.id),
      h("span", { class: "muted" }, task.factory.name),
      h("span", { class: "failed-title ellipsis" }, task.title),
      h(
        "span",
        { class: "failed-reason ellipsis", title: task.failureReason ?? "" },
        task.failureReason ?? "no reason recorded",
      ),
      h(
        "span",
        { class: "muted nowrap" },
        task.since ? `${age(task.since, now)} ago` : "",
      ),
    ),
    retryBlock(task.id),
  );
}

const COUNT_ORDER: TaskStatus[] = [
  "running",
  "queued",
  "waiting_gate",
  "failed",
  "completed",
  "cancelled",
];

function factoryCard(f: FactoryCardView): HTMLElement {
  const today = costText(f.cost.today);
  const week = costText(f.cost.week);
  const total = Object.values(f.counts).reduce((a, b) => a + b, 0);
  return h(
    "article",
    { class: "factory-card", "aria-labelledby": `fc-${f.id}` },
    h(
      "header",
      { class: "factory-head" },
      h(
        "h3",
        { id: `fc-${f.id}` },
        h("a", { href: `#/tasks?factory=${encodeURIComponent(f.id)}` }, f.name),
      ),
      h("span", { class: "muted mono small" }, plural(total, "task")),
      // The blueprint of this factory, stage by stage.
      h(
        "a",
        { href: `#/factory/${encodeURIComponent(f.id)}`, class: "card-link" },
        icon("map", 12),
        "Map",
        srOnly(` of ${f.name}`),
      ),
    ),
    h(
      "p",
      { class: "repos mono small" },
      f.repositories.length ? f.repositories.join("  ") : "no repositories",
    ),
    f.fresh
      ? h(
          "div",
          { class: "fresh" },
          h("p", { class: "muted" }, "No task yet. Start one in a terminal:"),
          command(`ofs run --factory ${f.name} "<request>"`),
        )
      : null,
    f.fresh
      ? null
      : h(
          "ul",
          { class: "counts" },
          COUNT_ORDER.map((s) =>
            h(
              "li",
              {
                class: `count count-${s}${f.counts[s] === 0 ? " is-zero" : ""}`,
              },
              h(
                "a",
                {
                  href: `#/tasks?factory=${encodeURIComponent(f.id)}&status=${s}`,
                },
                h("span", { class: "count-n" }, String(f.counts[s])),
                h(
                  "span",
                  { class: "count-label" },
                  statusIcon(s),
                  statusLabel(s),
                  srOnly(` in ${f.name}`),
                ),
              ),
            ),
          ),
        ),
    h(
      "div",
      { class: "factory-foot" },
      h(
        "span",
        { class: f.openGates > 0 ? "needs" : "muted" },
        plural(f.openGates, "open gate"),
      ),
      h(
        "span",
        { class: "cost-pair" },
        h("span", { class: "label" }, "today"),
        h("span", { class: "cost-v", title: today.note ?? "" }, today.main),
        today.note && f.cost.today.notReported > 0
          ? h(
              "span",
              { class: "cost-note" },
              `${f.cost.today.notReported} not reported`,
            )
          : null,
      ),
      h(
        "span",
        { class: "cost-pair" },
        h("span", { class: "label" }, "7 days"),
        h("span", { class: "cost-v", title: week.note ?? "" }, week.main),
        week.note && f.cost.week.notReported > 0
          ? h(
              "span",
              { class: "cost-note" },
              `${f.cost.week.notReported} not reported`,
            )
          : null,
      ),
    ),
  );
}

function render(ctx: ViewContext, data: OverviewResponse): void {
  const { main } = ctx;
  if (data.registered === 0) {
    replace(
      main,
      h("h1", { class: "view-title" }, "Overview"),
      empty(
        "No factory is registered on this machine",
        "Register a factory folder, then hand it a task. The control room shows every registered factory of this $OFS_HOME.",
        ["ofs register <path-to-factory>", 'ofs run "<what you want done>"'],
      ),
    );
    return;
  }
  const needs = data.gates.length + data.failed.length;
  const machine = data.machine;
  // Whether anything is running the tasks is as plain as the heading: it decides whether what the
  // page shows is moving at all.
  const runtimeState = h(
    "p",
    {
      class: `runtime-state ${machine.runtimeAlive ? "is-alive" : "is-stopped"}`,
      role: "status",
    },
    machine.runtimeAlive ? statusIcon("running") : statusIcon("queued"),
    h(
      "strong",
      {},
      machine.runtimeAlive
        ? "runtime process running"
        : "no runtime process: queued and running tasks will not move",
    ),
  );
  const children: Array<Node | null> = [
    h(
      "div",
      { class: "view-head" },
      h("h1", { class: "view-title" }, "Overview"),
      runtimeState,
      h(
        "p",
        { class: "machine" },
        h(
          "span",
          {},
          h("strong", {}, `${machine.slotsUsed} of ${machine.limit}`),
          " run slots in use",
        ),
      ),
    ),
  ];
  const running = data.factories.reduce((n, f) => n + f.counts.running, 0);
  if (!machine.runtimeAlive && (data.queued > 0 || running > 0)) {
    const stalled = [
      data.queued > 0 ? plural(data.queued, "queued task") : "",
      running > 0 ? plural(running, "running task") : "",
    ]
      .filter(Boolean)
      .join(" and ");
    children.push(
      h(
        "div",
        { class: "callout" },
        h(
          "p",
          {},
          h("strong", {}, `${stalled} will not move`),
          " until a runtime process runs them. Start one in a terminal:",
        ),
        command("ofs start"),
      ),
    );
  }
  // The count says what it counts, in the same words as the two lists under it and as the
  // navigation's badge ("open gates"), so no number stands on its own.
  const parts = [
    plural(data.gates.length, "open gate"),
    plural(data.failed.length, "failed task"),
  ];
  const strip = h(
    "section",
    {
      class: `needs-you${needs === 0 ? " is-clear" : ""}`,
      "aria-labelledby": "needs-title",
    },
    h(
      "h2",
      { id: "needs-title", class: "section-title" },
      needs > 0
        ? h("span", { class: "needs-mark", "aria-hidden": "true" })
        : null,
      "Needs you",
      h(
        "span",
        { class: "count-badge", title: parts.join(" · ") },
        String(needs),
      ),
      h("span", { class: "count-what muted" }, parts.join(" · ")),
      // The inbox holds the same gates with the task's request, outputs, commits and evidence.
      h(
        "a",
        { href: "#/inbox", class: "section-link" },
        data.gates.length > 0
          ? `Open ${plural(data.gates.length, "gate")} in the inbox`
          : "Inbox",
        icon("chevron", 12),
      ),
    ),
  );
  if (needs === 0)
    strip.appendChild(
      h(
        "p",
        { class: "muted" },
        "Nothing waits for you: no open gate, no failed task.",
      ),
    );
  if (data.gates.length > 0)
    strip.appendChild(
      h(
        "div",
        { class: "gate-list" },
        data.gates.map((g) => gateCard(g, data.now)),
      ),
    );
  if (data.failed.length > 0) {
    strip.appendChild(
      h("h3", { class: "sub-title" }, `Failed tasks (${data.failed.length})`),
    );
    strip.appendChild(
      h(
        "ul",
        { class: "failed-list" },
        data.failed.map((t) => failedRow(t, data.now)),
      ),
    );
  }
  children.push(strip);
  children.push(
    h(
      "section",
      { "aria-labelledby": "factories-title" },
      h(
        "h2",
        { id: "factories-title", class: "section-title" },
        "Factories",
        h("span", { class: "count-badge" }, String(data.factories.length)),
      ),
      data.factories.length > 0
        ? h("div", { class: "factory-grid" }, data.factories.map(factoryCard))
        : null,
    ),
  );
  if (data.problems.length > 0) {
    children.push(
      h(
        "section",
        { class: "problems", "aria-labelledby": "problems-title" },
        h("h2", { id: "problems-title", class: "section-title" }, "Not shown"),
        h(
          "ul",
          {},
          data.problems.map((p) =>
            h(
              "li",
              {},
              h("strong", {}, p.name),
              " ",
              h("span", { class: "muted" }, p.message),
              p.kind === "missing"
                ? [
                    " — start a task: ",
                    h("code", {}, `ofs run --factory ${p.name} "<request>"`),
                  ]
                : null,
            ),
          ),
        ),
      ),
    );
  }
  replace(main, ...children);
}

let lastShown = "";

async function load(ctx: ViewContext): Promise<void> {
  const data = await getJson<OverviewResponse>("/api/overview");
  if (ctx.signal.aborted) return;
  // A refresh that changes nothing but the clock leaves the page (and the focus) alone.
  const shown = JSON.stringify({ ...data, now: "" });
  if (shown === lastShown && ctx.main.querySelector(".view-title")) return;
  lastShown = shown;
  keepFocus(() => render(ctx, data));
}

export const overviewView: View = {
  id: "overview",
  nav: { label: "Overview", href: "#/", icon: "dot" },
  match: route(/^\/$/),
  async render(ctx) {
    ctx.setTitle("Overview");
    lastShown = "";
    try {
      await load(ctx);
    } catch (error) {
      replace(
        ctx.main,
        errorBox(error instanceof Error ? error.message : String(error)),
      );
    }
    let pending = false;
    ctx.onAppend(() => {
      if (pending) return;
      pending = true;
      void load(ctx)
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    });
  },
};
