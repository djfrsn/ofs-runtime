/**
 * What happened in one visit of a stage, event by event: how many there are, the kinds they are
 * narrowed by, and one row for each with its time, a tile and words. An event of a kind the page
 * does not know is a plain row with its type and what it carries, as text. A row that arrives is
 * added after the last, so nothing that is on the screen moves.
 */
import type { ReactNode, Ref } from "react";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./activity.css";
import { Tooltip } from "./tooltip.tsx";

export function Activity(props: {
  readonly title: string;
  /** Its name where the title alone does not tell it from another on the page. */
  readonly label?: string | undefined;
  /** How many events, in words. */
  readonly count: string;
  /** At the end of the head: what the list hides until it is switched on. */
  readonly control?: ReactNode;
  /** Whose events are listed, and the kinds they are narrowed by. */
  readonly scope: ReactNode;
  readonly chips: ReactNode;
  readonly children: ReactNode;
  /** Under the rows: how many are shown, and the way to more. */
  readonly foot?: ReactNode;
}) {
  return (
    <section className="ofs-activity" aria-label={props.label ?? props.title}>
      <div className="ofs-activity-head">
        <h2>{props.title}</h2>
        <span className="ofs-activity-count">{props.count}</span>
        {props.control !== undefined && (
          <span className="ofs-activity-control">{props.control}</span>
        )}
      </div>
      <div className="ofs-activity-scope">{props.scope}</div>
      {props.chips}
      {props.children}
      {props.foot !== undefined && (
        <div className="ofs-activity-foot">{props.foot}</div>
      )}
    </section>
  );
}

export interface ActivityChip {
  readonly value: string;
  readonly label: string;
  /** How many are of it; none where nobody counted. */
  readonly count?: number | undefined;
}

/** The kinds the rows are narrowed by. One with nothing in it is quiet, and can still be chosen. */
export const ActivityChips = (props: {
  readonly label: string;
  readonly chips: readonly ActivityChip[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The list cannot be narrowed yet: every chip is off, and its tooltip says so. */
  readonly notBuilt?: boolean;
}) => (
  // biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a set of fields
  <div role="group" aria-label={props.label} className="ofs-activity-chips">
    {props.chips.map(({ value, label, count }) => {
      const chip = (
        <button
          key={value}
          type="button"
          className="ofs-activity-chip"
          aria-pressed={!props.notBuilt && value === props.value}
          aria-disabled={props.notBuilt || undefined}
          data-quiet={count === 0 || undefined}
          onClick={() => {
            if (!props.notBuilt) props.onChange(value);
          }}
        >
          {label}
          {count !== undefined && <span>{count.toLocaleString("en-US")}</span>}
        </button>
      );
      return props.notBuilt ? (
        <Tooltip key={value} text="Not built yet">
          {chip}
        </Tooltip>
      ) : (
        chip
      );
    })}
  </div>
);

export const ActivityRows = (props: {
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <ol className="ofs-activity-rows" aria-label={props.label}>
    {props.children}
  </ol>
);

/** What the tile of a row says of its event; `hue` is a stage's own. */
export type ActivityTone = "plain" | "ok" | "fail" | "stage" | "unknown";

/** A part of a row's words: an identifier, what stands out, what is said in passing. */
export type Word =
  | { readonly text: string }
  | { readonly code: string }
  | { readonly strong: string }
  | { readonly quiet: string }
  | { readonly ok: string }
  | { readonly fail: string };

const wordOf = (word: Word, at: number) => {
  if ("text" in word) return word.text;
  if ("code" in word) return <code key={at}>{word.code}</code>;
  if ("strong" in word) return <b key={at}>{word.strong}</b>;
  if ("quiet" in word) return <q key={at}>{word.quiet}</q>;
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
        <span className="ofs-activity-words">
          {props.from !== undefined && (
            <span className="ofs-activity-from">{props.from}</span>
          )}
          {props.words.map(wordOf)}
        </span>
        {props.actions !== undefined && (
          <span className="ofs-activity-actions">{props.actions}</span>
        )}
      </div>
      {props.children}
    </li>
  );
}

/** A small button of a row: copy its link, show what was stored. */
export const RowButton = (props: {
  readonly text: string;
  readonly of: string;
  readonly pressed?: boolean | undefined;
  readonly onClick: () => void;
}) => (
  <button
    type="button"
    className="ofs-activity-button"
    aria-pressed={props.pressed}
    onClick={props.onClick}
  >
    {props.text}
    <span className="kit-spoken"> of {props.of}</span>
  </button>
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
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must take the focus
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

/** At the card's end: how many rows are shown, and the way to more of them. */
export const ActivityMore = (props: {
  readonly text: string;
  readonly more?: string | undefined;
  readonly busy?: boolean;
  readonly onMore?: (() => void) | undefined;
}) => (
  <>
    <span role="status">{props.text}</span>
    {props.more !== undefined && (
      <button
        type="button"
        className="ofs-activity-more"
        aria-busy={props.busy || undefined}
        onClick={props.onMore}
      >
        {props.more}
      </button>
    )}
  </>
);
