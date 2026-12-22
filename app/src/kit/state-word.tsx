import "./state-word.css";

export type Tone = "neutral" | "good" | "warning" | "bad" | "pending";

/**
 * A state: a mark whose colour and shape follow the tone, and always its word. A state without a
 * word shows its tone's name, so none is told by colour alone. The mark of something live pulses.
 */
export function StateWord(props: {
  readonly tone: Tone;
  readonly word: string;
  readonly live?: boolean | undefined;
}) {
  const { tone, word, live = false } = props;
  return (
    <span className="ofs-state" data-tone={tone} data-live={live}>
      <span className="ofs-state-mark" aria-hidden="true" />
      <span className="ofs-state-word">{word.trim() || tone}</span>
    </span>
  );
}
