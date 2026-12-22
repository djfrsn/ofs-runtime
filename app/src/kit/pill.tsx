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
} satisfies Record<State, string>;

/** The caller's word for a state, or the state's own when that one is missing or empty. */
export const wordOf = (state: State, word = "") =>
  word.trim() === "" ? STATE_WORDS[state] : word;

/** A word that is no state. */
export function Badge(props: { readonly text: string }) {
  return (
    <span className="kit-pill" title={props.text}>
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
}) {
  const { state, word, live } = props;
  const shown = wordOf(state, word);
  return (
    <span className="kit-pill" data-state={state} title={shown}>
      <StateMark state={state} live={live} />
      <span className="kit-pill-word">{shown}</span>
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

/** Where a thing came from: a plugin, a forge, an agent. */
export function SourcePill(props: { readonly source: string }) {
  return (
    <span className="kit-pill kit-source" title={props.source}>
      <span className="kit-spoken">From </span>
      <span className="kit-pill-word">{props.source}</span>
    </span>
  );
}
