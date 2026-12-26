/**
 * What an agent thought last, quoted where its stage is said: two lines at the most, and the whole
 * of it one link to the conversation at that thought. It has room for its two lines from its first
 * word on, so that nothing under it moves when a newer thought takes the place of this one.
 */
import type { MouseEvent } from "react";
import "./last-thought.css";
import { RecordIcon } from "./record-icon.tsx";

export const LastThought = (props: {
  /** Its first words, without the marks of Markdown. */
  readonly text: string;
  readonly to: string;
  /** Before the link is followed. */
  readonly onClick?: ((event: MouseEvent) => void) | undefined;
}) => (
  <a className="ofs-last-thought" href={props.to} onClick={props.onClick}>
    <RecordIcon name="think" />
    <span className="kit-spoken">
      Last thought, opens the conversation there:{" "}
    </span>
    <span className="ofs-last-thought-words">{props.text}</span>
  </a>
);
