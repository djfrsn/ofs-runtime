/**
 * A pill whose mark is a sign and not the state's own shape: a tick for what was checked and
 * holds, a triangle for what was not yet. It has the colours of the state's pill.
 */
import { Icon } from "./icon.tsx";
import "./kit.css";
import "./mark-pill.css";

export const MarkPill = (props: {
  readonly state: "ok" | "warn";
  readonly word: string;
  /** More of it than the pill has room for: its title, and read after the word. */
  readonly detail?: string;
}) => (
  <span
    className="kit-pill ofs-mark-pill"
    data-state={props.state}
    title={props.detail ?? props.word}
  >
    <Icon name={props.state === "ok" ? "check" : "warning"} size="micro" />
    <span className="kit-pill-word">{props.word}</span>
    {props.detail !== undefined && (
      <span className="kit-spoken">: {props.detail}</span>
    )}
  </span>
);
