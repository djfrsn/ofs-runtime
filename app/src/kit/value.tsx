import { numberText, timeText } from "./format.ts";
import { Link } from "./link.tsx";
import type { Place } from "./place.ts";
import { Sparkline } from "./sparkline.tsx";
import { StateWord, type Tone } from "./state-word.tsx";
import "./hidden.css";
import "./value.css";

/** One typed value, as a cell of a table or a line of a list of values holds it. */
export type Value =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "number";
      readonly value: number | null;
      readonly unit?: string;
    }
  | { readonly type: "time"; readonly at: string | null }
  | {
      readonly type: "status";
      readonly tone: Tone;
      readonly word: string;
      readonly live?: boolean;
    }
  | { readonly type: "link"; readonly text: string; readonly to: Place }
  | { readonly type: "sparkline"; readonly values: readonly (number | null)[] };

/** The value as words: what is sorted by, and what a tooltip gives in full. */
export function wordsOf(value: Value): string {
  switch (value.type) {
    case "text":
    case "link":
      return value.text.trim();
    case "number":
      return value.value === null ? "" : numberText(value.value, value.unit);
    case "time":
      return value.at === null ? "" : timeText(value.at);
    case "status":
      return value.word.trim() || value.tone;
    case "sparkline":
      return "";
  }
}

/** A value that is not there: a dash to see, and words for a screen reader. */
function Missing() {
  return (
    <span className="ofs-missing">
      <span aria-hidden="true">–</span>
      <span className="ofs-hidden">not recorded</span>
    </span>
  );
}

export function ValueView(props: { readonly value: Value | undefined }) {
  const { value } = props;
  if (value === undefined) return <Missing />;
  if (value.type === "sparkline") return <Sparkline values={value.values} />;
  if (value.type === "status")
    return <StateWord tone={value.tone} word={value.word} live={value.live} />;
  if (value.type === "link") return <Link text={value.text} to={value.to} />;
  const words = wordsOf(value);
  if (words === "") return <Missing />;
  if (value.type === "text") return words;
  if (value.type === "time")
    return (
      <time className="ofs-figures" dateTime={value.at ?? ""}>
        {words}
      </time>
    );
  return <span className="ofs-figures">{words}</span>;
}
