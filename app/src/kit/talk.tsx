/**
 * The conversation with an agent on the page of a stage: one row that opens it in place and closes
 * it again, and under the row an area of its own height that scrolls. What was said to the agent is
 * a bubble, what it said is text, and each thing it did is one line.
 */
import { type ReactNode, useId } from "react";
import { AgentText } from "./agent-text.tsx";
import { FollowWindow, ScrollWindow } from "./follow-window.tsx";
import { MessageBubble } from "./message.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./talk.css";

export function TalkCard(props: {
  readonly title: string;
  /** At the end of the row: how many turns it has. */
  readonly says: string;
  readonly open: boolean;
  readonly onTurn: () => void;
  /** The area under the row, drawn while it is open. */
  readonly children: ReactNode;
}) {
  const id = useId();
  const { open } = props;
  return (
    <section className="ofs-talk" aria-labelledby={`${id}-title`}>
      <button
        type="button"
        className="ofs-talk-row"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={props.onTurn}
      >
        <RecordIcon name="talk" />
        <span id={`${id}-title`} className="ofs-talk-title">
          {props.title}
        </span>
        <span className="ofs-talk-says">{props.says}</span>
        <RecordIcon name={open ? "gather" : "spread"} />
      </button>
      {open && (
        <div id={id} className="ofs-talk-area">
          {props.children}
        </div>
      )}
    </section>
  );
}

/**
 * The entries, oldest first. With `follows` it begins at the newest and stays there until the
 * reader scrolls away; without it, it begins at the start. An agent that ends while it is looked at
 * changes neither: the choice is the caller's to keep.
 */
export function TalkEntries(props: {
  readonly label: string;
  readonly follows: boolean;
  /** The entries by their ids, oldest first. */
  readonly ids: readonly string[];
  readonly children: ReactNode;
}) {
  const { label, follows, ids, children } = props;
  if (!follows)
    return (
      <ScrollWindow label={label}>
        <ol className="ofs-talk-entries">{children}</ol>
      </ScrollWindow>
    );
  return (
    <FollowWindow label={label} rows={ids} shows={children} turned={undefined}>
      {(shown) => <ol className="ofs-talk-entries">{shown}</ol>}
    </FollowWindow>
  );
}

/** What was said to the agent. A long text is folded, and a button opens it. */
export const SaidToAgent = (props: {
  /** As it was written; `children` is the same as it is to be read. */
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <li className="ofs-talk-said">
    <span className="kit-spoken">Said to the agent: </span>
    <MessageBubble text={props.text}>{props.children}</MessageBubble>
  </li>
);

/** What the agent said. */
export const AgentSaid = (props: { readonly children: ReactNode }) => (
  <li className="ofs-talk-answer">
    <span className="kit-spoken">The agent said: </span>
    <AgentText>{props.children}</AgentText>
  </li>
);

/** One thing the agent did: read a file, ran a command. */
export const AgentDid = (props: {
  readonly icon: RecordIconName;
  /** `now` is under way, `denied` was not allowed. */
  readonly tone?: "plain" | "now" | "denied" | undefined;
  /** The whole of it, for a line that is cut. */
  readonly title: string;
  readonly end?: string | undefined;
  readonly children: ReactNode;
}) => (
  <li className="ofs-talk-did" data-tone={props.tone}>
    <span className="ofs-talk-tile">
      <RecordIcon name={props.icon} />
    </span>
    <span className="ofs-talk-words" title={props.title}>
      {props.children}
    </span>
    {props.end !== undefined && (
      <span className="ofs-talk-end">{props.end}</span>
    )}
  </li>
);

/** Said in the place of an entry: that it is being read, or is not to be had. */
export const TalkNote = ({ text }: { readonly text: string }) => (
  <li className="ofs-talk-note">{text}</li>
);
