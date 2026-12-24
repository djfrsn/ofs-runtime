/**
 * The page of one record, as a task's: what stops it over both columns, then what happened beside
 * the facts about it. The third starting shape of a page (docs/design/language.md, "Layout").
 */
import { type KeyboardEvent, type ReactNode, useId } from "react";
import { addressOf, type Place } from "./place.ts";
import "./record.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { moveAmongTabs } from "./roving.ts";
import { Tooltip } from "./tooltip.tsx";

/** `over` stands over both columns; `side` goes under `children` where the window is narrow. */
export const Record = (props: {
  readonly over?: ReactNode;
  readonly side: ReactNode;
  /** The design sets a record that is under way a little closer than one that is not. */
  readonly close?: boolean;
  readonly children: ReactNode;
}) => (
  <div
    className="ofs-record-page"
    data-over={props.over ? true : undefined}
    data-close={props.close === true ? true : undefined}
  >
    {props.over}
    <div className="ofs-record-page-main">{props.children}</div>
    <aside className="ofs-record-page-side">{props.side}</aside>
  </div>
);

/** A control of the design for what cannot be done yet: off, in the focus order, and it says so. */
const NotBuiltMark = (props: {
  /** What it will do: its name. */
  readonly label: string;
  readonly icon: RecordIconName;
}) => (
  <Tooltip text="Not built yet">
    <button
      type="button"
      className="ofs-record-page-off"
      aria-disabled="true"
      aria-label={props.label}
    >
      <RecordIcon name={props.icon} />
    </button>
  </Tooltip>
);

/**
 * The name of the record under the way back to the list it is of, then its state and how it began
 * (`marks`), and one quiet line of who started it and when (`facts`).
 */
export function RecordHead(props: {
  readonly back: { readonly text: string; readonly to: Place };
  readonly title: string;
  /** All the record is known by: the title of its name. */
  readonly known?: string;
  /** What will change the name, which nothing does yet. */
  readonly rename?: string;
  readonly marks?: ReactNode;
  readonly facts?: string;
  /** A quiet act on the whole record, at the end of the line of its state. */
  readonly act?: ReactNode;
}) {
  const { back, title, known, rename, marks, facts, act } = props;
  return (
    <header className="ofs-record-page-head">
      <a className="ofs-record-page-back" href={addressOf(back.to)}>
        <RecordIcon name="back" />
        {back.text}
      </a>
      <div className="ofs-record-page-name">
        <h1 title={known ?? title}>{title}</h1>
        {rename !== undefined && <NotBuiltMark label={rename} icon="edit" />}
      </div>
      <div className="ofs-record-page-marks">
        {marks}
        {facts !== undefined && (
          <span className="ofs-record-page-facts">{facts}</span>
        )}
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

/**
 * What was asked for, in the words it was asked in: the width of the column, and a bounded height
 * it scrolls inside, so what happened is never pushed off the page. Its text is drawn by what is given (Markdown).
 */
export const RequestBubble = (props: {
  /** Whose words they are: the name of the region. */
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <section
    className="ofs-record-page-bubble"
    aria-label={props.label}
    tabIndex={0}
  >
    {props.children}
  </section>
);

/** What was asked for by something that is not a person: where it came from, over its words. */
export const RequestCard = (props: {
  /** `Request from the trigger`, and after it the name of what asked. */
  readonly from: string;
  readonly name: string;
  /** What it asked about, said in passing. */
  readonly about?: string | undefined;
  readonly text: string;
}) => (
  <div className="ofs-record-page-request">
    <div className="ofs-record-page-request-from">
      <RecordIcon name="trigger" />
      <b>{props.from}</b>
      <code>{props.name}</code>
      {props.about !== undefined && <span>{props.about}</span>}
    </div>
    <p>{props.text}</p>
  </div>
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
  readonly children: ReactNode;
}) {
  const id = useId();
  if (props.title === undefined)
    return <div className="ofs-side-card">{props.children}</div>;
  return (
    <section className="ofs-side-card" data-titled aria-labelledby={id}>
      <h2 id={id} className="ofs-side-title">
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

interface SideTab {
  readonly id: string;
  readonly label: string;
  /** Without it the tab is drawn where it belongs, switched off: it is not built yet. */
  readonly content?: ReactNode;
}

/**
 * The views of the facts card, one shown. A view that is not built yet is a tab that is off. The
 * arrow keys go from one to the next and show it at once, as in `StateTabs`.
 */
export function SideTabs(props: {
  readonly label: string;
  readonly tabs: readonly SideTab[];
  readonly shown: string;
  readonly onShow: (id: string) => void;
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

/** An identifier among the facts, and what is said in passing after a value. */
export const FactCode = (props: { readonly text: string }) => (
  <code className="ofs-fact-code">{props.text}</code>
);
export const FactNote = (props: { readonly text: string }) => (
  <span className="ofs-fact-note">{props.text}</span>
);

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

/** Where a step of a path stands: passed, where the record is now (and how), or not reached. */
export type PathState =
  | "done"
  | "wait"
  | "run"
  | "fail"
  | "held"
  | "ahead"
  | "closed"
  | "preapproved"
  | "stopped"
  | "hand";

const PATH_WORDS = {
  done: "passed",
  wait: "waits on a person here",
  run: "is here",
  fail: "failed here",
  held: "is held here",
  ahead: "not reached",
  closed: "passed without being opened",
  preapproved: "passed, answered ahead by a person's approval",
  stopped: "stopped here",
  hand: "reached by a person, outside the factory",
} satisfies Record<PathState, string>;

export interface PathStep {
  readonly id: string;
  readonly name: string;
  /** How deep it is nested: 0 at the outside. */
  readonly depth: number;
  readonly state: PathState;
  /** What is said of it in passing, after its name: "not opened". */
  readonly note?: string | undefined;
}

/**
 * The steps a record can take, in their order, each with where the record stands to it. Where a
 * person took it past a step, a line under them says what that mark means.
 */
export const PathList = (props: { readonly steps: readonly PathStep[] }) => (
  <>
    <ol className="ofs-path">
      {props.steps.map(({ id, name, depth, state, note }) => (
        <li key={id} data-state={state} data-depth={Math.min(depth, 3)}>
          <span className="ofs-path-dot" />
          {name}
          <span className="kit-spoken">: {PATH_WORDS[state]}</span>
          {note !== undefined && <span className="ofs-path-note">{note}</span>}
        </li>
      ))}
    </ol>
    {props.steps.some(({ state }) => state === "hand") && (
      <p className="ofs-path-foot">
        <span aria-hidden="true" />
        Finished by a person, outside the factory
      </p>
    )}
  </>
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
