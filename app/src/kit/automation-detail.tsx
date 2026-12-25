/**
 * One automation, as the AutomationPoll board draws it: a number in its
 * card, what its file says in rows under hairlines, the items of a poll, a limit with its bar, the
 * polls in their table, and the note about the runner.
 */
import { Fragment, type ReactNode, useState } from "react";
import { Icon } from "./icon.tsx";
import { type Titled, TitleLink, TitleWords, WholeTitle } from "./title.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./card.css";
import "./automation-detail.css";

/** The parts of one automation's page, one under the other with the design's room between. */
export const DetailPage = (props: { readonly children: ReactNode }) => (
  <div className="ofs-detail-page">{props.children}</div>
);

/** The numbers of an automation side by side; they wrap where there is no room. */
export const PollNumbers = (props: { readonly children: ReactNode }) => (
  <div className="ofs-poll-numbers">{props.children}</div>
);

/** The wide column of cards and, beside it, the narrow one; one under the other where it is narrow. */
export const DetailColumns = (props: {
  readonly main: ReactNode;
  readonly side: ReactNode;
}) => (
  <div className="ofs-detail-columns">
    <div className="ofs-detail-main">{props.main}</div>
    <div className="ofs-detail-side">{props.side}</div>
  </div>
);

/** A card of the page: its title, what stands at the end of its head, and its content. */
export const DetailCard = (props: {
  readonly title: string;
  readonly end?: ReactNode;
  /** Its last thing is a note or a foot: less room under it. */
  readonly tight?: boolean;
  readonly children: ReactNode;
}) => (
  <section
    className="kit-box ofs-detail-card"
    data-tight={props.tight || undefined}
    aria-label={props.title}
  >
    <div className="ofs-detail-card-head">
      <h2>{props.title}</h2>
      {props.end !== undefined && (
        <span className="ofs-detail-card-end">{props.end}</span>
      )}
    </div>
    {props.children}
  </section>
);

/** A quiet sentence at the end of a card. */
export const DetailNote = (props: { readonly text: string }) => (
  <p className="ofs-detail-note">{props.text}</p>
);

/** The controls of the page's head, side by side. */
export const DetailActions = (props: { readonly children: ReactNode }) => (
  <div className="ofs-detail-actions">{props.children}</div>
);

/** One number of an automation in a card of its own: its name, the number, and what stands after it. */
export const PollNumber = (props: {
  readonly label: string;
  /** Null where there is none. */
  readonly value: string | null;
  /** Smaller words after the number: `of 288`. */
  readonly unit?: string;
  /** A state after the number, in a chip: `ok`. */
  readonly chip?: { readonly text: string; readonly tone: "ok" | "fail" };
  /** Why there is no number, or what the number hides: a line under it. */
  readonly note?: string;
}) => (
  // A group with a name: the number and its name are read as one.
  <div className="ofs-poll-number" role="group" aria-label={props.label}>
    <div className="ofs-poll-number-label">{props.label}</div>
    <div className="ofs-poll-number-line">
      <span className="ofs-poll-number-value">{props.value ?? "–"}</span>
      {props.unit !== undefined && (
        <span className="ofs-poll-number-unit">{props.unit}</span>
      )}
      {props.chip !== undefined && (
        <span className="ofs-poll-chip" data-tone={props.chip.tone}>
          {props.chip.text}
        </span>
      )}
    </div>
    {props.note !== undefined && (
      <div className="ofs-poll-number-note" title={props.note}>
        {props.note}
      </div>
    )}
  </div>
);

export interface FactRow {
  readonly label: string;
  /** A command or a name of the file, in a chip. */
  readonly code?: string;
  /** An identifier as it is written, or the name of a stage. */
  readonly mono?: string;
  /** The identifier of what `mono` names, for the title. */
  readonly known?: string | undefined;
  /** Plain words; after `code` or `mono`, quieter and behind a dot. */
  readonly text?: string;
}

/** What a file says, a row for each thing under a hairline. */
export const FactRows = (props: { readonly rows: readonly FactRow[] }) => (
  <dl className="ofs-file-facts">
    {props.rows.map(({ label, code, mono, known = mono, text }) => {
      const lead = code !== undefined || mono !== undefined;
      return (
        <div key={label} className="ofs-file-fact">
          <dt>{label}</dt>
          <dd title={[code, known, text].filter(Boolean).join(" · ")}>
            {code !== undefined && <code>{code}</code>}
            {mono !== undefined && <span data-mono="true">{mono}</span>}
            {text !== undefined && (
              <span data-after={lead || undefined}>
                {lead ? ` · ${text}` : text}
              </span>
            )}
          </dd>
        </div>
      );
    })}
  </dl>
);

export interface PollItem {
  /** The item's key, as its source gave it. */
  readonly id: string;
  /** Its title, or what stands for one. */
  readonly title: string;
  /** The title is what a task is called: this, with its ticket under it. */
  readonly of?: Titled;
  readonly under: string;
  readonly state: string;
  /** `run` is a task that was started. */
  readonly tone?: "run";
  /** The address the row leads to. */
  readonly to?: string;
}

function ItemWords({ item }: { readonly item: PollItem }) {
  return (
    <>
      <span className="ofs-poll-item-key" title={item.id}>
        {item.id}
      </span>
      <span className="ofs-poll-item-words">
        {item.of === undefined ? (
          <span className="ofs-poll-item-title" title={item.title}>
            {item.title}
          </span>
        ) : (
          <TitleWords of={item.of} />
        )}
        <span className="ofs-poll-item-under" title={item.under}>
          {item.under}
        </span>
      </span>
      <span className="ofs-poll-item-chip" data-tone={item.tone}>
        {item.state}
      </span>
      {item.to !== undefined && <Icon name="chevron" size="small" />}
    </>
  );
}

/** The items of a poll, each with its key, what it is, and what the poll did with it. */
export const PollItems = (props: {
  readonly items: readonly PollItem[];
  /** Why there is none. */
  readonly empty: string;
}) =>
  props.items.length === 0 ? (
    <p className="ofs-poll-items-none">{props.empty}</p>
  ) : (
    <ul className="ofs-poll-items">
      {props.items.map((item) => (
        <li key={item.id}>
          {item.to === undefined ? (
            <div className="ofs-poll-item">
              <ItemWords item={item} />
            </div>
          ) : (
            <WholeTitle of={item.of ?? { text: item.title }}>
              <a className="ofs-poll-item" href={item.to}>
                <ItemWords item={item} />
              </a>
            </WholeTitle>
          )}
        </li>
      ))}
    </ul>
  );

export interface Limit {
  readonly label: string;
  /** `2 of 2`, `1m`; undefined where there is none. */
  readonly value: string | undefined;
  /** How many steps its bar has and how many are full. Without it no bar is drawn. */
  readonly bar?: { readonly of: number; readonly full: number };
  readonly note?: string;
  /** A limit of the design that the runtime does not have. */
  readonly notBuilt?: boolean;
}

function LimitLine({ limit }: { readonly limit: Limit }) {
  const { label, value, bar, note, notBuilt = false } = limit;
  const line = (
    <div
      className="ofs-limit"
      data-off={notBuilt || undefined}
      // It takes the focus so that "Not built yet" is reached by the keyboard too.
      {...(notBuilt && { tabIndex: 0, "aria-description": "Not built yet" })}
    >
      <div className="ofs-limit-line">
        <span>{label}</span>
        <b>{value ?? "–"}</b>
      </div>
      {bar !== undefined && (
        <div
          className="ofs-limit-bar"
          role="img"
          aria-label={`${label}: ${value ?? "not built yet"}`}
        >
          {Array.from({ length: bar.of }, (_, step) => (
            // The steps of a bar are told apart by their place alone.
            <span
              key={`${label}-${step}`}
              data-full={step < bar.full || undefined}
            />
          ))}
        </div>
      )}
      {note !== undefined && <div className="ofs-limit-note">{note}</div>}
    </div>
  );
  return notBuilt ? <Tooltip text="Not built yet">{line}</Tooltip> : line;
}

/** The limits of an automation, one under the other. */
export const Limits = (props: { readonly limits: readonly Limit[] }) => (
  <div className="ofs-limits">
    {props.limits.map((limit) => (
      <LimitLine key={limit.label} limit={limit} />
    ))}
  </div>
);

/** A few words of a card's head in a chip, as they are written in a file. */
export const MonoChip = (props: {
  readonly text: string;
  /** Plain words and not what a file says. */
  readonly plain?: boolean;
}) => (
  <span className="ofs-mono-chip" data-plain={props.plain || undefined}>
    {props.text}
  </span>
);

export interface PollRow {
  readonly id: string;
  /** When it ran, as a clock's time. */
  readonly time: string;
  /** `exit 0`. */
  readonly exit: string;
  readonly failed: boolean;
  /** After the exit, behind a dot: how long it took or why it failed. */
  readonly after?: string;
  /** A second line under a failed poll's result. */
  readonly under?: string;
  /** Undefined where the poll did not count. */
  readonly items: number | undefined;
  readonly fresh: number | undefined;
  /** The tasks it started, in words, and where the first of them is. */
  readonly started?: {
    readonly text: string;
    /** The text is what the one task is called: this, with its ticket under it. */
    readonly of?: Titled;
    readonly to?: string;
  };
  /** What the row says when it is opened in place. */
  readonly more?: ReactNode;
}

const Dash = ({ why }: { readonly why: string }) => (
  <span className="ofs-poll-none" title={why}>
    <span aria-hidden="true">—</span>
    <span className="kit-spoken">{why}</span>
  </span>
);

function Result({ row }: { readonly row: PollRow }) {
  return (
    <span className="ofs-poll-result" data-failed={row.failed || undefined}>
      <span className="ofs-poll-result-line">
        <Icon name={row.failed ? "close" : "check"} size="small" />
        <span className="ofs-poll-exit">{row.exit}</span>
        {row.after !== undefined && (
          <span className="ofs-poll-after" title={row.after}>
            · {row.after}
          </span>
        )}
      </span>
      {row.under !== undefined && (
        <span className="ofs-poll-under" title={row.under}>
          {row.under}
        </span>
      )}
    </span>
  );
}

/** How many items a poll saw, and how many of them were new. */
function Counts({ row }: { readonly row: PollRow }) {
  const none = row.failed ? "The poll failed" : "Not recorded";
  return (
    <>
      <td data-end="true">{row.items ?? <Dash why={none} />}</td>
      <td data-end="true">{row.fresh ?? <Dash why={none} />}</td>
    </>
  );
}

/**
 * The polls of an automation, newest first, as the design's table. A row that has more to say is
 * opened in place by its time, which is a button; `foot` stands centred under the rows.
 */
export function PollTable(props: {
  /** The accessible name of the table. */
  readonly label: string;
  readonly rows: readonly PollRow[];
  /** Why there may be no row. */
  readonly empty: string;
  readonly foot?: ReactNode;
  /** The rows are starts of one task and no polls: nothing was seen, so those columns are not there. */
  readonly starts?: boolean;
}) {
  const { starts = false } = props;
  const columns = starts ? 3 : 5;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  return (
    <>
      <div className="ofs-poll-table-out">
        <table
          className="ofs-poll-table"
          aria-label={props.label}
          data-starts={starts || undefined}
        >
          <thead>
            <tr>
              <th scope="col" data-col="time">
                Time
              </th>
              <th scope="col" data-col="result">
                Result
              </th>
              {!starts && (
                <>
                  <th scope="col" data-col="items" data-end="true">
                    Items seen
                  </th>
                  <th scope="col" data-col="new" data-end="true">
                    New
                  </th>
                </>
              )}
              <th scope="col" data-col="started">
                {starts ? "Task" : "Tasks started"}
              </th>
            </tr>
          </thead>
          <tbody>
            {props.rows.length === 0 && (
              <tr>
                <td className="ofs-poll-empty" colSpan={columns}>
                  {props.empty}
                </td>
              </tr>
            )}
            {props.rows.map((row) => {
              const shown = open.has(row.id);
              return (
                <Fragment key={row.id}>
                  <tr
                    data-failed={row.failed || undefined}
                    data-opens={row.more === undefined ? undefined : true}
                    onClick={
                      row.more === undefined ? undefined : () => toggle(row.id)
                    }
                  >
                    <th scope="row">
                      {row.more === undefined ? (
                        <span className="ofs-poll-time">{row.time}</span>
                      ) : (
                        <button
                          type="button"
                          className="ofs-poll-time"
                          aria-expanded={shown}
                          aria-label={`${shown ? "Close" : "Open"} ${row.time}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggle(row.id);
                          }}
                        >
                          {row.time}
                        </button>
                      )}
                    </th>
                    <td>
                      <Result row={row} />
                    </td>
                    {!starts && <Counts row={row} />}
                    <td>
                      {row.started === undefined ? (
                        <Dash why="No task started" />
                      ) : row.started.to === undefined ? (
                        <span title={row.started.text}>{row.started.text}</span>
                      ) : row.started.of !== undefined ? (
                        <TitleLink
                          of={row.started.of}
                          className="ofs-poll-started"
                          href={row.started.to}
                          onClick={(event) => event.stopPropagation()}
                        />
                      ) : (
                        <a
                          className="ofs-poll-started"
                          href={row.started.to}
                          title={row.started.text}
                          onClick={(event) => event.stopPropagation()}
                        >
                          <span>{row.started.text}</span>
                          <Icon name="outside" size="small" />
                        </a>
                      )}
                    </td>
                  </tr>
                  {shown && (
                    <tr className="ofs-poll-more">
                      <td colSpan={columns}>{row.more}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {props.foot !== undefined && (
        <div className="ofs-poll-foot">{props.foot}</div>
      )}
    </>
  );
}

/** What the runner means for an automation: a dot, a line that says it, and a sentence more. */
export const RunnerNote = (props: {
  readonly on: boolean;
  readonly title: string;
  readonly text: string;
}) => (
  <section className="kit-box ofs-runner-card">
    <span className="ofs-runner-card-dot" data-on={props.on || undefined} />
    <div>
      <b>{props.title}</b>
      <p>{props.text}</p>
    </div>
  </section>
);
