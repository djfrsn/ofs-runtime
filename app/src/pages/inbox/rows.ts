/** The gates as the kit draws them: one that waits as a card, one that was answered as a row with its answer. */
import type { AnswerRow, Answerer } from "../../kit/answer-list.tsx";
import type { OpenGate } from "../../kit/open-gates.tsx";
import type { WaitingVersion } from "../../kit/version-check.tsx";
import { shownPull } from "../../data/pulls.ts";
import { startKey, startWord } from "../../data/start.ts";
import { titledOf } from "../../data/title.ts";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import type {
  AnsweredGateData,
  InboxData,
  OpenGateData,
  VersionData,
  WhoData,
} from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

/** What every row has of its task. */
function taskOf(gate: OpenGateData, now: string) {
  const { factory, taskId, taskTitle } = gate;
  return {
    ...titledOf({ ...gate, id: taskId, title: taskTitle }),
    to: { kind: "inside", path: taskAddress(factory.id, taskId) },
    pull: shownPull(gate.pull, now),
  } as const;
}

const openedAt = ({ at }: OpenGate) => Date.parse(at) || 0;

const openRow = (gate: OpenGateData, now: string): OpenGate => ({
  ...taskOf(gate, now),
  id: gate.id,
  gate: gate.gate,
  question: gate.question,
  at: gate.openedAt,
});

/**
 * The gates that wait, newest first. They are narrowed here
 * by what narrows the answered ones and applies to a gate nobody answered: its name, and how its
 * task was started.
 */
export function openRows(
  open: readonly OpenGateData[],
  { gate, started }: { readonly gate: string; readonly started: string },
  now: string,
): OpenGate[] {
  return open
    .filter(
      (one) =>
        (gate === "" || one.gate === gate) &&
        (started === "" || startKey(one.startedBy) === started),
    )
    .map((one) => openRow(one, now))
    .toSorted((a, b) => openedAt(b) - openedAt(a));
}

/** A name that can stand in an address as it is, which the server then answers with the page. */
const IN_ADDRESS = /^(?!\.+$)[\w.~+-]+$/;

/**
 * What a version is called in its address and to the server: its commit where two that wait share a
 * name, or where the name (`release/1.4`) cannot stand in an address.
 */
export const versionName = (
  { version, commit }: VersionData,
  waiting: readonly VersionData[],
): string =>
  IN_ADDRESS.test(version) &&
  waiting.filter((one) => one.version === version).length === 1
    ? version
    : commit;

/**
 * The versions that wait, newest first. What narrows gates says nothing of a version, so there is
 * none while one of those filters is set.
 */
export function versionRows(
  versions: readonly VersionData[],
  { gate, started }: { readonly gate: string; readonly started: string },
): WaitingVersion[] {
  if (gate !== "" || started !== "") return [];
  return versions
    .map((one) => {
      const name = versionName(one, versions);
      const path = pageAddress(one.factory.id, "inbox", name);
      return {
        id: `version:${one.commit}`,
        version: one.version,
        to: { kind: "inside", path } as const,
        tasks: one.tasks.length,
        at: one.at,
      };
    })
    .toReversed();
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

function answerRow(gate: AnsweredGateData, now: string): AnswerRow {
  const { choice, text = "", answeredAt } = gate;
  const [question = ""] = gate.question.trim().split("\n");
  return {
    ...taskOf(gate, now),
    id: gate.id,
    gate: gate.gate,
    answer: choice ?? "Answered",
    // It is itself what is shown by pointing, so the identifier stands in it.
    question: `After the stage ${stageName(gate.stage)} (${gate.stage}): ${question}`,
    who: answererOf(gate.who),
    // An answer that is one of the gate's own words is said once.
    note: text.trim() === (choice ?? "") ? undefined : text.trim(),
    sent: gate.direction,
    start: startWord(gate.startedBy),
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
  for (const { answered, now } of pages)
    for (const gate of answered)
      if (!rows.has(gate.id)) rows.set(gate.id, answerRow(gate, now));
  return [...rows.values()];
}
