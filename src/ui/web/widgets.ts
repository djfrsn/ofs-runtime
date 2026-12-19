/** Small building blocks shared by the views: status badges, commands with a copy button, empty states, cost. */
import type { CostView, TaskStatus } from "../server/api-types.js";
import { h, type Child } from "./dom.js";
import { costText, statusLabel, statusMeaning } from "./format.js";
import { icon, statusIcon } from "./icons.js";

/**
 * A task shown as `running` while no `ofs start` process is alive is not moving: the badge says
 * so wherever it is drawn (the list, the board and the task page).
 */
export const NO_RUNTIME_NOTE = "no runtime process";
const NO_RUNTIME_MEANING =
  "no runtime process is alive, so nothing is working on this task; start one with ofs start";

/** True when this row's `running` means "announced, but nothing is running it". */
export function runningWithoutRuntime(
  status: string,
  runtimeAlive: boolean,
): boolean {
  return status === "running" && !runtimeAlive;
}

/**
 * A status: its shape and its label (never colour alone); `meaning` adds the words. `stale` marks
 * a `running` task that no runtime process is running.
 */
export function statusBadge(
  status: TaskStatus | string,
  options: { meaning?: boolean; stale?: boolean } = {},
): HTMLElement {
  const meaning = options.stale
    ? `${statusMeaning(status)} — ${NO_RUNTIME_MEANING}`
    : statusMeaning(status);
  const label = options.stale
    ? `${statusLabel(status)} · ${NO_RUNTIME_NOTE}`
    : statusLabel(status);
  const badge = h(
    "span",
    {
      class: `status status-${status}${options.stale ? " is-stale" : ""}`,
      title: meaning,
    },
    statusIcon(status),
    h("span", { class: "status-label" }, label),
  );
  if (!options.meaning) return badge;
  return h(
    "span",
    { class: "status-with-meaning" },
    badge,
    h("span", { class: "status-meaning" }, meaning),
  );
}

/**
 * Whether a recorded human action was a person's: an action by a script, a test or CI is always
 * labelled "not a person", never as one (decision 86; the rule itself is `actor` in format.ts).
 */
export function whoBadge(person: boolean): HTMLElement {
  return h(
    "span",
    { class: `who-badge ${person ? "is-person" : "is-script"}` },
    icon(person ? "person" : "code", 12),
    person ? "person" : "not a person",
  );
}

/** A shell command in monospace with a copy button. The button is a real button: Tab reaches it, Enter or Space copies. */
export function command(
  text: string,
  options: { label?: string } = {},
): HTMLElement {
  const code = h("code", { class: "cmd-text" }, text);
  const button = h(
    "button",
    {
      type: "button",
      class: "copy",
      title: "Copy the command",
      "aria-label": `Copy: ${options.label ?? text}`,
      "data-key": `copy:${text}`,
    },
    icon("copy"),
    h("span", { class: "copy-label" }, "Copy"),
  );
  button.addEventListener("click", () => {
    void copyText(text, code).then((ok) => {
      button.classList.toggle("copied", ok);
      const label = button.querySelector(".copy-label");
      if (label) label.textContent = ok ? "Copied" : "Select and copy";
      button.replaceChild(
        icon(ok ? "check" : "copy"),
        button.firstChild as Node,
      );
      window.setTimeout(() => {
        button.classList.remove("copied");
        if (label) label.textContent = "Copy";
        button.replaceChild(icon("copy"), button.firstChild as Node);
      }, 1800);
    });
  });
  return h(
    "div",
    { class: "cmd" },
    h("span", { class: "cmd-prompt", "aria-hidden": "true" }, "$"),
    code,
    button,
  );
}

async function copyText(text: string, fallback: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No clipboard permission: select the text so the person can copy it.
    const range = document.createRange();
    range.selectNodeContents(fallback);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    return false;
  }
}

/** An empty view: what is missing and the command that fixes it. */
export function empty(
  title: string,
  text: string,
  commands: string[] = [],
): HTMLElement {
  return h(
    "section",
    { class: "empty" },
    h("h2", {}, title),
    h("p", {}, text),
    commands.map((c) => command(c)),
  );
}

export function costCell(cost: CostView): HTMLElement {
  const { main, note } = costText(cost);
  // A gap says what is missing in words ("1 turn reported no cost"), never a bare "(1)".
  return h(
    "span",
    {
      class: `cost${cost.usd === null ? " cost-missing" : ""}`,
      ...(note ? { title: note } : {}),
    },
    main,
    note !== undefined && cost.notReported > 0 && cost.usd !== null
      ? h("span", { class: "cost-note" }, note)
      : null,
  );
}

/**
 * A list of term and value. A third element is the term's tooltip: what the number means, where
 * the words would crowd the header.
 */
export function kv(
  pairs: Array<[string, Child] | [string, Child, string]>,
): HTMLElement {
  return h(
    "dl",
    { class: "kv" },
    pairs.map(([k, v, title]) => [
      h("dt", title !== undefined ? { title } : {}, k),
      h("dd", {}, v),
    ]),
  );
}

export function errorBox(message: string): HTMLElement {
  return h(
    "div",
    { class: "error-box", role: "alert" },
    icon("error"),
    h("span", {}, message),
  );
}
