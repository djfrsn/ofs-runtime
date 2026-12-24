/** The rows of an agent's tool calls: one call, the one that is under way, and those of a turn. */
import { useQuery } from "@tanstack/react-query";
import { ActivityRow } from "../../kit/activity.tsx";
import { CallsBefore, CallsLine, NowRow } from "../../kit/activity-live.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import { type CallData, type CallsData, callsQuery } from "./activity-reads.ts";
import {
  callKey,
  isNamed,
  RowActions,
  Stored,
  unitKey,
  useLine,
  useMarks,
  useRows,
} from "./activity-row-parts.tsx";
import { callWords } from "./call-words.ts";
import { plural } from "./event-parts.ts";
import { clockText } from "./event-words.ts";
import { between, durationText } from "./words.ts";

/** The call that is under way, and for how long it has been. */
export function CallNow({ call }: { readonly call: CallData }) {
  const now = useClockTime(useRows().clock);
  return (
    <NowRow
      time={clockText(call.at)}
      at={call.at}
      what={callWords(call).what}
      beside={call.at === undefined ? "" : durationText(between(call.at, now))}
    />
  );
}

export function CallRow({ call }: { readonly call: CallData }) {
  const { open } = useRows();
  const id = callKey(call);
  const marks = useMarks({ call }, undefined);
  const line = useLine(id, "Show the whole command");
  const { icon, words, denied, took } = callWords(call);
  const time = clockText(call.at);
  return (
    <ActivityRow
      {...marks}
      id={id}
      time={time}
      at={call.at}
      icon={denied ? "lock" : icon}
      tone={denied ? "fail" : "plain"}
      words={words}
      line={line}
      end={took}
      actions={
        call.event !== undefined && (
          <RowActions
            event={call.event}
            row={id}
            what={`the call of ${time}`}
          />
        )
      }
    >
      {call.event !== undefined && open.has(`${id}/stored`) && (
        <Stored event={call.event} />
      )}
    </ActivityRow>
  );
}

/** How many calls of a turn are listed at first: the last ones. */
const LAST = 8;

/** The calls that are listed under the line of a turn, and what is said over them. */
function useListed(calls: CallsData, shown: boolean, all: boolean) {
  const { factory, task, of } = useRows();
  const { ask } = useServices();
  const { turn, from, to } = calls;
  const first = all ? from : Math.max(from, to - LAST);
  const read = useQuery({
    ...callsQuery(ask, { factory, task: task.id }, of, {
      turn,
      from: first,
      to,
    }),
    enabled: shown,
    // The calls that were listed stay while more of them are read.
    placeholderData: (before, query) =>
      query?.queryKey[4] === turn ? before : undefined,
  });
  const listed = read.data?.calls ?? [];
  if (read.data == null)
    return {
      listed,
      more: false,
      said: read.isError ? "The calls cannot be read." : "Loading the calls…",
    };
  const hidden = (listed[0]?.n ?? to + 1) - 1 - from;
  const count = hidden.toLocaleString("en-US");
  // The server gives no more than so many of the calls of one turn.
  const short = all && !read.isFetching;
  return {
    listed,
    more: !all,
    said:
      hidden <= 0
        ? undefined
        : short
          ? `${count} before these are not listed.`
          : `Show ${count} before these`,
  };
}

/** The calls of a turn: one line, and the calls once it is open. */
export function CallsGroup({ calls }: { readonly calls: CallsData }) {
  const { named, open, onOpen } = useRows();
  const key = unitKey({ calls });
  const wanted = named !== undefined && isNamed({ calls }, named);
  // The address opens the line its call is behind, until a person closes it.
  const shown = open.has(key) || (wanted && !open.has(`${key}/shut`));
  const all = wanted || open.has(`${key}/all`);
  const { listed, said, more } = useListed(calls, shown, all);
  const where = calls.to < calls.of ? "earlier in turn" : "in turn";
  return (
    <>
      <CallsLine
        text={plural(calls.to - calls.from, "tool call")}
        of={`${where} ${calls.n}`}
        open={shown}
        onOpen={(on) => {
          onOpen(key, on);
          if (wanted) onOpen(`${key}/shut`, !on);
        }}
      />
      {shown && said !== undefined && (
        <CallsBefore
          text={said}
          onShow={more ? () => onOpen(`${key}/all`, true) : undefined}
        />
      )}
      {shown &&
        listed.map((call) => <CallRow key={callKey(call)} call={call} />)}
    </>
  );
}
