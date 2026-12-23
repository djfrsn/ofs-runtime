/**
 * The signals behind a proposal: each event with the task it is of, what it is, and what the log
 * says of it. From a server that says no more than their ids, the ids alone.
 */
import { Section } from "../../kit/card.tsx";
import { type Entry, EntryList } from "../../kit/entry-list.tsx";
import { timeText } from "../../kit/format.ts";
import { CountPill } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { taskAddress } from "../../shell/address.ts";
import type { DetailData, ProposalData, SignalData } from "./reads.ts";
import { many } from "./words.ts";

function entryOf(signal: SignalData, factory: string): Entry {
  const { eventId, taskId, title, kind, stage, worker, detail } = signal;
  const facts = [
    kind.replaceAll("-", " "),
    stage !== undefined && `stage ${stage}`,
    worker !== undefined && `worker ${worker}`,
    signal.unvalidated === true && "judge not validated",
  ].filter((fact) => fact !== false);
  return {
    id: eventId,
    title:
      title ?? (taskId === "" ? "Its task is not recorded" : `Task ${taskId}`),
    to: taskId === "" ? undefined : taskAddress(factory, taskId, eventId),
    end: signal.time === "" ? eventId : timeText(signal.time),
    facts,
    lines: [
      { text: detail ?? "" },
      ...(signal.excerpt === undefined
        ? []
        : [{ label: "From the log", text: signal.excerpt }]),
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
  if (signals.length === 0) return null;
  const count = detail?.signalCount ?? signals.length;
  const more = count - signals.length;
  return (
    <Section
      title="Signals"
      look="rows"
      beside={<CountPill count={count} label="signals" />}
      under={
        <Text
          look="note"
          text="The events of the log the proposal is made from. Open one to see it in its task."
        />
      }
      {...(more > 0 && {
        foot: <Text look="note" text={`And ${many(more, "more signal")}.`} />,
      })}
    >
      <EntryList
        label="The events behind the proposal"
        empty=""
        entries={signals.map((signal) =>
          signal.kind === ""
            ? {
                id: signal.eventId,
                title:
                  signal.taskId === ""
                    ? "Its task is not recorded"
                    : `Task ${signal.taskId}`,
                to:
                  signal.taskId === ""
                    ? undefined
                    : taskAddress(factory, signal.taskId, signal.eventId),
                end: signal.eventId,
                lines: [],
              }
            : entryOf(signal, factory),
        )}
      />
    </Section>
  );
}
