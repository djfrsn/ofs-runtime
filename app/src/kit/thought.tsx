/** What an agent thought, as text to be read in its place in the conversation, with how long it took. */
import type { ReactNode, Ref } from "react";
import { AgentText } from "./agent-text.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./thought.css";

export const Thought = (props: {
  /** `9s`; absent where nothing says it. */
  readonly time?: string | undefined;
  readonly ref?: Ref<HTMLLIElement>;
  readonly children: ReactNode;
}) => (
  <li ref={props.ref} className="ofs-thought">
    <span className="ofs-thought-mark">
      <RecordIcon name="think" />
    </span>
    <div className="ofs-thought-words">
      <span className="kit-spoken">The agent thought: </span>
      <AgentText>{props.children}</AgentText>
    </div>
    {props.time !== undefined && (
      <span className="ofs-thought-time">
        <span className="kit-spoken">for </span>
        {props.time}
      </span>
    )}
  </li>
);
