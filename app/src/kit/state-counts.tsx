/** How many of a thing are in each state, in one line. */
import { numberText } from "./format.ts";
import { StateWord, type Tone } from "./state-word.tsx";
import "./state-counts.css";

export interface StateCount {
  readonly tone: Tone;
  /** The word of the state, as it stands after the number. */
  readonly word: string;
  readonly count: number;
}

/**
 * Only what is not zero, in the order given. It stays one line, so a state that comes or goes moves
 * nothing below: what does not fit is cut at the end, and the title has all of it. The most
 * important comes first.
 */
export function StateCounts(props: {
  readonly counts: readonly StateCount[];
  /** What stands there when every count is zero. */
  readonly empty: string;
}) {
  const present = props.counts
    .filter(({ count }) => count > 0)
    .map(({ tone, word, count }) => ({
      tone,
      word,
      words: `${numberText(count)} ${word}`,
    }));
  if (present.length === 0)
    return <p className="ofs-counts ofs-counts-none">{props.empty}</p>;
  return (
    <p
      className="ofs-counts"
      title={present.map(({ words }) => words).join(", ")}
    >
      {present.map(({ tone, word, words }) => (
        <span key={word} className="ofs-counts-one">
          <StateWord tone={tone} word={words} />{" "}
        </span>
      ))}
    </p>
  );
}
