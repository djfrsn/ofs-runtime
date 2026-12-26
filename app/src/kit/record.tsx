/**
 * The page of one record, as a task's: what stops it over both columns, then what happened beside
 * the facts about it. The third starting shape of a page (docs/design/language.md, "Layout").
 */
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useId,
} from "react";
import { CopyButton } from "./copy-button.tsx";
import { addressOf, type Place } from "./place.ts";
import "./record.css";
import { Icon, type IconName } from "./icon.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { RecordName, type Rename } from "./record-name.tsx";
import { moveAmongTabs } from "./roving.ts";
import { Tooltip } from "./tooltip.tsx";

/**
 * Where the page is higher than the browser's window, the box at its end lies over the end of what
 * scrolls. What the keyboard comes to in there is brought out from under it: the page goes to its end.
 */
function overTheBox({ currentTarget, target }: FocusEvent<HTMLElement>) {
  if (target.matches(":focus-visible") && target.closest(".ofs-window"))
    currentTarget.scrollIntoView({ block: "end" });
}

/**
 * `over` stands over both columns; `side` goes under `children` where the browser's window is
 * narrow.
 */
export const Record = (props: {
  readonly over?: ReactNode;
  readonly side: ReactNode;
  /** The design sets a record that is under way a little closer than one that is not. */
  readonly close?: boolean;
  /** As high as the page area: one of its children scrolls (`FollowWindow`), and the rest stay. */
  readonly window?: boolean;
  readonly children: ReactNode;
}) => (
  <div
    className="ofs-record-page"
    data-over={props.over ? true : undefined}
    data-close={props.close === true ? true : undefined}
    data-window={props.window === true ? true : undefined}
  >
    {props.over !== undefined && (
      <div className="ofs-record-page-over">{props.over}</div>
    )}
    <div
      className="ofs-record-page-main"
      onFocus={props.window === true ? overTheBox : undefined}
    >
      {props.children}
    </div>
    <aside className="ofs-record-page-side">{props.side}</aside>
  </div>
);

/** Puts the focus on the tab that is open: of the views of what happened, or of the facts beside it. */
export const focusTab = (record: Element, of: "main" | "side") =>
  record
    .querySelector<HTMLElement>(
      `.ofs-record-page-${of} [role=tab][aria-selected=true]`,
    )
    ?.focus();

/** The ticket of a record, an identifier; nothing for one that has none. */
export const RecordTicket = (props: { readonly ticket: string | undefined }) =>
  props.ticket !== undefined && (
    <code className="ofs-record-page-ticket">{props.ticket}</code>
  );

/**
 * The name of the record under the way back to the list it is of, then its state and who started it
 * (`marks`) and its ticket.
 */
export function RecordHead(props: {
  readonly back: { readonly text: string; readonly to: Place };
  readonly title: string;
  /** All the record is known by: the title of its name. */
  readonly known?: string;
  /** Its ticket, an identifier: after its state, on the line under the name. */
  readonly ticket?: string | undefined;
  /** The name is none yet: the start of the request stands in for it. */
  readonly standIn?: boolean | undefined;
  /** The pencil beside the name, that changes it in its place. */
  readonly rename?: Rename;
  readonly marks?: ReactNode;
  /** A quiet act on the whole record, at the end of the line of its state. */
  readonly act?: ReactNode;
}) {
  const { back, title, known, standIn, rename, marks, act } = props;
  return (
    <header className="ofs-record-page-head">
      <a className="ofs-record-page-back" href={addressOf(back.to)}>
        <RecordIcon name="back" />
        {back.text}
      </a>
      <RecordName
        title={title}
        known={known ?? title}
        standIn={standIn}
        rename={rename}
      />
      <div className="ofs-record-page-marks">
        {marks} <RecordTicket ticket={props.ticket} />{" "}
        {act !== undefined && (
          <span className="ofs-record-page-act">{act}</span>
        )}
      </div>
    </header>
  );
}

/** What happened, under the name: the parts one under the other. */
export const RecordBody = (props: { readonly children: ReactNode }) => (
  <div className="ofs-record-page-body">{props.children}</div>
);

/** A state or a fact as a pill with an edge and no fill: queued, cancelled, resolved. */
export const PlainPill = (props: {
  readonly text: string;
  /** An identifier after the word, as a commit. */
  readonly code?: string | undefined;
  readonly icon?: RecordIconName;
  readonly detail?: string;
  /** What a person finished: on green, as no other state of a record has it. */
  readonly good?: boolean;
}) => (
  <span
    className="ofs-plain-pill"
    title={props.detail ?? props.text}
    data-good={props.good === true ? true : undefined}
  >
    {props.icon !== undefined && <RecordIcon name={props.icon} />}
    {props.text}
    {props.code !== undefined && <code>{props.code}</code>}
  </span>
);

/** In the place of what happened, while nothing has: a mark, what is so, and what comes next. */
export const NothingYet = (props: {
  readonly title: string;
  readonly text: string;
}) => (
  <div className="ofs-record-page-nothing">
    <span>
      <RecordIcon name="clock" />
    </span>
    <b>{props.title}</b>
    <p>{props.text}</p>
  </div>
);

/** One quiet line under what happened, as where a reply will be once there is whom to reply to. */
export const QuietLine = (props: { readonly text: string }) => (
  <p className="ofs-record-page-quiet">{props.text}</p>
);

/** Something of the machine that keeps the record from moving, in a strip over everything. */
export const Strip = (props: {
  readonly label: string;
  /** What is so, in a few strong words, and the rest of the sentence. */
  readonly title: string;
  readonly text: string;
  readonly action?: ReactNode;
}) => (
  <section className="ofs-record-page-strip" aria-label={props.label}>
    <span className="ofs-record-page-strip-tile">
      <RecordIcon name="power" />
    </span>
    <p>
      <b>{props.title}</b> {props.text}
    </p>
    {props.action}
  </section>
);

/** A card of the column beside what happened. With `title` it has a heading and room of its own. */
export function SideCard(props: {
  readonly title?: string;
  /** Where the title leads: the whole of what the card is a part of. */
  readonly to?: Place | undefined;
  /** At the end of the title's line: where from, and when. */
  readonly beside?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  if (props.title === undefined)
    return <div className="ofs-side-card">{props.children}</div>;
  return (
    <section className="ofs-side-card" data-titled aria-labelledby={id}>
      <h2 id={id} className="ofs-side-title">
        {props.to === undefined ? (
          props.title
        ) : (
          <a href={addressOf(props.to)}>{props.title}</a>
        )}
      </h2>
      {props.beside !== undefined && (
        <span className="ofs-side-beside">{props.beside}</span>
      )}
      {props.children}
    </section>
  );
}

interface SideTab<Id extends string> {
  readonly id: Id;
  readonly label: string;
  /** Without it the tab is drawn where it belongs, switched off: it is not built yet. */
  readonly content?: ReactNode;
}

/**
 * The views of the facts card, one shown. A view that is not built yet is a tab that is off. The
 * arrow keys go from one to the next and show it at once, as in `StateTabs`.
 */
export function SideTabs<Id extends string>(props: {
  readonly label: string;
  readonly tabs: readonly SideTab<Id>[];
  readonly shown: NoInfer<Id>;
  readonly onShow: (id: NoInfer<Id>) => void;
}) {
  const { label, tabs, shown, onShow } = props;
  const base = useId();
  const open = tabs.find(({ id }) => id === shown);
  // One stop for the keyboard: the tab that is shown, or the first when none is.
  const stop = Math.max(
    tabs.findIndex((tab) => tab.id === shown && tab.content !== undefined),
    0,
  );
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = tabs[moveAmongTabs(event) ?? -1];
    if (to?.content !== undefined) onShow(to.id);
  };
  return (
    <>
      <div
        className="ofs-side-tabs"
        role="tablist"
        aria-label={label}
        onKeyDown={move}
      >
        {tabs.map((tab, at) =>
          tab.content === undefined ? (
            <Tooltip key={tab.id} text="Not built yet">
              <button
                type="button"
                role="tab"
                className="ofs-side-tab"
                aria-selected="false"
                aria-disabled="true"
                // Reached by the arrow keys from the tab that is shown.
                tabIndex={at === stop ? 0 : -1}
              >
                {tab.label}
              </button>
            </Tooltip>
          ) : (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${base}-${tab.id}`}
              className="ofs-side-tab"
              aria-selected={tab.id === shown}
              tabIndex={at === stop ? 0 : -1}
              aria-controls={`${base}-panel`}
              onClick={() => onShow(tab.id)}
            >
              {tab.label}
            </button>
          ),
        )}
      </div>
      {open !== undefined && (
        <div
          role="tabpanel"
          id={`${base}-panel`}
          aria-labelledby={`${base}-${open.id}`}
        >
          {open.content}
        </div>
      )}
    </>
  );
}

export interface FactRow {
  readonly label: string;
  readonly value: ReactNode;
}

/**
 * An identifier or a name among the facts, and what is said in passing after a value. `detail` is
 * the identifier of what a name stands for, as its title.
 */
export const FactCode = (props: {
  readonly text: string;
  readonly detail?: string;
}) => (
  <code className="ofs-fact-code" title={props.detail}>
    {props.text}
  </code>
);
export const FactNote = (props: {
  readonly text: string;
  readonly detail?: string;
}) => (
  <span className="ofs-fact-note" title={props.detail}>
    {props.text}
  </span>
);

/** Under a value, on a line of its own: how it came to be that. */
export const FactReason = (props: {
  readonly icon: IconName;
  readonly text: string;
}) => (
  <span className="ofs-fact-reason">
    <Icon name={props.icon} size="small" fine />
    <span>{props.text}</span>
  </span>
);

/** As many characters as tell the end of a long name from another's. */
const NAME_END = 10;

/**
 * A long name that a person copies, on one line: without room its start is cut, up to `end`, and
 * the whole is there while it is pointed at or focused. The button after it copies the whole.
 */
export function FactName(props: {
  readonly text: string;
  /** What tells it from others, at its end: it is never cut. */
  readonly end?: string;
  /** What it is, for the button's name: `the branch`. */
  readonly of: string;
  /** Said in passing after it. */
  readonly children?: ReactNode;
}) {
  const { text, end = "" } = props;
  const kept =
    end !== "" && text.endsWith(end)
      ? end.length
      : Math.min(NAME_END, text.length);
  const at = text.length - kept;
  return (
    <span className="ofs-fact-name">
      <Tooltip text={text} stays>
        <code className="ofs-fact-code" tabIndex={0}>
          <span>{text.slice(0, at)}</span>
          <span>{text.slice(at)}</span>
        </code>
      </Tooltip>
      {props.children}
      <CopyButton text={text} of={props.of} />
    </span>
  );
}

/** The facts about one record: a label and its value in each row. */
export const FactRows = (props: { readonly rows: readonly FactRow[] }) => (
  <dl className="ofs-fact-rows">
    {props.rows.map(({ label, value }) => (
      <div key={label} className="ofs-fact-row">
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

/**
 * What stops a record, or how it ended, over both columns: what is so, more of it in a sentence,
 * and at its end what a person can do. `fail` for something wrong, `quiet` for an end a person chose.
 */
const NOTICE_ICON = {
  fail: "warning",
  quiet: "cross",
  hand: "hand",
  found: "find",
} satisfies { [tone: string]: RecordIconName };

export function Notice(props: {
  /**
   * `hand` for a record a person finished, `found` for one whose work was found where it was to go:
   * both on the card's own surface.
   */
  readonly tone: "fail" | "quiet" | "hand" | "found";
  /** In place of the tone's own. */
  readonly icon?: RecordIconName;
  readonly label: string;
  readonly title: ReactNode;
  /** After the title, said in passing: when. */
  readonly when?: string | undefined;
  readonly children?: ReactNode;
  /** One smaller line under the sentence. */
  readonly foot?: string | undefined;
  readonly actions?: ReactNode;
}) {
  const { tone, label, title, when, children, foot, actions } = props;
  return (
    <section className="ofs-notice" data-tone={tone} aria-label={label}>
      <span className="ofs-notice-tile">
        <RecordIcon name={props.icon ?? NOTICE_ICON[tone]} />
      </span>
      <div className="ofs-notice-words">
        <h2 className="ofs-notice-title">
          {title}
          {when !== undefined && <span> · {when}</span>}
        </h2>
        {children !== undefined && (
          <p className="ofs-notice-text">{children}</p>
        )}
        {foot !== undefined && <p className="ofs-notice-foot">{foot}</p>}
      </div>
      {actions !== undefined && (
        <div className="ofs-notice-actions">{actions}</div>
      )}
    </section>
  );
}

/** A card over both columns that opens under a notice, as the form that marks a record resolved. */
export function OverCard(props: {
  readonly title: string;
  /** At the end of the title's line: that the page only reads. */
  readonly beside?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ofs-over-card" aria-labelledby={id}>
      <div className="ofs-over-head">
        <h2 id={id}>{props.title}</h2>
        {props.beside}
      </div>
      {props.children}
    </section>
  );
}

/** A mark with an icon and a word, as "Read only". */
export const QuietMark = (props: {
  readonly icon: RecordIconName;
  readonly text: string;
}) => (
  <span className="ofs-quiet-mark">
    <RecordIcon name={props.icon} />
    {props.text}
  </span>
);
