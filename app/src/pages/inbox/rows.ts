/** The gates as the kit draws them: one that waits as a card, one that was answered as a row with its answer. */
import type { AnswerRow, Answerer } from "../../kit/answer-list.tsx";
import type { OpenGate } from "../../kit/open-gates.tsx";
import { taskAddress } from "../../shell/address.ts";
import type {
  AnsweredGateData,
  InboxData,
  OpenGateData,
  WhoData,
} from "./reads.ts";

/** How the task was started, in a word; nothing where the server does not say. */
function startedOf(startedBy: OpenGateData["startedBy"]): AnswerRow["start"] {
  if (startedBy === undefined) return undefined;
  if (startedBy.kind === "manual")
    return { text: "Manual", detail: "Started by hand" };
  const { automation, key } = startedBy;
  return {
    text: automation,
    detail: `Started by the poll trigger ${automation} for ${key}`,
  };
}

/**
 * What every row has of its task. It goes by its name alone, or by the key people report it by, or
 * by the first line of its request; the name, the key and the id are all in the title.
 */
function taskOf(gate: OpenGateData) {
  const { factory, taskId, name, ticket, taskTitle } = gate;
  const text = [name, ticket, taskTitle, taskId].find((word) => word) ?? taskId;
  return {
    to: { kind: "inside", path: taskAddress(factory.id, taskId) },
    text,
    title: [...new Set([text, ticket, taskId])]
      .filter((word) => word)
      .join(" · "),
  } as const;
}

const openedAt = ({ at }: OpenGate) => Date.parse(at) || 0;

const openRow = (gate: OpenGateData): OpenGate => ({
  ...taskOf(gate),
  id: gate.id,
  gate: gate.gate,
  question: gate.question,
  at: gate.openedAt,
});

/** `manual`, or `by:<automation>`, as the server names how a task was started. */
const startKey = (startedBy: OpenGateData["startedBy"]) => {
  if (startedBy === undefined) return undefined;
  return startedBy.kind === "manual" ? "manual" : `by:${startedBy.automation}`;
};

/**
 * The gates that wait, newest first. They are narrowed here
 * by what narrows the answered ones and applies to a gate nobody answered: its name, and how its
 * task was started.
 */
export function openRows(
  open: readonly OpenGateData[],
  { gate, started }: { readonly gate: string; readonly started: string },
): OpenGate[] {
  return open
    .filter(
      (one) =>
        (gate === "" || one.gate === gate) &&
        (started === "" || startKey(one.startedBy) === started),
    )
    .map(openRow)
    .toSorted((a, b) => openedAt(b) - openedAt(a));
}

/** The way an answer came in, where its actor says so. */
const VIA = new Map([
  ["cli", "in a terminal"],
  ["mcp", "through an MCP client"],
  ["control-room", "in the control room"],
]);

const NOT_A_PERSON = new Map([
  ["delegate", "a delegate, not a person"],
  ["script", "a script, not a person"],
  ["runtime", "the script of a benchmark, not a person"],
  ["agent", "an agent, not a person"],
]);

/**
 * Who answered, as the row says it. Only what the server calls a person is drawn as one; a kind
 * this page does not know is not guessed at.
 */
export function answererOf(who: WhoData | undefined): Answerer {
  if (who === undefined)
    return { kind: "none", how: "Who answered is not available" };
  const { kind, name, via = "" } = who;
  // An answer without a way in is one typed at a terminal; a way this page does not know is named.
  if (kind === "person")
    return {
      kind: "person",
      name,
      how: via === "" ? "in a terminal" : (VIA.get(via) ?? `through ${via}`),
    };
  const how = NOT_A_PERSON.get(kind);
  if (how !== undefined) return { kind: "other", name, how };
  if (kind === "unconfirmed" && name !== undefined)
    return {
      kind: "none",
      name,
      how: "whether a person typed it was not recorded",
    };
  return { kind: "none", how: "Who answered was not recorded" };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a gate waited, by its two largest parts: `12m`, `3h 5m`, `2d 4h`. */
export function waitedText(
  opened: string,
  answered: string,
): string | undefined {
  const waited = Date.parse(answered) - Date.parse(opened);
  if (Number.isNaN(waited) || waited < 0) return undefined;
  if (waited < MINUTE) return "under a minute";
  const days = Math.floor(waited / DAY);
  const hours = Math.floor((waited % DAY) / HOUR);
  const minutes = Math.floor((waited % HOUR) / MINUTE);
  const parts =
    days > 0 ? [`${days}d`, `${hours}h`] : [`${hours}h`, `${minutes}m`];
  return parts.filter((part) => !part.startsWith("0")).join(" ");
}

/**
 * The chip beside the task: that an agent started it, with the agent's name where the log has
 * more than the word, or the automation whose poll trigger did. A task a person started by hand has
 * none.
 */
function chipOf(gate: AnsweredGateData): AnswerRow["start"] {
  const { createdBy, startedBy } = gate;
  if (createdBy?.kind === "agent") {
    const named = createdBy.name !== "" && createdBy.name !== "agent";
    return {
      text: named ? `Agent session · ${createdBy.name}` : "Agent session",
      detail: "An agent started the task",
    };
  }
  return startedBy?.kind === "trigger" ? startedOf(startedBy) : undefined;
}

function answerRow(gate: AnsweredGateData): AnswerRow {
  const { choice, text = "", answeredAt } = gate;
  const [question = ""] = gate.question.trim().split("\n");
  return {
    ...taskOf(gate),
    id: gate.id,
    gate: gate.gate,
    answer: choice ?? "Answered",
    question: `After the stage ${gate.stage}: ${question}`,
    who: answererOf(gate.who),
    // An answer that is one of the gate's own words is said once.
    note: text.trim() === (choice ?? "") ? undefined : text.trim(),
    sent: gate.direction,
    start: chipOf(gate),
    at: answeredAt ?? null,
    waited:
      answeredAt === undefined
        ? undefined
        : waitedText(gate.openedAt, answeredAt),
  };
}

/** The answered gates of every page that was read, each once, in the server's order. */
export function answeredRows(pages: readonly InboxData[]): AnswerRow[] {
  const rows = new Map<string, AnswerRow>();
  for (const { answered } of pages)
    for (const gate of answered)
      if (!rows.has(gate.id)) rows.set(gate.id, answerRow(gate));
  return [...rows.values()];
}
