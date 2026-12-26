/**
 * A list as columns side by side: each thing is a card in the column of where it stands, and a
 * column with nothing in it folds to a strip. It scrolls sideways by itself, and never the page. A
 * card says what the row of the same thing says (`LongRow`), with the same marks and words.
 */
import "./board.css";
import { type LongRow, RowPill, RowSince, SentBack } from "./long-rows.tsx";
import { addressOf, type Place } from "./place.ts";
import { PullNamed } from "./pull-mark.tsx";
import { RowStateMark } from "./row-mark.tsx";
import {
  RowTip,
  RowTipLink,
  type RowTipOf,
  type SaysOfRow,
  useRowTip,
} from "./row-tip.tsx";
import { StartChip } from "./start-mark.tsx";
import { StateMarks } from "./states.tsx";
import { TitleWords } from "./title.tsx";

export interface BoardColumn {
  readonly id: string;
  readonly name: string;
  /** What the name stands for, as its title: an identifier. */
  readonly detail?: string | undefined;
  /** One line under the name, about all that stand there. */
  readonly note?: string | undefined;
  readonly cards: readonly LongRow[];
  /** When it has a card for some of them alone: how many there are, and where all of them are. */
  readonly more?:
    | { readonly count: number; readonly text: string; readonly to: Place }
    | undefined;
}

function Card(props: {
  readonly card: LongRow;
  readonly now: string;
  readonly tip: RowTipOf;
  readonly says: boolean;
}) {
  const { id, to, mark, state, pill, back, start, at, states } = props.card;
  return (
    <RowTipLink
      of={props.tip}
      id={id}
      says={props.says}
      mark={mark}
      className="ofs-board-card"
      href={addressOf(to)}
    >
      <span className="ofs-board-card-head">
        <RowStateMark mark={mark} />
        <span className="ofs-board-card-name">
          <TitleWords
            of={props.card}
            spoken={
              pill !== undefined &&
              pill.word !== state && (
                <span className="kit-spoken">, {state}</span>
              )
            }
          />
        </span>
      </span>{" "}
      <span className="ofs-board-facts">
        {/* In a row the mark alone says that a task runs or is complete; a card has the word. */}
        {pill === undefined ? (
          <span className="kit-pill ofs-long-plain">{state}</span>
        ) : (
          <RowPill pill={pill} />
        )}{" "}
        {start !== undefined && <StartChip start={start} />}{" "}
        {back !== undefined && <SentBack times={back} />}{" "}
        {states !== undefined && (
          <>
            <StateMarks {...states} />{" "}
          </>
        )}
        <RowSince at={at} now={props.now} />
      </span>
    </RowTipLink>
  );
}

/** Nothing stands there: its count and its name down its side. */
const Strip = ({ name, detail }: BoardColumn) => (
  <div
    role="group"
    aria-label={`${name}, no tasks`}
    className="ofs-board-strip"
    title={detail ?? name}
  >
    <span>0</span>
    <span className="ofs-board-strip-name">{name}</span>
  </div>
);

function Column(props: {
  readonly column: BoardColumn;
  readonly now: string;
  readonly tip: RowTipOf;
  readonly says: boolean;
}) {
  const { column, now, tip, says } = props;
  const { name, detail = name, note, cards, more } = column;
  return (
    <div role="group" aria-label={name} className="ofs-board-column">
      <div className="ofs-board-head">
        <div className="ofs-board-head-line">
          <span className="ofs-board-name" title={detail}>
            {name}
          </span>
          <span className="ofs-board-count">
            {(more?.count ?? cards.length).toLocaleString("en-US")}
          </span>
        </div>
        {note !== undefined && <div className="ofs-board-note">{note}</div>}
      </div>
      <ul className="ofs-board-cards" aria-label={name}>
        {cards.map((card) => (
          <li key={card.id} data-pull={card.pull !== undefined || undefined}>
            <Card card={card} now={now} tip={tip} says={says} />
            {card.pull !== undefined && (
              <span className="ofs-board-pull">
                <PullNamed pull={card.pull} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {more !== undefined && (
        <a className="ofs-board-more" href={addressOf(more.to)}>
          {more.text}
        </a>
      )}
    </div>
  );
}

export function Board(props: {
  /** What the columns are; the name of what scrolls. */
  readonly label: string;
  /** The line over the columns. */
  readonly about: string;
  readonly columns: readonly BoardColumn[];
  /** The moment the cards are of: how long ago is counted from it. */
  readonly now: string;
  /** What a card says of itself while it is pointed at or has the focus; drawn only then. */
  readonly says?: SaysOfRow | undefined;
}) {
  const { label, about, columns, now, says } = props;
  const tip = useRowTip();
  return (
    <>
      <p className="ofs-board-about">{about}</p>
      {/* A region that scrolls sideways is reached by the keyboard, to be scrolled with it. */}
      <section className="ofs-board" aria-label={label} tabIndex={0}>
        {columns.map((column) =>
          column.cards.length === 0 ? (
            <Strip key={column.id} {...column} />
          ) : (
            <Column
              key={column.id}
              column={column}
              now={now}
              tip={tip}
              says={says !== undefined}
            />
          ),
        )}
      </section>
      {says !== undefined && <RowTip of={tip} says={says} open={undefined} />}
    </>
  );
}
