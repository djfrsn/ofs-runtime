/**
 * One task (`#/task/<id>`, `#/task/<id>/e-<event-id>`): the header (request, status and what it
 * means, position, workspace, commits, duration, tokens, cost) and the timeline of its log,
 * grouped by stage visit, filterable by kind, loaded page by page and rendered incrementally.
 */
import { enc, getJson } from "../api.js";
import type {
  EventsPageResponse,
  EventView,
  StageVisitView,
  TaskDetailView,
  TaskResponse,
  TurnInProgressView,
} from "../../server/api-types.js";
import { h, keepFocus, later, replace } from "../dom.js";
import {
  age,
  clock,
  costText,
  duration,
  plural,
  shortSha,
  stamp,
  tokens,
} from "../format.js";
import { icon } from "../icons.js";
import {
  eventItem,
  Grouper,
  KINDS,
  kindOf,
  runningTurnNote,
  type Group,
  type Kind,
  type TimelineContext,
} from "../timeline.js";
import { route, type View, type ViewContext } from "../view.js";
import {
  errorBox,
  kv,
  runningWithoutRuntime,
  statusBadge,
} from "../widgets.js";
import { gateCard, retryBlock } from "./overview.js";

/** What `Duration` measures, in the header and in its tooltip. */
const DURATION_MEANING =
  "wall time from the task’s creation to its terminal event, waiting included";

const PAGE = 1000;
const CHUNK = 250;

function header(task: TaskDetailView, now: string): HTMLElement {
  const cost = costText(task.cost);
  const request = h("p", { class: "request" }, task.request);
  const long = task.request.length > 400 || task.request.split("\n").length > 6;
  const toggle = long
    ? h(
        "button",
        { type: "button", class: "btn-quiet", "aria-expanded": "false" },
        "Show the whole request",
      )
    : null;
  if (long) request.classList.add("clamped");
  toggle?.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", open ? "false" : "true");
    request.classList.toggle("clamped", open);
    toggle.textContent = open ? "Show the whole request" : "Show less";
  });
  const position = [
    task.position.scopes.join(" › "),
    task.position.phase,
    task.position.stage,
  ]
    .filter(Boolean)
    .join(" · ");
  const repos =
    task.repositories.length > 0
      ? task.repositories.map((r) =>
          h(
            "div",
            { class: "repo" },
            h("span", { class: "mono strong" }, r.repository),
            " ",
            h("span", { class: "mono" }, r.branch),
            h(
              "span",
              { class: "mono muted" },
              ` base ${shortSha(r.baseCommit)} → head ${shortSha(r.headCommit)}`,
            ),
            r.present
              ? null
              : h(
                  "span",
                  { class: "muted" },
                  " (worktree removed; the branch is kept)",
                ),
          ),
        )
      : h(
          "span",
          { class: "muted" },
          "no git worktree (a plain folder, or not started)",
        );
  return h(
    "section",
    { class: "task-head", "aria-labelledby": "task-title" },
    h(
      "p",
      { class: "crumbs small" },
      h("a", { href: "#/tasks" }, "Tasks"),
      " / ",
      h(
        "a",
        { href: `#/tasks?factory=${encodeURIComponent(task.factory.id)}` },
        task.factory.name,
      ),
    ),
    h(
      "div",
      { class: "task-title-row" },
      h("h1", { id: "task-title", class: "mono" }, task.id),
      statusBadge(task.status, {
        meaning: true,
        ...(runningWithoutRuntime(task.status, task.runtimeAlive)
          ? { stale: true }
          : {}),
      }),
    ),
    request,
    toggle,
    task.failureReason
      ? h(
          "p",
          { class: "failure" },
          icon("error"),
          h("strong", {}, "Failed: "),
          task.failureReason,
        )
      : null,
    task.status === "failed" ? retryBlock(task.id) : null,
    kv([
      ["Position", h("span", { class: "mono" }, position || "—")],
      ["Workspace", h("span", { class: "mono path" }, task.workspace)],
      ["Repositories", repos],
      ["Created", `${stamp(task.createdAt)} (${age(task.createdAt, now)} ago)`],
      [
        "In status",
        `${age(task.statusSince, now)}${task.statusSince ? ` since ${stamp(task.statusSince)}` : ""}`,
      ],
      [
        "Duration",
        h(
          "span",
          {},
          duration(task.durationMs),
          h("span", { class: "muted small" }, ` · ${DURATION_MEANING}`),
        ),
        DURATION_MEANING,
      ],
      [
        "Tokens",
        task.cost.inputTokens === null && task.cost.outputTokens === null
          ? h("span", { class: "cost-missing" }, "not reported")
          : `${tokens(task.cost.inputTokens)} in / ${tokens(task.cost.outputTokens)} out`,
      ],
      [
        "Cost",
        h(
          "span",
          {},
          h(
            "span",
            { class: task.cost.usd === null ? "cost-missing" : "strong" },
            cost.main,
          ),
          cost.note ? h("span", { class: "muted" }, ` · ${cost.note}`) : null,
        ),
      ],
      [
        "Rework",
        task.rework > 0
          ? `${task.rework} (${Object.entries(task.visits)
              .filter(([, v]) => v > 1)
              .map(([s, v]) => `${s} ×${v}`)
              .join(", ")})`
          : "none",
      ],
      ["Events", String(task.eventCount)],
    ]),
  );
}

/** One check of a stage visit: the result that stood, and the one before it when they differ. */
function visitCheck(check: StageVisitView["checks"][number]): HTMLElement {
  return h(
    "li",
    { class: `visit-check${check.passed ? " is-pass" : " is-fail"}` },
    icon(check.passed ? "check-ran" : "error", 12),
    h("span", { class: "mono" }, check.name),
    // The final result first, then what it was before, so a check that failed and then passed
    // shows both and neither is hidden.
    h("span", { class: "strong" }, check.passed ? "passed" : "failed"),
    check.failedBefore
      ? h(
          "span",
          { class: "muted small" },
          `after failing earlier in this visit (${plural(check.runs, "run")})`,
        )
      : null,
  );
}

function visitWho(visit: StageVisitView): HTMLElement {
  if (visit.reviewer) {
    const r = visit.reviewer;
    return h(
      "span",
      { class: "visit-who" },
      h("span", { class: "mono" }, visit.worker ?? "?"),
      h("span", { class: "muted" }, " reviewed by "),
      h("span", { class: "mono" }, `${r.adapter} / ${r.model}`),
      h(
        "span",
        { class: "muted small" },
        ` · the review policy chose it${r.independence !== undefined ? `: ${r.independence}` : ""}${r.escalated === true ? ", escalated for high risk" : ""}`,
      ),
    );
  }
  const on =
    visit.adapter !== undefined && visit.model !== undefined
      ? `${visit.adapter} / ${visit.model}`
      : (visit.model ?? visit.adapter);
  return h(
    "span",
    { class: "visit-who" },
    h("span", { class: "mono" }, visit.worker ?? "?"),
    h("span", { class: "muted" }, " on "),
    on !== undefined
      ? h("span", { class: "mono" }, on)
      : h("span", { class: "muted" }, "an adapter the log does not name"),
  );
}

/**
 * One row per stage visit, above the timeline: who ran it, what its checks decided in the end,
 * what it cost, and a link that scrolls the timeline to that visit (loading that part of the log
 * if it has not come in yet).
 */
function stageSummary(task: TaskDetailView): HTMLElement {
  const section = h(
    "section",
    { class: "stage-summary", "aria-labelledby": "stage-summary-title" },
    h(
      "h2",
      { id: "stage-summary-title", class: "section-title" },
      "Stages",
      h(
        "span",
        { class: "count-badge", title: "stage visits" },
        String(task.stageVisits.length),
      ),
      h(
        "span",
        { class: "count-what muted" },
        plural(task.stageVisits.length, "stage visit"),
      ),
    ),
  );
  if (task.stageVisits.length === 0) {
    section.appendChild(
      h("p", { class: "muted" }, "This task has entered no stage yet."),
    );
    return section;
  }
  const list = h("ol", { class: "visit-list" });
  for (const visit of task.stageVisits) {
    const cost = costText(visit.cost);
    list.appendChild(
      h(
        "li",
        { class: `visit-row${(visit.visit ?? 1) > 1 ? " is-rework" : ""}` },
        h(
          "div",
          { class: "visit-head" },
          visit.eventId !== undefined
            ? h(
                "a",
                {
                  href: `#/task/${task.id}/e-${visit.eventId}`,
                  class: "mono strong visit-link",
                  "data-key": `visit:${visit.stage}:${visit.visit}`,
                },
                visit.stage,
              )
            : h("span", { class: "mono strong" }, visit.stage),
          h(
            "span",
            { class: `visit${visit.visit > 1 ? " is-rework" : ""}` },
            `visit ${visit.visit}`,
            visit.visit > 1 ? [" · ", icon("kickback", 11), " rework"] : null,
          ),
          visitWho(visit),
          h(
            "span",
            { class: "visit-cost" },
            h(
              "span",
              { class: visit.cost.usd === null ? "cost-missing" : "" },
              cost.main,
            ),
            cost.note !== undefined
              ? h("span", { class: "muted small" }, ` · ${cost.note}`)
              : null,
          ),
          h(
            "span",
            { class: "muted small nowrap" },
            `${clock(visit.startedAt)}${visit.endedAt !== undefined ? `–${clock(visit.endedAt)}` : " · not ended"}`,
          ),
        ),
        visit.reviewSkipped !== undefined
          ? h(
              "p",
              { class: "muted small" },
              `No reviewer turn: ${visit.reviewSkipped}`,
            )
          : null,
        visit.checks.length > 0
          ? h("ul", { class: "visit-checks" }, visit.checks.map(visitCheck))
          : h("p", { class: "muted small" }, "No check ran in this visit."),
      ),
    );
  }
  section.appendChild(list);
  section.appendChild(
    h(
      "p",
      { class: "muted small" },
      "Cost is the cost of the stage’s own turns; an edge choice, a gate decision and a judge are counted on the task, not on the stage.",
    ),
  );
  return section;
}

function groupHead(group: Group): HTMLElement {
  if (group.kind === "task")
    return h(
      "div",
      { class: "group-head" },
      h("span", { class: "group-name" }, "Task"),
      h("span", { class: "muted small" }, "created, before the first stage"),
    );
  if (group.kind === "scoring")
    return h(
      "div",
      { class: "group-head" },
      h("span", { class: "group-name" }, "Scoring"),
      h(
        "span",
        { class: "muted small" },
        "judges after the run; they do not change the task",
      ),
    );
  const rework = (group.visit ?? 1) > 1;
  return h(
    "div",
    { class: "group-head" },
    h("span", { class: "group-name mono" }, group.stage ?? "?"),
    h(
      "span",
      { class: `visit${rework ? " is-rework" : ""}` },
      `visit ${group.visit ?? "?"}`,
      rework ? [" · ", icon("kickback", 11), " rework"] : null,
    ),
    h(
      "span",
      { class: "muted small" },
      [group.worker, group.mode === "child" ? "child run" : null]
        .filter(Boolean)
        .join(" · "),
    ),
  );
}

class Timeline {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  /** The foot of the timeline: the turn in flight, when there is one. */
  private readonly live: HTMLElement;
  private readonly grouper = new Grouper();
  private readonly groupEls = new Map<
    string,
    {
      section: HTMLElement;
      items: HTMLElement;
      span: HTMLElement;
      count: number;
    }
  >();
  private readonly counts = new Map<Kind, number>();
  private readonly chipEls = new Map<Kind, HTMLButtonElement>();
  private queue: EventView[] = [];
  private draining = false;
  readonly ids = new Set<string>();
  lastSeq = 0;
  onDrained: (() => void) | undefined;
  /** Set when every page of the log has been fetched. */
  loaded = false;

  constructor(
    private readonly ctx: TimelineContext,
    private readonly signal: AbortSignal,
  ) {
    this.list = h("div", { class: "groups" });
    const chips = h("div", {
      class: "chips",
      role: "group",
      "aria-label": "Show events of these kinds",
    });
    for (const k of KINDS) {
      const chip = h(
        "button",
        {
          type: "button",
          class: `chip-toggle${k.hidden ? "" : " on"}`,
          "aria-pressed": k.hidden ? "false" : "true",
          "data-kind": k.kind,
        },
        icon(k.icon, 12),
        h("span", {}, k.label),
        h("span", { class: "chip-count" }, "0"),
      );
      chip.addEventListener("click", () => this.toggle(k.kind));
      this.chipEls.set(k.kind, chip);
      chips.appendChild(chip);
      if (k.hidden) this.list.classList.add(`hide-${k.kind}`);
    }
    this.live = h("div", { class: "turn-live" });
    this.root = h(
      "section",
      { class: "timeline", "aria-labelledby": "timeline-title" },
      h(
        "div",
        { class: "timeline-head" },
        h("h2", { id: "timeline-title", class: "section-title" }, "Timeline"),
        chips,
      ),
      this.list,
      this.live,
    );
  }

  /** Shows or clears the note about the turn in flight (nothing when the task has none). */
  setRunningTurn(turn: TurnInProgressView | undefined, now: string): void {
    replace(this.live, turn ? runningTurnNote(turn, now) : null);
  }

  toggle(kind: Kind, on?: boolean): void {
    const chip = this.chipEls.get(kind);
    const show = on ?? !(chip?.classList.contains("on") ?? true);
    chip?.classList.toggle("on", show);
    chip?.setAttribute("aria-pressed", show ? "true" : "false");
    this.list.classList.toggle(`hide-${kind}`, !show);
  }

  add(events: EventView[]): void {
    for (const e of events) {
      if (this.ids.has(e.id)) continue;
      this.ids.add(e.id);
      this.lastSeq = Math.max(this.lastSeq, e.seq);
      this.queue.push(e);
    }
    if (!this.draining) this.drain();
  }

  /** Renders queued events in chunks, so a long log never blocks the page. */
  private drain(): void {
    if (this.signal.aborted) return;
    this.draining = true;
    const batch = this.queue.splice(0, CHUNK);
    const touched = new Set<string>();
    for (const e of batch) {
      const { group } = this.grouper.add(e);
      let el = this.groupEls.get(group.key);
      if (!el) {
        const items = h("ol", { class: "events" });
        const span = h("span", { class: "group-span muted small mono" });
        const section = h(
          "section",
          { class: `group group-${group.kind}` },
          h("div", { class: "group-bar" }, groupHead(group), span),
          items,
        );
        el = { section, items, span, count: 0 };
        this.groupEls.set(group.key, el);
        this.list.appendChild(section);
      }
      el.items.appendChild(eventItem(this.ctx, e));
      el.count += 1;
      touched.add(group.key);
      const kind = kindOf(e);
      this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
    }
    for (const key of touched) {
      const group = this.grouper.groups.find((g) => g.key === key);
      const el = this.groupEls.get(key);
      if (!group || !el) continue;
      const first = group.events[0]?.time;
      const last = group.events[group.events.length - 1]?.time;
      el.span.textContent = `${clock(first)}–${clock(last)} · ${plural(el.count, "event")}`;
    }
    for (const [kind, chip] of this.chipEls) {
      const n = this.counts.get(kind) ?? 0;
      const c = chip.querySelector(".chip-count");
      if (c) c.textContent = String(n);
      chip.classList.toggle("is-empty", n === 0);
    }
    if (this.queue.length > 0) later(() => this.drain());
    else {
      this.draining = false;
      this.onDrained?.();
    }
  }

  get pending(): boolean {
    return this.draining || this.queue.length > 0;
  }

  /** The whole log is in and rendered: an event not on the page is not in this task. */
  get done(): boolean {
    return this.loaded && !this.pending;
  }
}

/** Scrolls to an event, shows its kind if hidden, and focuses it. Returns false when it is not rendered yet. */
function reveal(timeline: Timeline, eventId: string): boolean {
  const el = document.getElementById(`e-${eventId}`);
  if (!el) return false;
  const kind = el.dataset.kind as Kind | undefined;
  if (kind) timeline.toggle(kind, true);
  document
    .querySelectorAll(".ev.is-target")
    .forEach((x) => x.classList.remove("is-target"));
  el.classList.add("is-target");
  el.scrollIntoView({ block: "center" });
  el.focus({ preventScroll: true });
  return true;
}

let current:
  | { taskId: string; timeline: Timeline; pending?: string }
  | undefined;

export const taskView: View = {
  id: "task",
  navGroup: "tasks",
  match: route(
    /^\/task\/(?<id>t-[a-z0-9]{4,16})(?:\/(?<event>e-e-[a-z0-9]{4,32}))?$/,
  ),
  update: (params) => revealInCurrent(params.id ?? "", params.event?.slice(2)),
  async render(ctx: ViewContext, params) {
    const taskId = params.id ?? "";
    const target = params.event?.slice(2);
    ctx.setTitle(taskId);
    let data: TaskResponse;
    try {
      data = await getJson<TaskResponse>(`/api/task/${enc(taskId)}`);
    } catch (error) {
      replace(
        ctx.main,
        h("p", { class: "crumbs small" }, h("a", { href: "#/tasks" }, "Tasks")),
        errorBox(error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    if (ctx.signal.aborted) return;
    const openGates = new Map(
      data.task.openGates.map((g) => [g.id, g.answerCommands]),
    );
    const tctx: TimelineContext = { taskId, openGates };
    const timeline = new Timeline(tctx, ctx.signal);
    current = { taskId, timeline };
    const head = h("div", {}, header(data.task, data.now));
    const gates = h(
      "div",
      { class: "task-gates" },
      data.task.openGates.map((g) => gateCard(g, data.now)),
    );
    const stages = h("div", {}, stageSummary(data.task));
    const progress = h(
      "p",
      { class: "muted small", role: "status" },
      `Loading ${plural(data.task.eventCount, "event")}…`,
    );
    replace(ctx.main, head, gates, stages, timeline.root, progress);
    timeline.setRunningTurn(data.task.turnInProgress, data.now);

    if (target !== undefined && current) current.pending = target;
    // Each page of the log is tried against the event we are looking for: a link into a part that
    // has not loaded yet shows as soon as that part is rendered.
    timeline.onDrained = () => {
      const want = current?.pending;
      if (want !== undefined && current && reveal(timeline, want))
        delete current.pending;
    };
    // Load the log page by page; each page is rendered in chunks while the next one loads.
    let after = 0;
    for (;;) {
      let page: EventsPageResponse;
      try {
        page = await getJson<EventsPageResponse>(
          `/api/task/${enc(taskId)}/events?after=${after}&limit=${PAGE}`,
        );
      } catch (error) {
        progress.textContent = `Could not load the log: ${error instanceof Error ? error.message : String(error)}`;
        return;
      }
      if (ctx.signal.aborted) return;
      timeline.add(page.events);
      after = page.next;
      progress.textContent = page.done
        ? ""
        : `Loaded ${timeline.ids.size} of ${plural(page.total, "event")}…`;
      if (page.done) break;
    }
    timeline.loaded = true;

    let pending = false;
    ctx.onAppend((messages) => {
      if (messages.length > 0 && !messages.some((m) => m.taskId === taskId))
        return;
      if (pending) return;
      pending = true;
      void (async () => {
        try {
          const page = await getJson<EventsPageResponse>(
            `/api/task/${enc(taskId)}/events?after=${timeline.lastSeq}&limit=${PAGE}`,
          );
          const next = await getJson<TaskResponse>(`/api/task/${enc(taskId)}`);
          if (ctx.signal.aborted) return;
          openGates.clear();
          for (const g of next.task.openGates)
            openGates.set(g.id, g.answerCommands);
          keepFocus(() => {
            replace(head, header(next.task, next.now));
            replace(
              gates,
              next.task.openGates.map((g) => gateCard(g, next.now)),
            );
            replace(stages, stageSummary(next.task));
            timeline.setRunningTurn(next.task.turnInProgress, next.now);
          });
          timeline.add(page.events);
        } catch {
          // the next append tries again
        } finally {
          pending = false;
        }
      })();
    });
  },
};

/**
 * Same task, another event: scroll to it without reloading the page. An event whose part of the
 * log has not been rendered yet is remembered, and revealed as soon as it is: the page is loading
 * the whole log anyway, so rebuilding the view would only start that over.
 */
export function revealInCurrent(
  taskId: string,
  eventId: string | undefined,
): boolean {
  if (!current || current.taskId !== taskId) return false;
  if (eventId === undefined) return true;
  if (reveal(current.timeline, eventId)) {
    delete current.pending;
    return true;
  }
  current.pending = eventId;
  return !current.timeline.done;
}
