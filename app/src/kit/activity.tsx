/**
 * What happened in one visit of a stage, event by event: the kinds they are narrowed by, and one row for each with its time, a tile and words. An event of a kind the page
 * does not know is a plain row with its type and what it carries, as text. A command is one line,
 * and a press shows all of it. What a long or a running activity adds is in `activity-live.tsx`.
 */
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RanOn, ModelName } from "./agent-mark.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./activity.css";
import { StageName } from "./stage-name.tsx";
import { stageName } from "./stage-words.ts";
import { Tooltip } from "./tooltip.tsx";

export function Activity(props: {
  /** None where it stands in a row that has the title: it is then no card of its own. */
  readonly title?: string | undefined;
  /** Its name where the title alone does not tell it from another on the page. */
  readonly label?: string | undefined;
  /** An agent is at work: more is coming. */
  readonly live?: boolean;
  /** At the end of the head: what the list hides until it is switched on. */
  readonly control?: ReactNode;
  /** Whose events are listed, and the kinds they are narrowed by. */
  readonly scope: ReactNode;
  readonly chips: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section
      className="ofs-activity"
      data-in-row={props.title === undefined || undefined}
      aria-label={props.label ?? props.title}
    >
      <div className="ofs-activity-head">
        {props.title !== undefined && <h2>{props.title}</h2>}
        {props.live && (
          <span className="ofs-activity-live">
            <span className="kit-live" data-state="run" aria-hidden="true" />
            Live
          </span>
        )}
        {props.control !== undefined && (
          <span className="ofs-activity-control">{props.control}</span>
        )}
      </div>
      <div className="ofs-activity-scope">{props.scope}</div>
      {props.chips}
      {props.children}
    </section>
  );
}

export interface ActivityChip {
  readonly value: string;
  readonly label: string;
  /** How many are of it; none where nobody counted. */
  readonly count?: number | undefined;
}

/** The kinds the rows are narrowed by. */
export const ActivityChips = (props: {
  readonly label: string;
  readonly chips: readonly ActivityChip[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}) => (
  <div role="group" aria-label={props.label} className="ofs-activity-chips">
    {props.chips.map(({ value, label, count }) => (
      <button
        key={value}
        type="button"
        className="ofs-activity-chip"
        aria-pressed={value === props.value}
        data-quiet={count === 0 || undefined}
        onClick={() => props.onChange(value)}
      >
        {label}
        {count !== undefined && <span>{count.toLocaleString("en-US")}</span>}
      </button>
    ))}
  </div>
);

/** How wide the rows are: a line that was cut is looked at again when it changes. */
const RowsWidth = createContext(0);

export function ActivityRows(props: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (list.current === null || !("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry?.contentRect.width ?? 0)),
    );
    sizes.observe(list.current);
    return () => sizes.disconnect();
  }, []);
  return (
    <RowsWidth value={width}>
      <ol ref={list} className="ofs-activity-rows" aria-label={props.label}>
        {props.children}
      </ol>
    </RowsWidth>
  );
}

/** What the tile of a row says of its event; `hue` is a stage's own. */
export type ActivityTone = "plain" | "ok" | "fail" | "stage" | "unknown";

/** A part of a row's words: an identifier, what stands out, what is said in passing. */
export type Word =
  | { readonly text: string }
  | { readonly code: string }
  /** A stage, by its identifier. */
  | { readonly stage: string }
  | { readonly strong: string }
  | { readonly quiet: string }
  /** What an agent ran on: its icon, which says its name, before the model. */
  | { readonly adapter: string; readonly model: string }
  /** A model alone, by its identifier. */
  | { readonly model: string }
  | { readonly ok: string }
  | { readonly fail: string };

const wordOf = (word: Word, at: number) => {
  if ("text" in word) return word.text;
  if ("code" in word) return <code key={at}>{word.code}</code>;
  if ("stage" in word) return <StageName key={at} id={word.stage} />;
  if ("strong" in word) return <b key={at}>{word.strong}</b>;
  if ("quiet" in word) return <q key={at}>{word.quiet}</q>;
  if ("adapter" in word) return <RanOn key={at} {...word} />;
  if ("model" in word) return <ModelName key={at} id={word.model} />;
  if ("ok" in word)
    return (
      <em key={at} data-tone="ok">
        {word.ok}
      </em>
    );
  return (
    <em key={at} data-tone="fail">
      {word.fail}
    </em>
  );
};

/** A row whose words are one line until a person asks for all of them. */
export interface OneLine {
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  /** What a press does, in words: `Show the whole command`. */
  readonly title: string;
}

/** Whether the words are longer than their line; once they are open that is known no more. */
function useCut(line: OneLine | undefined, words: readonly Word[]) {
  const ref = useRef<HTMLSpanElement>(null);
  const width = useContext(RowsWidth);
  const [cut, setCut] = useState(false);
  const several = words.some((word) =>
    String(Object.values(word)[0]).includes("\n"),
  );
  useLayoutEffect(() => {
    const of = ref.current;
    if (of !== null && line !== undefined && !line.open)
      setCut(of.scrollWidth > of.clientWidth);
  }, [line, words, width]);
  return { ref, cut: line !== undefined && (line.open || cut || several) };
}

/** The time, the tile and the words of a row; a button where there is more to show of them. */
function RowFace(props: {
  readonly line: OneLine | undefined;
  readonly words: readonly Word[];
  readonly from: string | undefined;
  readonly children: ReactNode;
}) {
  const { line, words } = props;
  const { ref, cut } = useCut(line, words);
  const face = (
    <>
      {props.children}
      <span
        ref={ref}
        className="ofs-activity-words"
        data-line={line && (line.open ? "open" : "one")}
      >
        {props.from !== undefined && (
          <span className="ofs-activity-from" title={props.from}>
            {stageName(props.from)}
          </span>
        )}
        {words.map(wordOf)}
      </span>
    </>
  );
  return line !== undefined && cut ? (
    <button
      type="button"
      className="ofs-activity-face"
      aria-expanded={line.open}
      title={line.open ? undefined : line.title}
      onClick={() => line.onOpen(!line.open)}
    >
      {face}
    </button>
  ) : (
    <div className="ofs-activity-face">{face}</div>
  );
}

export function ActivityRow(props: {
  readonly id: string;
  /** The time of the event, as the row shows it, and whole as its title. */
  readonly time: string;
  readonly at?: string | undefined;
  readonly icon?: RecordIconName | undefined;
  readonly tone: ActivityTone;
  /** A stage's hue, for the tile of a row about a stage. */
  readonly hue?: string | undefined;
  /** The stage the event is of, where the rows are of more than one. */
  readonly from?: string | undefined;
  readonly words: readonly Word[];
  /** The words are kept to one line, and a press shows all of them. */
  readonly line?: OneLine | undefined;
  /** At the end of the line: how long it took, a link that shows its output. */
  readonly end?: ReactNode;
  /** What can be done with the row, shown while the pointer or the focus is on it. */
  readonly actions?: ReactNode;
  /** Under the words: a text, a quotation, buttons. */
  readonly children?: ReactNode;
  /** The row an address named: marked, and it is the one that is read as the current. */
  readonly marked?: boolean;
  readonly ref?: Ref<HTMLLIElement> | undefined;
}) {
  return (
    <li
      ref={props.ref}
      id={props.id}
      className="ofs-activity-row"
      data-marked={props.marked || undefined}
      aria-current={props.marked ? "true" : undefined}
    >
      <div className="ofs-activity-line">
        <RowFace line={props.line} words={props.words} from={props.from}>
          <time title={props.at}>{props.time}</time>
          <span
            className="ofs-activity-tile"
            data-tone={props.tone}
            data-hue={props.hue}
            aria-hidden="true"
          >
            {props.tone === "unknown" || props.icon === undefined ? (
              "?"
            ) : (
              <RecordIcon name={props.icon} />
            )}
          </span>
        </RowFace>
        <span className="ofs-activity-end">
          {props.actions !== undefined && (
            <span className="ofs-activity-actions">{props.actions}</span>
          )}
          {props.end}
        </span>
      </div>
      {props.children}
    </li>
  );
}

/** A small button of a row, as an icon with its name beside it: copy its link, show what was stored. */
export const RowButton = (props: {
  readonly icon: RecordIconName;
  /** Its name, on hover and focus, and for a screen reader with what it is `of`. */
  readonly text: string;
  readonly of: string;
  readonly pressed?: boolean | undefined;
  /** Its name says what came of a press: it stays in sight for as long as that is said. */
  readonly says?: boolean | undefined;
  readonly onClick: () => void;
}) => (
  <Tooltip text={props.text} open={props.says === true}>
    <button
      type="button"
      className="ofs-activity-button"
      aria-label={`${props.text} of ${props.of}`}
      aria-pressed={props.pressed}
      data-says={props.says || undefined}
      onClick={props.onClick}
    >
      <RecordIcon name={props.icon} />
    </button>
  </Tooltip>
);

/** Under a row: the first words of what an agent said. */
export const ActivityQuote = (props: { readonly text: string }) => (
  <p className="ofs-activity-quote">{props.text}</p>
);

/** Under a row: buttons that show a text of the event. */
export const ActivityShows = (props: { readonly children: ReactNode }) => (
  <div className="ofs-activity-shows">{props.children}</div>
);

export const ShowButton = (props: {
  readonly text: string;
  readonly shown: boolean;
  readonly onClick: () => void;
}) => (
  <button
    type="button"
    className="ofs-activity-show"
    aria-expanded={props.shown}
    onClick={props.onClick}
  >
    {props.text}
  </button>
);

/** Under a row: a text as it was sent or stored. Text, never markup. */
export const ActivityText = (props: {
  readonly label: string;
  readonly text: string | undefined;
  readonly note?: string | undefined;
}) => (
  <div className="ofs-activity-text">
    {props.text !== undefined && (
      <pre tabIndex={0} aria-label={props.label}>
        {props.text}
      </pre>
    )}
    {props.note !== undefined && <p role="status">{props.note}</p>}
  </div>
);

/** In place of the rows: that there are none, or that they cannot be had. */
export const ActivityNote = (props: { readonly text: string }) => (
  <p className="ofs-activity-note">{props.text}</p>
);
