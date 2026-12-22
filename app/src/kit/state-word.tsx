import { type State, StateMark } from "./state-mark.tsx";
import "./state-word.css";

/** A state as plain data names it (docs/design/contributions.md). */
export type Tone = "neutral" | "good" | "warning" | "bad" | "pending";

const MARKS = {
  neutral: "none",
  good: "ok",
  warning: "warn",
  bad: "fail",
  pending: "run",
} satisfies Record<Tone, State | "none">;

/**
 * A state in a line of text or a cell: its mark and always its word. Without a word it shows its
 * tone's name, so none is told by its mark alone.
 */
export function StateWord(props: {
  readonly tone: Tone;
  readonly word: string;
  readonly live?: boolean | undefined;
}) {
  const { tone, word, live } = props;
  return (
    <span className="ofs-state">
      <StateMark state={MARKS[tone]} live={live} />
      <span className="ofs-state-word">{word.trim() || tone}</span>
    </span>
  );
}
