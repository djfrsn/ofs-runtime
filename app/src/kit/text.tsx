import { ModelWords } from "./agent-mark.tsx";
import { Icon } from "./icon.tsx";
import "./text.css";

/** The type styles a heading may take. The level is its place in the page's outline, not a look. */
export type HeadingLook =
  | "display"
  | "page"
  | "section"
  /** Over the cards of one kind. */
  | "group"
  | "card"
  | "overline";

const LEVELS = { 1: "h1", 2: "h2", 3: "h3", 4: "h4" } as const;

/** Without words there is no heading: an empty one is announced and says nothing. */
export function Heading(props: {
  readonly text: string;
  readonly level: keyof typeof LEVELS;
  readonly look?: HeadingLook;
}) {
  const { text, level, look = "section" } = props;
  if (text.trim() === "") return null;
  const Level = LEVELS[level];
  return (
    <Level className="ofs-heading" data-look={look}>
      {text}
    </Level>
  );
}

/** A text as it was written, its line breaks kept: a sentence, or code in the monospace face. */
export function Text(props: {
  readonly text: string;
  readonly kind?: "plain" | "code";
  /** Its digits are of one width, for a sentence with a number that changes in place. */
  readonly figures?: boolean;
  /** `lead` under a title; `note` for what is said in passing. */
  readonly look?: "lead" | "note";
  /** It names a model by its id: said by its everyday name. */
  readonly models?: boolean;
}) {
  const { text, kind = "plain", figures, look, models = false } = props;
  if (text.trim() === "") return null;
  if (kind === "code") return <code className="ofs-code">{text}</code>;
  return (
    <p className="ofs-text" data-look={look} data-figures={figures}>
      {models ? <ModelWords text={text} /> : text}
    </p>
  );
}

/** A line that explains a figure, with a small icon before it. `detail` is more of it, as its title. */
export const Hint = (props: {
  readonly text: string;
  readonly detail?: string;
}) => (
  <span className="ofs-hint" title={props.detail}>
    <Icon name="info" />
    {props.text}
  </span>
);
