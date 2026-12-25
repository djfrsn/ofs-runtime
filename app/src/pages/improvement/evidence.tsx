/**
 * The signals behind a proposal: each with the task it is of, what it is, and what the log, or the
 * plugin that gave it, says of it. From a server that says no more than their ids, the ids alone.
 */
import { Section } from "../../kit/card.tsx";
import { type Entry, EntryList } from "../../kit/entry-list.tsx";
import { timeText } from "../../kit/format.ts";
import { CountPill } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import type { DetailData, ProposalData, SignalData } from "./reads.ts";
import { kindText, many, pluginOf } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

/** Whether a plugin gave the signal: its id is then no event's, also where only the id is known. */
const isGiven = ({ eventId }: { readonly eventId: string }) =>
  eventId.startsWith("s-");

/** Where a signal leads: to its event in its task, and one a plugin gave to the task alone. */
export function eventAddress(
  factory: string,
  signal: Pick<SignalData, "eventId" | "taskId">,
): string | undefined {
  const { taskId, eventId } = signal;
  if (taskId === "") return undefined;
  return isGiven(signal)
    ? taskAddress(factory, taskId)
    : taskAddress(factory, taskId, eventId);
}

function entryOf(signal: SignalData, factory: string): Entry {
  const { eventId, taskId, title, kind, stage, worker, detail, link } = signal;
  const plugin = pluginOf(kind);
  const facts = [
    { text: kindText(kind) },
    stage !== undefined && { text: `stage ${stageName(stage)}`, known: stage },
    worker !== undefined && { text: `worker ${worker}` },
  ].filter((fact) => fact !== false);
  return {
    id: eventId,
    title:
      title ?? (taskId === "" ? "Its task is not recorded" : `Task ${taskId}`),
    of: title === undefined ? undefined : titledOf({ ...signal, id: taskId }),
    to: eventAddress(factory, signal),
    end: signal.time === "" ? eventId : timeText(signal.time),
    facts,
    lines: [
      { text: detail ?? "" },
      ...(signal.excerpt === undefined
        ? []
        : [
            {
              label:
                plugin === undefined
                  ? "From the log"
                  : `From the plugin ${plugin}`,
              text: signal.excerpt,
            },
          ]),
      ...(link === undefined
        ? []
        : [
            {
              label: "Evidence",
              text: link.kind === "outside" ? link.url : link.path,
              to: link,
            },
          ]),
    ],
  };
}

export function Signals(props: {
  readonly data: ProposalData;
  readonly detail: DetailData | null | undefined;
  readonly factory: string;
}) {
  const { data, detail, factory } = props;
  const signals: readonly SignalData[] =
    detail?.signals ??
    data.events.map(({ eventId, taskId }) => ({
      eventId,
      taskId,
      kind: "",
      time: "",
    }));
  const hidden = detail?.hiddenSignals ?? 0;
  if (signals.length === 0 && hidden === 0) return null;
  const count = detail?.signalCount ?? signals.length;
  const more = count - signals.length - hidden;
  const foot = [
    more > 0 ? `And ${many(more, "more signal")}.` : "",
    hidden > 0
      ? `${many(hidden, "signal")} hidden: grades of a scorer that is not validated.`
      : "",
  ].filter((part) => part !== "");
  return (
    <Section
      title="Signals"
      look="rows"
      beside={<CountPill count={count} label="signals" />}
      under={
        <Text
          look="note"
          text={
            // One pattern is of one kind: every signal is of the log, or every one of one plugin.
            signals.some(isGiven)
              ? "The signals of a plugin the proposal is made from. They are no events of the log: open one to see its task."
              : "The events of the log the proposal is made from. Open one to see it in its task."
          }
        />
      }
      {...(foot.length > 0 && {
        foot: <Text look="note" text={foot.join(" ")} />,
      })}
    >
      <EntryList
        label="The signals behind the proposal"
        empty={hidden > 0 ? "None of its signals is shown" : ""}
        entries={signals.map((signal) =>
          signal.kind === ""
            ? {
                id: signal.eventId,
                title:
                  signal.taskId === ""
                    ? "Its task is not recorded"
                    : `Task ${signal.taskId}`,
                to: eventAddress(factory, signal),
                end: signal.eventId,
                lines: [],
              }
            : entryOf(signal, factory),
        )}
      />
    </Section>
  );
}
