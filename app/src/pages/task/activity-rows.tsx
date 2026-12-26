/**
 * The rows of the activity: an event, an agent turn, and what `activity-calls.tsx` draws of its
 * calls. An event of a kind the page does not know is a row like any other, with what it carries as
 * text.
 */
import { isPaused } from "../../data/under-way.ts";
import {
  ActivityQuote,
  ActivityRow,
  type ActivityTone,
  ActivityText,
  RowButton,
  type Word,
} from "../../kit/activity.tsx";
import { EndLink } from "../../kit/activity-live.tsx";
import type { RecordIconName } from "../../kit/record-icon.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { CallNow, CallRow, CallsGroup } from "./activity-calls.tsx";
import type { TurnData, UnitData } from "./activity-reads.ts";
import {
  RowActions,
  RowTexts,
  Stored,
  unitKey,
  useLine,
  useMarks,
  useRows,
} from "./activity-row-parts.tsx";
import { turnWords } from "./call-words.ts";
import type { ListedEventData } from "./depth-reads.ts";
import {
  clockText,
  type EventText,
  rowOf,
  unknownText,
} from "./event-words.ts";
import { stageLook } from "./stage-look.ts";

/** How the row of an event of a kind the page does not know is drawn: its type, as it was sent. */
function unknownRow(event: ListedEventData) {
  const tone: ActivityTone = "unknown";
  const words: Word[] = [
    { code: event.type },
    { quiet: " · unknown event kind, shown as sent" },
  ];
  return {
    icon: undefined,
    tone,
    hue: undefined,
    words,
    quote: undefined,
    texts: undefined,
  };
}

function EventRow({ event }: { readonly event: ListedEventData }) {
  const { open, onOpen } = useRows();
  const id = `event-${event.id}`;
  const marks = useMarks({ event }, event.stage);
  const line = useLine(id, "Show the whole line");
  const known = rowOf(event);
  const row = known ?? unknownRow(event);
  const time = clockText(event.time);
  const texts = row.texts ?? [];
  // One text is asked for on the line itself; several, each with its size, under it. The output of
  // what went well is seldom wanted: its button comes with the row's others.
  const [only] = texts.length === 1 ? texts : [];
  const asks =
    only === undefined
      ? undefined
      : {
          text: open.has(`${id}/${only.path}`)
            ? only.label.replace("Show", "Hide")
            : only.label,
          of: `the event of ${time}`,
          shown: open.has(`${id}/${only.path}`),
          onClick: () =>
            onOpen(`${id}/${only.path}`, !open.has(`${id}/${only.path}`)),
        };
  const well = row.tone === "ok";
  return (
    <ActivityRow
      {...marks}
      id={id}
      time={time}
      at={event.time}
      icon={row.icon}
      tone={row.tone}
      hue={row.hue}
      words={row.words}
      line={event.kind === "checks" ? line : undefined}
      end={asks !== undefined && !well && <EndLink {...asks} />}
      actions={
        <>
          {asks !== undefined && well && (
            <RowButton icon="terminal" {...asks} pressed={asks.shown} />
          )}
          <RowActions event={event.id} row={id} what={`the event of ${time}`} />
        </>
      }
    >
      {known === undefined && (
        <ActivityText
          label={`What ${event.type} carries`}
          text={unknownText(event)}
        />
      )}
      {row.quote !== undefined && <ActivityQuote text={row.quote} />}
      <RowTexts
        event={event.id}
        row={id}
        texts={texts}
        bare={only !== undefined}
      />
      {open.has(`${id}/stored`) && <Stored event={event.id} />}
    </ActivityRow>
  );
}

const TURN_TEXTS = [
  { label: "Show prompt", path: "payload.prompt", icon: "send" },
  { label: "Show reply", path: "payload.reply", icon: "back" },
] as const satisfies readonly (EventText & { readonly icon: RecordIconName })[];

/** What is given with a turn that has ended: its prompt and its reply. */
function TurnTexts(props: { readonly row: string; readonly what: string }) {
  const { open, onOpen } = useRows();
  return TURN_TEXTS.map(({ label, path, icon }) => {
    const key = `${props.row}/${path}`;
    return (
      <RowButton
        key={path}
        icon={icon}
        text={label.replace("Show p", "P").replace("Show r", "R")}
        of={props.what}
        pressed={open.has(key)}
        onClick={() => onOpen(key, !open.has(key))}
      />
    );
  });
}

/** The words of the turn that is running count its time. */
function RunningTurn({ turn }: { readonly turn: TurnData }) {
  return <TurnRow turn={turn} now={useClockTime(useRows().clock)} />;
}

function TurnRow(props: {
  readonly turn: TurnData;
  readonly now?: string | undefined;
}) {
  const { turn } = props;
  const { task, open } = useRows();
  const id = `turn-${turn.seq}`;
  const marks = useMarks({ turn }, turn.stage);
  const line = useLine(id, "Show the whole line");
  const { words, end } = turnWords(turn, task.stageVisits, props.now);
  const event = turn.events.at(-1);
  const ended = turn.endedAt !== undefined;
  const what = `agent turn ${turn.n}`;
  return (
    <ActivityRow
      {...marks}
      id={id}
      time={clockText(turn.startedAt)}
      at={turn.startedAt}
      icon="worker"
      tone="stage"
      hue={stageLook(turn.stage ?? "").hue}
      words={words}
      line={line}
      end={end}
      actions={
        event !== undefined && (
          <>
            {ended && <TurnTexts row={id} what={what} />}
            <RowActions event={event} row={id} what={what} />
          </>
        )
      }
    >
      {event !== undefined && ended && (
        <RowTexts event={event} row={id} texts={TURN_TEXTS} bare />
      )}
      {event !== undefined && open.has(`${id}/stored`) && (
        <Stored event={event} />
      )}
    </ActivityRow>
  );
}

export function UnitRow({ unit }: { readonly unit: UnitData }) {
  const { now, task } = useRows();
  const paused = isPaused(task);
  if ("event" in unit) return <EventRow event={unit.event} />;
  if ("turn" in unit)
    return unit.turn.running && !paused ? (
      <RunningTurn turn={unit.turn} />
    ) : (
      <TurnRow turn={unit.turn} />
    );
  if ("calls" in unit) return <CallsGroup calls={unit.calls} />;
  return unitKey(unit) === now && !paused ? (
    <CallNow call={unit.call} />
  ) : (
    <CallRow call={unit.call} />
  );
}
