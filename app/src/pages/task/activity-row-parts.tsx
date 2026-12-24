/**
 * What the rows of the activity have in common: whose they are, what is open of each (the list
 * keeps it, so that a row that moves keeps it too), their keys, and their buttons and texts.
 */
import { createContext, useContext, useState } from "react";
import {
  ActivityShows,
  ActivityText,
  RowButton,
  ShowButton,
} from "../../kit/activity.tsx";
import { taskAddress } from "../../shell/address.ts";
import type { ActivityOf, CallData, UnitData } from "./activity-reads.ts";
import { type EventText, sizeText } from "./event-words.ts";
import type { TaskData } from "./reads.ts";
import { useEventText, useRawEvent } from "./visit-reads.ts";

/** The event an address names: its id, and the call it is of when it is a permission. */
export interface Named {
  readonly id: string;
  readonly kind?: string | undefined;
  readonly call?: { readonly turn: number; readonly n: number } | undefined;
}

interface Rows {
  readonly factory: string;
  readonly task: TaskData;
  readonly of: ActivityOf;
  readonly named: Named | undefined;
  readonly onNamed: (row: HTMLLIElement | null) => void;
  /** The server's time when the task was last read: what is under way is counted from it. */
  readonly clock: string;
  /** The key of the call that is under way. */
  readonly now: string | undefined;
  /** What a person has open, by the key of the row and the part of it. */
  readonly open: ReadonlySet<string>;
  readonly onOpen: (key: string, open: boolean) => void;
}

const RowsContext = createContext<Rows | undefined>(undefined);
export const RowsOf = RowsContext.Provider;

export function useRows(): Rows {
  const rows = useContext(RowsContext);
  if (rows === undefined) throw new Error("a row stands in a list of rows");
  return rows;
}

export const callKey = ({ turn, n }: Pick<CallData, "turn" | "n">) =>
  `call-${turn}-${n}`;

/** What a row is known by, the same while its turn runs and after. */
export function unitKey(unit: UnitData): string {
  if ("event" in unit) return `event-${unit.event.id}`;
  if ("turn" in unit) return `turn-${unit.turn.seq}`;
  if ("call" in unit) return callKey(unit.call);
  return `calls-${unit.calls.turn}`;
}

/** The row, or the line of calls it is behind, is the one the address names. */
export function isNamed(unit: UnitData, named: Named): boolean {
  if ("event" in unit) return unit.event.id === named.id;
  if ("turn" in unit) return unit.turn.events.includes(named.id);
  if (named.call === undefined) return false;
  if ("call" in unit)
    return unit.call.turn === named.call.turn && unit.call.n === named.call.n;
  const { turn, from, to } = unit.calls;
  return turn === named.call.turn && named.call.n > from && named.call.n <= to;
}

function ShownText(props: {
  readonly event: string;
  readonly text: EventText;
}) {
  const { task } = useRows();
  const { text, note } = useEventText(
    task.id,
    props.event,
    props.text.path,
    true,
  );
  return (
    <ActivityText
      label={props.text.label.replace("Show", "The")}
      text={text}
      note={note}
    />
  );
}

export function Stored({ event }: { readonly event: string }) {
  const { task } = useRows();
  const { text, note } = useRawEvent(task.id, event, true);
  return <ActivityText label="The stored event" text={text} note={note} />;
}

const COPY = {
  no: "Copy link",
  yes: "Copied",
  refused: "Not copied",
} satisfies Readonly<Record<string, string>>;

/** What a person can do with a row: copy its address, and see the event as it is stored. */
export function RowActions(props: {
  /** The event the row is of, or its last. */
  readonly event: string;
  readonly row: string;
  readonly what: string;
}) {
  const { factory, task, open, onOpen } = useRows();
  const [copied, setCopied] = useState<keyof typeof COPY>("no");
  const stored = `${props.row}/stored`;
  const copy = async () => {
    try {
      const address = taskAddress(factory, task.id, props.event);
      await navigator.clipboard.writeText(
        new URL(address, window.location.href).href,
      );
      setCopied("yes");
    } catch {
      setCopied("refused");
    }
  };
  return (
    <>
      <RowButton
        text={COPY[copied]}
        of={props.what}
        onClick={() => void copy()}
      />
      <RowButton
        text="View JSON"
        of={props.what}
        pressed={open.has(stored)}
        onClick={() => onOpen(stored, !open.has(stored))}
      />
    </>
  );
}

/** The texts an event carries by reference: a button for each, and the ones that are shown. */
export function RowTexts(props: {
  readonly event: string;
  readonly row: string;
  readonly texts: readonly EventText[];
  /** The buttons stand elsewhere on the row. */
  readonly bare?: boolean;
}) {
  const { open, onOpen } = useRows();
  const { event, row, texts } = props;
  if (texts.length === 0) return null;
  return (
    <>
      {!props.bare && (
        <ActivityShows>
          {texts.map(({ path, label, size }) => {
            const key = `${row}/${path}`;
            const shown = open.has(key);
            return (
              <ShowButton
                key={path}
                text={
                  (shown ? label.replace("Show", "Hide") : label) +
                  (size === undefined ? "" : ` · ${sizeText(size)}`)
                }
                shown={shown}
                onClick={() => onOpen(key, !shown)}
              />
            );
          })}
        </ActivityShows>
      )}
      {texts
        .filter(({ path }) => open.has(`${row}/${path}`))
        .map((text) => (
          <ShownText key={text.path} event={event} text={text} />
        ))}
    </>
  );
}

/** Words that are kept to a line, and what opens them. */
export function useLine(row: string, title: string) {
  const { open, onOpen } = useRows();
  const key = `${row}/line`;
  return {
    open: open.has(key),
    onOpen: (on: boolean) => onOpen(key, on),
    title,
  };
}

/** What a row has where the address names it, and the stage where the rows are of several. */
export function useMarks(unit: UnitData, stage: string | undefined) {
  const { of, named, onNamed } = useRows();
  const marked = named !== undefined && isNamed(unit, named);
  return {
    marked,
    ref: marked ? onNamed : undefined,
    from: of === "all" ? stage : undefined,
  };
}
