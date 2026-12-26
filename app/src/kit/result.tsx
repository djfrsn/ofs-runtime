/**
 * What came back from a call of an agent, each kind in its own form: a text, a picture, a table of
 * records, one record, a to-do list. What has lines is in `result-lines.tsx`. All of it was written
 * by somebody's tool: it is text and is drawn as text. Of what is long a part is drawn, and a press
 * draws more.
 */
import { useState } from "react";
import { RecordIcon } from "./record-icon.tsx";
import "./result.css";

/** Over a box, where a row opens to more than one: `Asked for`, `Came back`. */
export const ResultLabel = ({ text }: { readonly text: string }) => (
  <p className="ofs-result-label">{text}</p>
);

/** In the place of a result: that it is being read, or why there is none. */
export const ResultNote = ({ text }: { readonly text: string }) => (
  <p className="ofs-result-note">{text}</p>
);

/** The way to more of a result, across its box. */
export const ResultMore = (props: {
  readonly text: string;
  readonly open?: boolean;
  readonly onPress: () => void;
}) => (
  <button
    type="button"
    className="ofs-result-more"
    aria-expanded={props.open}
    onClick={props.onPress}
  >
    <RecordIcon name={props.open === true ? "gather" : "spread"} />
    {props.text}
  </button>
);

/** How many characters of a text are drawn at first, and with each press. */
const FIRST_TEXT = 20_000;
const MORE_TEXT = 100_000;

/** A text as it came. */
export function ResultText(props: {
  readonly label: string;
  readonly text: string;
  /** Its lines are not broken: an output, a record as JSON. */
  readonly mono?: boolean;
}) {
  const { label, text, mono = false } = props;
  const [most, setMost] = useState(FIRST_TEXT);
  const left = text.length - most;
  return (
    <div className="ofs-result">
      <div
        role="group"
        className="ofs-result-text"
        data-mono={mono}
        aria-label={label}
        tabIndex={0}
      >
        {text.slice(0, most)}
      </div>
      {left > 0 && (
        <ResultMore
          text={`${left.toLocaleString("en-US")} more characters`}
          onPress={() => setMost(most + MORE_TEXT)}
        />
      )}
    </div>
  );
}

export interface ResultPair {
  readonly label: string;
  readonly value: string;
  /** It is a name, a path or a command. */
  readonly mono?: boolean;
}

const more = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} more ${one}${count === 1 ? "" : "s"}`;

/** How many labels of a record are drawn at first, and with each press. */
const SOME_PAIRS = 100;

/** One record: each label with its value. */
export function ResultPairs(props: { readonly pairs: readonly ResultPair[] }) {
  const { pairs } = props;
  const [most, setMost] = useState(SOME_PAIRS);
  const left = pairs.length - most;
  return (
    <div className="ofs-result">
      <dl className="ofs-result-pairs">
        {pairs.slice(0, most).map(({ label, value, mono }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-mono={mono}>{value}</dd>
          </div>
        ))}
      </dl>
      {left > 0 && (
        <ResultMore
          text={more(left, "field")}
          onPress={() => setMost(most + SOME_PAIRS)}
        />
      )}
    </div>
  );
}

const FIRST_ROWS = 50;
const MORE_ROWS = 200;
/** How many columns are drawn until a press shows them all. */
const FIRST_COLUMNS = 12;

/** A list of records: each a row, with a column for each of their labels. */
export function ResultTable(props: {
  readonly label: string;
  readonly columns: readonly string[];
  /** The cells of each row, in the order of the columns. */
  readonly rows: readonly (readonly string[])[];
}) {
  const { label, rows } = props;
  const [wide, setWide] = useState(false);
  const columns = wide ? props.columns : props.columns.slice(0, FIRST_COLUMNS);
  const hidden = props.columns.length - columns.length;
  const [most, setMost] = useState(FIRST_ROWS);
  const left = rows.length - most;
  const placed = rows.slice(0, most).map((cells, at) => ({ at, cells }));
  return (
    <div className="ofs-result">
      <div
        role="group"
        className="ofs-result-wide"
        aria-label={label}
        tabIndex={0}
      >
        <table className="ofs-result-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {placed.map(({ at, cells }) => (
              <tr key={at}>
                {columns.map((column, place) => (
                  <td key={column}>{cells[place]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <ResultMore
          text={more(hidden, "column")}
          onPress={() => setWide(true)}
        />
      )}
      {left > 0 && (
        <ResultMore
          text={more(left, "row")}
          onPress={() => setMost(most + MORE_ROWS)}
        />
      )}
    </div>
  );
}

/** A picture, small at first; a press makes it as large as the place allows, and small again. */
export function ResultPicture(props: {
  readonly src: string;
  /** What it is of. */
  readonly name: string;
}) {
  const [large, setLarge] = useState(false);
  const [fails, setFails] = useState(false);
  if (fails) return <ResultNote text="The picture cannot be drawn." />;
  return (
    <button
      type="button"
      className="ofs-result-picture"
      data-large={large}
      aria-pressed={large}
      aria-label={`Larger: ${props.name}`}
      onClick={() => setLarge(!large)}
    >
      <img src={props.src} alt="" onError={() => setFails(true)} />
    </button>
  );
}

export interface ResultTodo {
  readonly text: string;
  readonly stand: "done" | "now" | "open";
}

const SAID = { done: "done", now: "under way", open: "open" } as const;

/** A to-do list as it stood. */
export const ResultTodos = (props: {
  readonly items: readonly ResultTodo[];
}) => (
  <ul className="ofs-result-todos">
    {props.items.map(({ text, stand }) => (
      <li key={text} data-stand={stand}>
        {stand === "done" ? (
          <RecordIcon name="done" />
        ) : (
          <span className="ofs-result-todo-mark" />
        )}
        <span>
          {text}
          <span className="kit-spoken">, {SAID[stand]}</span>
        </span>
      </li>
    ))}
  </ul>
);
