/**
 * Improve (`#/improve`, `#/improve?factory=<id>&proposal=<id>`): what repeats in one factory's
 * event log, which of those problems are candidates for a change to the factory's files, and the
 * proposals a person has started.
 *
 * Read-only, like every view: it starts no proposal and dismisses none. For both it shows the
 * exact command with a copy button and says that only a person runs it, in their own terminal.
 * The page computes nothing of its own: the patterns, the thresholds, the candidate rule and
 * every command come from `/api/improve`, which runs the read functions of `src/improve/read.ts`.
 * Every text here comes from the event log or from a proposal record and is shown as text.
 */
import { enc, getJson } from "../api.js";
import type {
  ImproveChangeView,
  ImprovePatternView,
  ImproveProposalResponse,
  ImproveProposalRowView,
  ImproveResponse,
} from "../../server/api-types.js";
import { h, keepFocus, replace, type Child } from "../dom.js";
import { plural, stamp } from "../format.js";
import { icon } from "../icons.js";
import { route, type View, type ViewContext } from "../view.js";
import { command, empty, errorBox, kv } from "../widgets.js";

/** Only a person starts or dismisses a proposal; this page shows the command and says so. */
const PERSON_STARTS =
  "Only a person starts a proposal, in their own terminal, and it runs one agent session. This page cannot start it.";
const PERSON_DISMISSES =
  "Only a person dismisses a proposal, in their own terminal. This page cannot dismiss it.";

interface Controls {
  factory: string;
  proposal: string;
}

function readControls(query: string): Controls {
  const p = new URLSearchParams(query);
  return { factory: p.get("factory") ?? "", proposal: p.get("proposal") ?? "" };
}

function writeAddress(c: Controls): void {
  const p = new URLSearchParams();
  if (c.factory) p.set("factory", c.factory);
  if (c.proposal) p.set("proposal", c.proposal);
  const query = p.toString();
  // replaceState does not fire hashchange: the view stays, only the address follows the controls.
  history.replaceState(null, "", `#/improve${query ? `?${query}` : ""}`);
}

/** The address of the task list filtered to the tasks behind a pattern (as the Numbers view links). */
function tasksLink(ids: readonly string[]): string {
  return `#/tasks?${new URLSearchParams({ ids: ids.join(",") }).toString()}`;
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

const STATE_WORDS: Record<ImproveProposalRowView["state"], string> = {
  open: "open",
  merged: "merged",
  dismissed: "dismissed",
  refused: "refused",
};

function patternCard(
  p: ImprovePatternView,
  onProposal: (id: string) => void,
): HTMLElement {
  const card = h(
    "article",
    {
      class: `improve-pattern${p.candidate ? " is-candidate" : ""}`,
      "data-pattern": p.id,
      "aria-labelledby": `ip-${p.id}`,
    },
    h(
      "div",
      { class: "improve-pattern-head" },
      h("span", { class: "mono strong" }, p.id),
      p.candidate
        ? h(
            "span",
            { class: "tag" },
            p.why === "rollup" ? "candidate · roll-up" : "candidate",
          )
        : h("span", { class: "tag" }, "under the thresholds"),
      p.rollup
        ? h(
            "span",
            { class: "chip" },
            `roll-up of ${plural(p.rollup.members, "pattern")}`,
          )
        : null,
      p.openProposals.length > 0
        ? h(
            "span",
            { class: "chip is-warn" },
            `open proposal ${p.openProposals.join(", ")}`,
          )
        : null,
    ),
    h("p", { class: "improve-pattern-label", id: `ip-${p.id}` }, p.label),
    h(
      "p",
      { class: "improve-pattern-counts small" },
      h("span", { class: "strong" }, plural(p.signals, "signal")),
      h("span", { class: "sep" }, "·"),
      h("span", {}, plural(p.tasks, "task")),
      h("span", { class: "sep" }, "·"),
      p.taskIds.length > 0
        ? // The label starts with the words on the link, so what a screen reader says and what a
          // person reads are the same sentence.
          h(
            "a",
            {
              href: tasksLink(p.taskIds),
              "data-key": `pattern-tasks:${p.id}`,
              "aria-label": `show the tasks behind pattern ${p.id}: ${plural(p.tasks, "task")}`,
            },
            "show the tasks",
          )
        : h("span", { class: "muted" }, "no task"),
    ),
    h(
      "p",
      {
        class: "improve-pattern-when muted small",
        title: `first ${stamp(p.firstAt)}`,
      },
      `last signal ${stamp(p.lastAt)}`,
    ),
  );
  if (p.rollup) {
    card.appendChild(
      h(
        "ul",
        { class: "improve-members small" },
        p.rollup.top.map((m) =>
          h(
            "li",
            {},
            h("span", { class: "mono" }, m.id),
            h("span", {}, ` ${m.label} `),
            h("span", { class: "strong" }, `(${plural(m.count, "signal")})`),
          ),
        ),
      ),
    );
  }
  for (const id of p.openProposals) {
    const open = h(
      "button",
      {
        type: "button",
        class: "btn-quiet",
        "data-key": `pattern-proposal:${id}`,
      },
      `Read proposal ${id}`,
    );
    open.addEventListener("click", () => onProposal(id));
    card.appendChild(h("p", { class: "improve-pattern-open small" }, open));
  }
  if (p.proposeCommand !== undefined) {
    card.appendChild(
      h(
        "p",
        { class: "small strong improve-propose-head" },
        "Propose a change for it, in your own terminal:",
      ),
    );
    card.appendChild(
      command(p.proposeCommand, {
        label: `${p.proposeCommand} (pattern ${p.id})`,
      }),
    );
    card.appendChild(
      h("p", { class: "gate-note" }, icon("person"), PERSON_STARTS),
    );
  }
  return card;
}

function patternSection(
  title: string,
  id: string,
  patterns: readonly ImprovePatternView[],
  emptyText: string,
  onProposal: (pid: string) => void,
): HTMLElement {
  const section = h(
    "section",
    { class: "improve-section", "aria-labelledby": id },
    h(
      "h2",
      { id, class: "section-title" },
      title,
      h("span", { class: "count-badge" }, String(patterns.length)),
    ),
  );
  if (patterns.length === 0)
    section.appendChild(h("p", { class: "muted" }, emptyText));
  else
    section.appendChild(
      h(
        "div",
        { class: "improve-patterns" },
        patterns.map((p) => patternCard(p, onProposal)),
      ),
    );
  return section;
}

// ---------------------------------------------------------------------------
// Proposals
// ---------------------------------------------------------------------------

function whereText(row: ImproveProposalRowView): HTMLElement {
  if (row.where.kind === "branch")
    return h("span", { class: "mono" }, `branch ${row.where.branch}`);
  if (row.where.kind === "patch")
    return h("span", { class: "mono" }, `patch ${row.where.file}`);
  return h("span", { class: "muted" }, "nothing was kept");
}

function proposalRow(
  row: ImproveProposalRowView,
  onProposal: (id: string) => void,
  selected: string,
): HTMLElement {
  const open = h(
    "button",
    {
      type: "button",
      class: "btn-quiet improve-open mono",
      "data-key": `proposal:${row.id}`,
      "aria-expanded": row.id === selected ? "true" : "false",
    },
    row.id,
  );
  open.addEventListener("click", () => onProposal(row.id));
  return h(
    "li",
    { class: `improve-proposal is-${row.state}`, "data-proposal": row.id },
    h(
      "div",
      { class: "improve-proposal-meta small" },
      h("span", { class: `tag is-state-${row.state}` }, STATE_WORDS[row.state]),
      open,
      h("span", { class: "muted" }, "pattern "),
      h("span", { class: "mono" }, row.pattern.id),
      h(
        "span",
        { class: "ellipsis improve-proposal-pattern" },
        row.pattern.label,
      ),
      whereText(row),
      h("span", { class: "nowrap" }, `cost ${row.cost}`),
      h("span", { class: "muted nowrap" }, stamp(row.createdAt)),
    ),
    row.summary !== ""
      ? h("p", { class: "improve-proposal-summary" }, row.summary)
      : null,
  );
}

function changeBlock(
  change: ImproveChangeView,
  data: ImproveProposalResponse,
): HTMLElement {
  return h(
    "li",
    { class: "improve-change" },
    h("p", { class: "improve-change-file mono strong" }, change.file),
    h("p", {}, change.why),
    h(
      "p",
      { class: "small" },
      h("span", { class: "muted" }, "expected to prevent: "),
      change.prevents,
    ),
    h(
      "p",
      { class: "small" },
      h("span", { class: "muted" }, "from pattern "),
      h("span", { class: "mono" }, data.proposal.pattern.id),
      h("span", { class: "muted" }, ` ${data.proposal.pattern.label}`),
    ),
    h(
      "p",
      { class: "small improve-events" },
      h("span", { class: "muted" }, "behind it: "),
      data.events.length === 0
        ? h("span", { class: "muted" }, "the record names no event")
        : data.events.map((e, i) =>
            h(
              "span",
              {},
              i > 0 ? ", " : "",
              e.taskId !== ""
                ? h(
                    "a",
                    {
                      class: "mono",
                      href: `#/task/${e.taskId}/e-${e.eventId}`,
                      title: `Event ${e.eventId} in the timeline of task ${e.taskId}`,
                    },
                    e.eventId,
                  )
                : h("span", { class: "mono" }, e.eventId),
            ),
          ),
    ),
  );
}

function diffBlock(data: ImproveProposalResponse): HTMLElement {
  const box = h(
    "div",
    { class: "improve-block" },
    h("h3", { class: "improve-sub" }, "The diff"),
  );
  if (data.diff !== undefined) {
    box.appendChild(
      h(
        "pre",
        {
          class: "text-block",
          tabindex: 0,
          role: "group",
          "aria-label": `The diff of proposal ${data.proposal.id}`,
        },
        data.diff,
      ),
    );
    return box;
  }
  if (data.diffCommand === undefined) {
    box.appendChild(
      h(
        "p",
        { class: "muted" },
        "There is no diff to read: this proposal kept no commit and no patch file.",
      ),
    );
    return box;
  }
  box.appendChild(
    h(
      "p",
      { class: "muted small" },
      "The record holds no diff, so read it with git yourself. This page never runs git.",
    ),
  );
  box.appendChild(
    command(data.diffCommand, {
      label: `${data.diffCommand} (the diff of proposal ${data.proposal.id})`,
    }),
  );
  if (data.diffIn !== undefined)
    box.appendChild(
      h(
        "p",
        { class: "muted small" },
        "in ",
        h("span", { class: "mono" }, data.diffIn),
      ),
    );
  return box;
}

function benchBlock(data: ImproveProposalResponse): HTMLElement {
  const box = h(
    "div",
    { class: "improve-block" },
    h("h3", { class: "improve-sub" }, "Test it with ofs bench"),
  );
  if (data.bench.commands.length === 0) {
    box.appendChild(
      h(
        "p",
        { class: "muted" },
        data.bench.note ?? "The record names no benchmark command.",
      ),
    );
    return box;
  }
  box.appendChild(
    h(
      "p",
      { class: "small" },
      "These commands compare the current factory with the proposed one. Each run spends model credit, so you start them:",
    ),
  );
  for (const c of data.bench.commands)
    box.appendChild(
      command(c, { label: `${c} (benchmark of proposal ${data.proposal.id})` }),
    );
  if (data.bench.note !== undefined)
    box.appendChild(h("p", { class: "muted small" }, data.bench.note));
  return box;
}

function proposalPanel(
  data: ImproveProposalResponse,
  onClose: () => void,
): HTMLElement {
  const row = data.proposal;
  const close = h(
    "button",
    {
      type: "button",
      class: "btn-quiet improve-close",
      "data-key": `close:${row.id}`,
    },
    "Close",
  );
  close.addEventListener("click", onClose);
  const pairs: Array<[string, Child]> = [
    [
      "State",
      h(
        "span",
        {},
        h(
          "span",
          { class: `tag is-state-${row.state}` },
          STATE_WORDS[row.state],
        ),
      ),
    ],
    [
      "Pattern",
      h(
        "span",
        {},
        h("span", { class: "mono" }, row.pattern.id),
        h("span", {}, ` ${row.pattern.label}`),
      ),
    ],
    [
      row.where.kind === "patch" ? "Patch file" : "Branch",
      row.where.kind === "branch"
        ? h(
            "span",
            {},
            h("span", { class: "mono" }, row.where.branch),
            h("span", { class: "muted" }, " in "),
            h("span", { class: "mono" }, row.where.repository),
            row.where.commit === undefined
              ? h(
                  "span",
                  { class: "muted" },
                  " — removed: no turn was accepted",
                )
              : null,
          )
        : row.where.kind === "patch"
          ? h("span", { class: "mono" }, row.where.file)
          : h(
              "span",
              { class: "muted" },
              "nothing was kept: the runtime removed the branch and the worktree",
            ),
    ],
    ["Cost", h("span", {}, row.cost)],
    ["Started", h("span", { class: "nowrap" }, stamp(row.createdAt))],
    [
      "By",
      h(
        "span",
        {},
        `${data.by} via ${data.channel}${data.interactive ? ", in an interactive terminal" : " — non-interactive"}`,
      ),
    ],
    [
      "Session",
      h(
        "span",
        { class: "mono" },
        `${data.session.worker} · ${data.session.adapter} · ${data.session.model} · at most ${plural(data.session.maxTurns, "turn")}`,
      ),
    ],
  ];
  const panel = h(
    "section",
    {
      class: `improve-detail is-${row.state}`,
      id: "improve-proposal",
      tabindex: -1,
      "aria-labelledby": "improve-proposal-title",
    },
    h(
      "div",
      { class: "improve-detail-head" },
      h(
        "h2",
        { id: "improve-proposal-title", class: "sub-title mono" },
        `Proposal ${row.id}`,
      ),
      close,
    ),
    data.summary !== ""
      ? h("p", { class: "improve-summary" }, data.summary)
      : null,
    kv(pairs),
  );
  if (data.refusals.length > 0) {
    panel.appendChild(
      h(
        "div",
        { class: "improve-block" },
        h("h3", { class: "improve-sub" }, "Why the runtime refused it"),
        h(
          "p",
          { class: "muted small" },
          "Nothing was kept: after every turn was refused, the runtime removed the branch and the worktree.",
        ),
        h(
          "ul",
          { class: "improve-refusals" },
          data.refusals.map((r) =>
            h(
              "li",
              {},
              h("span", { class: "muted small" }, `turn ${r.turn}`),
              h("span", { class: "tag" }, r.rule),
              h("span", {}, r.message),
            ),
          ),
        ),
      ),
    );
  }
  panel.appendChild(
    h(
      "div",
      { class: "improve-block" },
      h("h3", { class: "improve-sub" }, `Changes (${data.changes.length})`),
      data.changes.length > 0
        ? h(
            "ul",
            { class: "improve-changes" },
            data.changes.map((c) => changeBlock(c, data)),
          )
        : h(
            "p",
            { class: "muted" },
            "The record names no change: nothing was accepted.",
          ),
      data.files.length > 0
        ? h(
            "p",
            { class: "muted small" },
            `Changed files: ${data.files.join(", ")}`,
          )
        : null,
    ),
  );
  panel.appendChild(diffBlock(data));
  panel.appendChild(benchBlock(data));
  if (data.dismissCommand !== undefined) {
    panel.appendChild(
      h(
        "div",
        { class: "improve-block" },
        h("h3", { class: "improve-sub" }, "Dismiss it"),
        h(
          "p",
          { class: "small" },
          "Dismissing marks the record and leaves the branch: its signals are not counted again.",
        ),
        command(data.dismissCommand, {
          label: `${data.dismissCommand} (proposal ${row.id})`,
        }),
        h("p", { class: "gate-note" }, icon("person"), PERSON_DISMISSES),
      ),
    );
  }
  if (data.dismissed !== undefined) {
    panel.appendChild(
      h(
        "p",
        { class: "improve-dismissed small" },
        `Dismissed ${stamp(data.dismissed.at)} by ${data.dismissed.by}`,
        data.dismissed.reason !== undefined ? `: ${data.dismissed.reason}` : "",
      ),
    );
  }
  return panel;
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

function factoryPicker(
  data: ImproveResponse,
  onChange: (id: string) => void,
): HTMLElement {
  const select = h("select", { id: "improve-factory", class: "select" });
  for (const f of data.factories) {
    const option = h("option", {}, f.name);
    option.value = f.id;
    if (f.id === data.factory.id) option.selected = true;
    select.appendChild(option);
  }
  select.addEventListener("change", () => onChange(select.value));
  return h(
    "label",
    { class: "field", for: "improve-factory" },
    h("span", { class: "field-label" }, "Factory"),
    select,
  );
}

/** What was left out of the report, in words; nothing when nothing was. */
function leftOut(data: ImproveResponse): string | undefined {
  const parts = [
    data.excluded.used > 0
      ? `${plural(data.excluded.used, "signal")} used by a merged or dismissed proposal`
      : undefined,
    data.excluded.beforeSince > 0
      ? `${plural(data.excluded.beforeSince, "signal")} outside the time window`
      : undefined,
    data.excluded.otherTasks > 0
      ? `${plural(data.excluded.otherTasks, "signal")} of other tasks`
      : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? `Left out: ${parts.join(", ")}.` : undefined;
}

function body(
  data: ImproveResponse,
  selected: string,
  onProposal: (id: string) => void,
): HTMLElement {
  const out = h("div", { class: "improve" });
  if (data.unreadable !== undefined) {
    out.appendChild(
      empty(
        "No report: the state of this factory cannot be read",
        data.unreadable.message,
      ),
    );
    return out;
  }
  if (data.signals === 0) {
    // No signal at all, or none left: either way the report is empty, and the proposals below it
    // are what is left to read.
    out.appendChild(
      empty(
        data.excluded.used > 0
          ? "No signal is left to count in this factory"
          : "No signal in this factory yet",
        `${
          data.excluded.used > 0
            ? `Every signal of this factory belongs to a proposal somebody merged or dismissed (${plural(data.excluded.used, "signal")}), so none is counted again. `
            : "A signal is one event of the log that says something went wrong: a failed check, a kickback, a denied permission, an error. There is none yet. "
        }${data.candidateRule} The same report, in your terminal:`,
        [`ofs improve --report --factory ${data.factory.name}`],
      ),
    );
  } else {
    const candidates = data.patterns.filter((p) => p.candidate);
    const others = data.patterns.filter((p) => !p.candidate);
    if (candidates.length === 0) {
      out.appendChild(
        empty(
          "No candidate yet",
          `${plural(data.signals, "signal")} counted in ${plural(data.patterns.length, "pattern")}, and none of them repeats often enough to propose a change for. ${data.candidateRule} The same report, in your terminal:`,
          [`ofs improve --report --factory ${data.factory.name}`],
        ),
      );
    } else {
      out.appendChild(
        patternSection(
          "Candidates",
          "improve-candidates",
          candidates,
          "No pattern reaches the thresholds.",
          onProposal,
        ),
      );
    }
    out.appendChild(
      patternSection(
        "Other patterns",
        "improve-others",
        others,
        "Every pattern of this factory is a candidate.",
        onProposal,
      ),
    );
  }
  const proposals = h(
    "section",
    { class: "improve-section", "aria-labelledby": "improve-proposals" },
    h(
      "h2",
      { id: "improve-proposals", class: "section-title" },
      "Proposals",
      h("span", { class: "count-badge" }, String(data.proposals.length)),
    ),
  );
  if (data.proposals.length === 0) {
    proposals.appendChild(
      h(
        "p",
        { class: "muted" },
        "Nobody has started a proposal in this factory yet. A candidate above carries the command that starts one.",
      ),
    );
  } else {
    proposals.appendChild(
      h(
        "p",
        { class: "muted small" },
        "Newest first. A proposal is never merged by the runtime: you read it, test it if you want, and merge it with git.",
      ),
    );
    proposals.appendChild(
      h(
        "ul",
        { class: "improve-proposal-list" },
        data.proposals.map((p) => proposalRow(p, onProposal, selected)),
      ),
    );
  }
  out.appendChild(proposals);
  return out;
}

export const improveView: View = {
  id: "improve",
  nav: { label: "Improve", href: "#/improve", icon: "improve" },
  match: route(/^\/improve(?:\?(?<query>.*))?$/),
  async render(ctx: ViewContext, params) {
    ctx.setTitle("Improve");
    const controls = readControls(params.query ?? "");
    let data: ImproveResponse;
    try {
      data = await getJson<ImproveResponse>(
        `/api/improve${controls.factory ? `?factory=${enc(controls.factory)}` : ""}`,
      );
    } catch (error) {
      replace(
        ctx.main,
        h("h1", { class: "view-title" }, "Improve"),
        errorBox(error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    if (ctx.signal.aborted) return;
    if (data.factories.length === 0) {
      replace(
        ctx.main,
        h("h1", { class: "view-title" }, "Improve"),
        empty(
          "No factory is registered on this machine",
          "The improve loop reads a registered factory’s own event log, finds the problems that repeat, and a person proposes a change to the factory’s files from them.",
          ["ofs register <path-to-factory>"],
        ),
      );
      return;
    }
    controls.factory = data.factory.id;

    const results = h("div", { class: "results" });
    const slot = h("div", { class: "improve-detail-slot" });
    const summary = h("p", {
      class: "muted small",
      role: "status",
      "aria-live": "polite",
    });

    const showProposal = (
      id: string,
      options: { focus?: boolean } = {},
    ): void => {
      controls.proposal = id;
      writeAddress(controls);
      void getJson<ImproveProposalResponse>(
        `/api/improve/proposal/${enc(id)}?factory=${enc(controls.factory)}`,
      )
        .then((detail) => {
          if (ctx.signal.aborted || controls.proposal !== id) return;
          replace(slot, proposalPanel(detail, closeProposal));
          for (const el of ctx.main.querySelectorAll(".improve-open"))
            el.setAttribute(
              "aria-expanded",
              el.getAttribute("data-key") === `proposal:${id}`
                ? "true"
                : "false",
            );
          if (options.focus !== false)
            document
              .getElementById("improve-proposal")
              ?.focus({ preventScroll: false });
        })
        .catch((error: unknown) => {
          if (ctx.signal.aborted) return;
          replace(
            slot,
            errorBox(error instanceof Error ? error.message : String(error)),
          );
        });
    };
    function closeProposal(): void {
      const was = controls.proposal;
      controls.proposal = "";
      writeAddress(controls);
      replace(slot);
      const button = ctx.main.querySelector<HTMLElement>(
        `[data-key="proposal:${CSS.escape(was)}"]`,
      );
      button?.setAttribute("aria-expanded", "false");
      button?.focus({ preventScroll: true });
    }

    const paint = (): void => {
      summary.textContent = `${plural(data.signals, "signal")} counted · ${plural(data.patterns.filter((p) => p.candidate).length, "candidate")} · ${plural(data.proposals.length, "proposal")}`;
      replace(
        results,
        body(data, controls.proposal, (id) => showProposal(id)),
      );
    };
    const load = async (): Promise<void> => {
      writeAddress(controls);
      try {
        const next = await getJson<ImproveResponse>(
          `/api/improve?factory=${enc(controls.factory)}`,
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

    replace(
      ctx.main,
      h(
        "div",
        { class: "view-head" },
        h("h1", { class: "view-title" }, "Improve"),
        summary,
        h(
          "p",
          { class: "muted small" },
          "The problems that repeat in this factory’s log, and the changes a person has proposed from them. This page starts nothing and dismisses nothing.",
        ),
      ),
      h(
        "div",
        { class: "toolbar improve-toolbar" },
        factoryPicker(data, (id) => {
          controls.factory = id;
          controls.proposal = "";
          replace(slot);
          void load();
        }),
      ),
      h(
        "p",
        { class: "muted small improve-rule" },
        data.candidateRule,
        leftOut(data) !== undefined ? ` ${leftOut(data)}` : "",
      ),
      data.problem !== undefined
        ? h(
            "p",
            { class: "muted small" },
            `The factory’s own files could not be read, so the runtime's default thresholds apply: ${data.problem}`,
          )
        : null,
      results,
      slot,
    );
    writeAddress(controls);
    paint();
    if (controls.proposal !== "")
      showProposal(controls.proposal, { focus: false });

    let pending = false;
    ctx.onAppend((messages) => {
      if (
        messages.length > 0 &&
        !messages.some((m) => m.factoryId === controls.factory)
      )
        return;
      if (pending) return;
      pending = true;
      void load().finally(() => {
        pending = false;
      });
    });
  },
};
