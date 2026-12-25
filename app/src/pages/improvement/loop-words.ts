/** What the list of loops says of each: what it watches, what it starts, and when it ran and runs. */
import type { LoopRow } from "../../kit/loop-list.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { placeOf } from "../../shell/places.ts";
import type { AutomationData, ListData } from "../automations/reads.ts";
import { agoWords, dueWords, nameOf } from "../automations/words.ts";
import { PROBLEMS } from "./loop-form.ts";

/** The loops of this page: a loop of another kind has a page of its own. */
export const isLoop = ({ loop }: AutomationData): boolean =>
  loop === "self-improvement";

const problemWords = new Map<string, string>(Object.entries(PROBLEMS));

/** What it looks for, in plain words; `mono` where only its command says it. */
export function watchesWords({
  watch,
  about,
  run,
}: Pick<AutomationData, "watch" | "about" | "run">): Pick<
  LoopRow,
  "watches" | "mono"
> {
  if (watch !== undefined) {
    const { problems = "", grades, at } = watch;
    const what =
      grades !== undefined
        ? `Tasks the scorer ${grades} failed`
        : problems === "any"
          ? "Failures that repeat across tasks"
          : (problemWords.get(problems) ?? problems);
    return {
      watches: at === undefined ? what : `${what}, at ${stageName(at)}`,
    };
  }
  // A command says nothing of what it lists; the first sentence of the automation's text does.
  const [said = ""] = /^.*?[.!?](?=\s|$)|^.+$/.exec(about) ?? [];
  if (said !== "") return { watches: said.replace(/\.$/, "") };
  return run === undefined
    ? { watches: "Its file does not say" }
    : { watches: run, mono: true };
}

function lastWords({ lastPoll }: AutomationData, now: string): LoopRow["last"] {
  if (lastPoll === undefined) return { text: "Never" };
  const ago = agoWords(lastPoll.at, now);
  return lastPoll.result === "ok"
    ? { text: ago }
    : { text: `Failed ${ago}`, tone: "fail", detail: lastPoll.reason };
}

function nextWords(
  { enabled, asked, kind, fires, nextDue }: AutomationData,
  { polling, now }: Pick<ListData, "polling" | "now">,
): LoopRow["next"] {
  if (asked !== undefined)
    return polling
      ? { text: "Now, asked for" }
      : { text: "Asked for, no runner", tone: "warn" };
  if (!enabled) return { text: "Off", tone: "quiet" };
  if (kind === "hook" || kind === "none") return { text: "Only when asked" };
  if (!fires)
    return {
      text: "Never",
      tone: "warn",
      detail: "Its schedule or its poll cannot be read",
    };
  if (!polling)
    return {
      text: "No runner",
      tone: "warn",
      detail: "Loops run only while the runner is on",
    };
  return nextDue === undefined
    ? { text: "No time its schedule names", tone: "warn" }
    : { text: dueWords(nextDue, now) };
}

/** The task it last started. */
function startedWords(
  factory: string,
  { lastTask }: AutomationData,
  now: string,
): Pick<LoopRow, "started"> {
  const [first] = lastTask?.started ?? [];
  if (lastTask === undefined || first === undefined) return {};
  const more = lastTask.started.length - 1;
  return {
    started: {
      text: titledOf({ ...first, id: first.taskId }).text,
      to: taskAddress(factory, first.taskId),
      ago: `${more > 0 ? `and ${more} more ` : ""}${agoWords(lastTask.at, now)}`,
    },
  };
}

/** A loop as a row, without what can be pressed in it. */
export function loopRow(
  factory: string,
  automation: AutomationData,
  read: Pick<ListData, "polling" | "now">,
): Omit<LoopRow, "run" | "toggle"> {
  const { name, waiting, proposes } = automation;
  return {
    id: name,
    title: nameOf(automation),
    to: placeOf(factory, "automations", name),
    ...watchesWords(automation),
    ...(waiting !== undefined && {
      needs: { text: "Needs a validated scorer", detail: waiting },
    }),
    ...startedWords(factory, automation, read.now),
    starts: proposes === true ? "Proposal" : "Fix task",
    last: lastWords(automation, read.now),
    next: nextWords(automation, read),
  };
}

/** The agents' complaints, which no schedule runs: each stage asks for them, and a person picks. */
export const complaintsRow = (
  asked: boolean,
): Omit<LoopRow, "run" | "toggle"> => ({
  id: "x-ofs.complaints",
  title: "Agents' complaints",
  watches: "What slowed the agents down. You choose what is fixed",
  starts: "Nothing",
  last: { text: "–", detail: "It has no runs: the agents are asked" },
  next: asked ? { text: "Each stage" } : { text: "Off", tone: "quiet" },
});
