/** Small marks beside a name: a badge, a state with its word, a count, and where a thing is from. */
import "./pill.css";
import { type State, StateMark } from "./state-mark.tsx";

/** The word of each state when the caller has no better one. */
const STATE_WORDS = {
  ok: "Passed",
  fail: "Failed",
  run: "Running",
  warn: "Needs a person",
  merge: "Merged",
  held: "Held",
} satisfies Record<State, string>;

/** The caller's word for a state, or the state's own when that one is missing or empty. */
export const wordOf = (state: State, word = "") =>
  word.trim() === "" ? STATE_WORDS[state] : word;

/** A word that is no state. With `mono` it is a name of the work, such as the name of a stage. */
export function Badge(props: {
  readonly text: string;
  /** More of it, as its title: the identifier of what it names. */
  readonly detail?: string | undefined;
  readonly mono?: boolean;
}) {
  return (
    <span
      className="kit-pill"
      data-mono={props.mono}
      title={props.detail ?? props.text}
    >
      <span className="kit-pill-word">{props.text}</span>
    </span>
  );
}

/**
 * A state, with its mark and its word. Without a word, or with an empty one, it has the state's own:
 * a pill never tells a state by its colour. It has no transition, so a new state is there in one
 * frame.
 */
export function StatusPill(props: {
  readonly state: State;
  readonly word?: string;
  /** For `run`: something is happening now, and the mark beats. */
  readonly live?: boolean;
  /** More of it than the pill has room for: its title, and read after the word. */
  readonly detail?: string | undefined;
  /** The word alone, where the mark of the state already stands before it, as in a row. */
  readonly bare?: boolean;
  /** `dot`: a small round dot in the colour of the state, where the word beside it says which. */
  readonly mark?: "dot";
}) {
  const { state, word, live, detail, bare = false, mark } = props;
  const shown = wordOf(state, word);
  return (
    <span className="kit-pill" data-state={state} title={detail ?? shown}>
      {!bare && mark === undefined && <StateMark state={state} live={live} />}
      {!bare && mark === "dot" && (
        <span className="kit-pill-dot" aria-hidden="true" />
      )}
      <span className="kit-pill-word">{shown}</span>
      {detail !== undefined && <span className="kit-spoken">: {detail}</span>}
    </span>
  );
}

/** How many. The label says of what, for someone who does not see where it stands. */
export function CountPill(props: {
  readonly count: number;
  readonly label: string;
  /** The highest number that is written out: with 99, a hundred and more is `99+`. */
  readonly most?: number;
}) {
  const { count, label, most = Number.POSITIVE_INFINITY } = props;
  return (
    <span className="kit-pill kit-count">
      {count > most ? `${most}+` : count.toLocaleString("en-US")}
      <span className="kit-spoken"> {label}</span>
    </span>
  );
}

/** How a thing came to be, as an identifier with square corners: by hand, by an automation. */
export function Chip(props: {
  readonly text: string;
  /** More of it, as its title. */
  readonly detail?: string;
}) {
  return (
    <span className="kit-chip" title={props.detail ?? props.text}>
      <span className="kit-pill-word">{props.text}</span>
    </span>
  );
}

/** Where a thing came from: a plugin, a forge, an agent. */
export function SourcePill(props: { readonly source: string }) {
  return (
    <span className="kit-pill kit-source" title={props.source}>
      <span className="kit-spoken">From </span>
      <span className="kit-pill-word">{props.source}</span>
    </span>
  );
}
