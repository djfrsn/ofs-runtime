/**
 * Inbox (`#/inbox`): every open gate of every factory, oldest first, with everything a person
 * needs to answer it — the question as it was presented, the permitted answers, the task's
 * request, the accepted outputs of the stage, the commits with their changed paths, the task's
 * evidence sheet in a sandboxed frame, and the exact `ofs answer` command for each answer with a
 * copy button. Below them, the answered gates, most recent first, in pages.
 *
 * Nothing here answers a gate: the page is read-only and says so on every card. Every text comes
 * from the event log and is shown as text (`h()` sets `textContent`); the evidence sheet is its
 * own document in a frame with an empty `sandbox` attribute, under its own policy.
 */
import { enc, getJson } from "../api.js";
import type {
  AnsweredGateView,
  CommitView,
  InboxCountResponse,
  InboxGateView,
  InboxResponse,
} from "../../server/api-types.js";
import { h, keepFocus, replace, sandboxedFrame } from "../dom.js";
import { actor, age, plural, shortSha, stamp } from "../format.js";
import { icon, statusIcon } from "../icons.js";
import { route, type View, type ViewContext } from "../view.js";
import { command, empty, errorBox, whoBadge } from "../widgets.js";

/** Answered gates per page; more load on demand. */
const PAGE = 20;
/** Changed paths listed per commit before the rest are counted. */
const PATHS = 12;

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/**
 * A block of log text, shown as text. It scrolls when it is long, so it takes `tabindex="0"`:
 * a scrollable region must be reachable with the keyboard.
 */
function block(text: string, label: string, extra = ""): HTMLElement {
  return h(
    "pre",
    {
      class: `text-block${extra ? ` ${extra}` : ""}`,
      tabindex: 0,
      role: "group",
      "aria-label": label,
    },
    text,
  );
}

/** The question as the gate presented it: its first line as the heading, the rest below it. */
function question(gate: InboxGateView): HTMLElement[] {
  const text = gate.question.trim();
  const cut = text.indexOf("\n");
  const first = cut < 0 ? text : text.slice(0, cut).trim();
  const rest = cut < 0 ? "" : text.slice(cut + 1).trim();
  const out: HTMLElement[] = [
    h(
      "h3",
      { class: "gate-question", id: `iq-${gate.id}` },
      first || "(the gate asks no question)",
    ),
  ];
  if (rest)
    out.push(
      block(
        rest,
        `The rest of the question of gate ${gate.gate}`,
        "gate-detail",
      ),
    );
  return out;
}

function commitRow(c: CommitView): HTMLElement {
  const extra = c.pathCount - c.paths.length;
  return h(
    "li",
    { class: "inbox-commit" },
    h(
      "p",
      { class: "inbox-commit-head small" },
      h("span", { class: "mono strong" }, shortSha(c.commit)),
      h("span", { class: "muted" }, ` ${c.repository}`),
      c.stage
        ? h(
            "span",
            { class: "muted" },
            ` · stage ${c.stage}${c.visit !== undefined ? `, visit ${c.visit}` : ""}`,
          )
        : null,
      h("span", { class: "muted" }, ` · ${plural(c.pathCount, "file")}`),
      c.at ? h("span", { class: "muted" }, ` · ${stamp(c.at)}`) : null,
    ),
    h(
      "ul",
      { class: "paths mono small" },
      c.paths.slice(0, PATHS).map((p) => h("li", {}, p)),
      c.paths.length > PATHS
        ? h("li", { class: "muted" }, `… ${c.paths.length - PATHS} more`)
        : null,
      extra > 0
        ? h("li", { class: "muted" }, `${extra} more not listed in the log`)
        : null,
    ),
  );
}

/** The slot for the task's evidence sheet: the sheet in a sandboxed frame, or why there is none. */
function evidence(gate: InboxGateView): HTMLElement {
  const slot = h(
    "section",
    { class: "sheet-slot", "aria-labelledby": `is-${gate.id}` },
    h("h4", { id: `is-${gate.id}`, class: "inbox-sub" }, "Evidence sheet"),
  );
  if (!gate.evidence.sheet) {
    slot.appendChild(h("p", { class: "muted" }, gate.evidence.reason));
    return slot;
  }
  slot.appendChild(
    h(
      "p",
      { class: "muted small" },
      "Made by the runtime from this task’s log. It runs no script and loads nothing.",
    ),
  );
  slot.appendChild(
    sandboxedFrame(
      `/api/task/${enc(gate.taskId)}/sheet`,
      `Evidence sheet of task ${gate.taskId}`,
    ),
  );
  slot.appendChild(
    h(
      "p",
      { class: "muted small" },
      "The same sheet as a file: ",
      h("code", { class: "mono" }, `ofs evidence ${gate.taskId}`),
    ),
  );
  return slot;
}

function fold(title: string, body: HTMLElement): HTMLElement {
  return h(
    "details",
    { class: "fold inbox-fold" },
    h("summary", {}, title),
    body,
  );
}

export function openGateCard(gate: InboxGateView, now: string): HTMLElement {
  const presented = gate.presented.trim();
  return h(
    "article",
    { class: "gate-card inbox-card", "aria-labelledby": `iq-${gate.id}` },
    h(
      "div",
      { class: "gate-meta" },
      h(
        "span",
        { class: "gate-pill" },
        statusIcon("waiting_gate"),
        "open gate",
      ),
      h("span", { class: "mono" }, gate.gate),
      h("span", { class: "sep" }, "·"),
      h("span", {}, gate.factory.name),
      h("span", { class: "sep" }, "·"),
      h("span", { class: "mono muted" }, `stage ${gate.stage}`),
      h("span", { class: "sep" }, "·"),
      h("a", { href: `#/task/${gate.taskId}`, class: "mono" }, gate.taskId),
      h(
        "span",
        { class: "gate-age", title: `opened ${stamp(gate.openedAt)}` },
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
    h(
      "div",
      { class: "gate-commands" },
      h("p", { class: "small strong" }, "Answer it in your own terminal:"),
      gate.answerCommands.map((c) =>
        command(c, {
          label: `${c} (gate ${gate.gate} of task ${gate.taskId})`,
        }),
      ),
    ),
    h(
      "p",
      { class: "gate-note" },
      icon("person"),
      "Only a person answers a gate, in their own terminal. This page cannot answer.",
    ),
    h(
      "div",
      { class: "inbox-detail" },
      h(
        "section",
        { class: "inbox-block" },
        h("h4", { class: "inbox-sub" }, "The request"),
        block(
          gate.request || "(empty request)",
          `Request of task ${gate.taskId}`,
        ),
      ),
      presented !== ""
        ? h(
            "section",
            { class: "inbox-block" },
            h(
              "h4",
              { class: "inbox-sub" },
              gate.mode === "requested"
                ? "What the worker asked"
                : "What the stage presented",
            ),
            block(presented, `What gate ${gate.gate} presented`),
          )
        : null,
      h(
        "section",
        { class: "inbox-block" },
        h(
          "h4",
          { class: "inbox-sub" },
          `Accepted outputs of stage ${gate.stage}`,
        ),
        gate.outputs
          ? fold(
              `Outputs of visit ${gate.outputs.visit}`,
              block(
                json(gate.outputs.outputs),
                `Accepted outputs of stage ${gate.stage}`,
              ),
            )
          : h(
              "p",
              { class: "muted" },
              "The stage has no accepted outputs yet: this gate was asked for during the work.",
            ),
      ),
      h(
        "section",
        { class: "inbox-block" },
        h("h4", { class: "inbox-sub" }, `Commits (${gate.commits.length})`),
        gate.commits.length > 0
          ? h("ul", { class: "inbox-commits" }, gate.commits.map(commitRow))
          : h(
              "p",
              { class: "muted" },
              "The runtime recorded no commit for this task.",
            ),
      ),
      evidence(gate),
    ),
  );
}

export function answeredRow(a: AnsweredGateView, now: string): HTMLElement {
  const who = actor(a);
  const words: HTMLElement[] = [];
  if (a.choice !== undefined)
    words.push(
      h(
        "p",
        { class: "answered-choice" },
        "Answer ",
        h("span", { class: "chip mono strong" }, a.choice),
      ),
    );
  if (a.text !== undefined && a.text !== "")
    words.push(h("blockquote", { class: "words" }, a.text));
  if (words.length === 0) words.push(h("p", { class: "muted" }, "(no words)"));
  return h(
    "li",
    { class: `answered-row${who.person ? "" : " is-script"}` },
    h(
      "div",
      { class: "answered-meta small" },
      h("span", { class: "mono" }, a.gate),
      h("span", { class: "sep" }, "·"),
      h("span", {}, a.factory.name),
      h("span", { class: "sep" }, "·"),
      h("a", { href: `#/task/${a.taskId}`, class: "mono" }, a.taskId),
      h("span", { class: "muted ellipsis gate-task-title" }, a.taskTitle),
      h(
        "span",
        { class: "muted nowrap" },
        a.answeredAt
          ? `${age(a.answeredAt, now)} ago`
          : "when it was answered is not recorded",
      ),
    ),
    h("p", { class: "answered-question" }, a.question.split("\n")[0] ?? ""),
    ...words,
    h("p", { class: "who small" }, whoBadge(who.person), " ", who.text),
  );
}

function render(
  ctx: ViewContext,
  data: InboxResponse,
  state: { shown: AnsweredGateView[]; next?: number },
): void {
  const children: Array<Node | null> = [
    h(
      "div",
      { class: "view-head" },
      h("h1", { class: "view-title" }, "Inbox"),
      h(
        "p",
        { class: "muted small" },
        "Every gate waiting for a person, oldest first. The control room never answers one: run the command in your terminal.",
      ),
    ),
  ];
  const openSection = h(
    "section",
    {
      class: `needs-you${data.open.length === 0 ? " is-clear" : ""}`,
      "aria-labelledby": "inbox-open-title",
    },
    h(
      "h2",
      { id: "inbox-open-title", class: "section-title" },
      data.open.length > 0
        ? h("span", { class: "needs-mark", "aria-hidden": "true" })
        : null,
      "Open gates",
      h("span", { class: "count-badge" }, String(data.open.length)),
    ),
  );
  if (data.open.length === 0)
    openSection.appendChild(
      h("p", { class: "muted" }, "No gate is waiting for you."),
    );
  else
    openSection.appendChild(
      h(
        "div",
        { class: "gate-list" },
        data.open.map((g) => openGateCard(g, data.now)),
      ),
    );
  children.push(openSection);

  const list = h(
    "ul",
    { class: "answered-list" },
    state.shown.map((a) => answeredRow(a, data.now)),
  );
  const foot = h("p", { class: "muted small list-foot" });
  const more = h(
    "button",
    { type: "button", class: "btn-quiet", "data-key": "inbox:more" },
    "Show more answered gates",
  );
  const paint = () => {
    replace(
      list,
      state.shown.map((a) => answeredRow(a, data.now)),
    );
    foot.textContent = `Showing ${state.shown.length} of ${plural(data.answeredTotal, "answered gate")}.`;
    more.hidden = state.next === undefined;
  };
  more.addEventListener("click", () => {
    const offset = state.next;
    if (offset === undefined) return;
    more.disabled = true;
    void getJson<InboxResponse>(`/api/inbox?answered=${PAGE}&offset=${offset}`)
      .then((page) => {
        if (ctx.signal.aborted) return;
        state.shown = [...state.shown, ...page.answered];
        state.next = page.answeredNext;
        paint();
      })
      .catch((error: unknown) => {
        foot.textContent = `Could not load more: ${error instanceof Error ? error.message : String(error)}`;
      })
      .finally(() => {
        more.disabled = false;
      });
  });
  const answered = h(
    "section",
    { class: "answered", "aria-labelledby": "inbox-answered-title" },
    h(
      "h2",
      { id: "inbox-answered-title", class: "section-title" },
      "Answered gates",
      h("span", { class: "count-badge" }, String(data.answeredTotal)),
    ),
  );
  if (data.answeredTotal === 0)
    answered.appendChild(
      h(
        "p",
        { class: "muted" },
        "No gate of any factory has been answered yet.",
      ),
    );
  else answered.append(list, foot, more);
  children.push(answered);
  replace(ctx.main, ...children);
  if (data.answeredTotal > 0) paint();
}

export const inboxView: View = {
  id: "inbox",
  nav: {
    label: "Inbox",
    href: "#/inbox",
    icon: "inbox",
    count: async () =>
      (await getJson<InboxCountResponse>("/api/inbox/count")).open,
    // The badge counts open gates only: the overview's "Needs you" says that in the same words.
    countLabel: "open gates",
  },
  match: route(/^\/inbox$/),
  async render(ctx: ViewContext) {
    ctx.setTitle("Inbox");
    let shown = "";
    const load = async () => {
      const data = await getJson<InboxResponse>(`/api/inbox?answered=${PAGE}`);
      if (ctx.signal.aborted) return;
      if (data.open.length === 0 && data.answeredTotal === 0) {
        replace(
          ctx.main,
          h("h1", { class: "view-title" }, "Inbox"),
          empty(
            "No gate has ever opened on this machine",
            "A gate opens when a blueprint asks a person to decide. Hand a factory some work; its gates appear here.",
            ['ofs run "<what you want done>"'],
          ),
        );
        return;
      }
      // A refresh that changes nothing but the clock leaves the page (and the focus) alone.
      const key = JSON.stringify({ ...data, now: "" });
      if (key === shown && ctx.main.querySelector(".view-title")) return;
      shown = key;
      keepFocus(() =>
        render(ctx, data, {
          shown: data.answered,
          ...(data.answeredNext !== undefined
            ? { next: data.answeredNext }
            : {}),
        }),
      );
    };
    try {
      await load();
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
      void load()
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    });
  },
};
