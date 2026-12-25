/**
 * The box a message to the worker of a task is written in: whom it goes to over the words, and
 * under them what sending does. Enter sends and Shift+Enter breaks the line. What the design has
 * in it and the runtime cannot do yet is drawn where it will be, off.
 */
import type { KeyboardEvent, ReactNode } from "react";
import { useDraft } from "./draft.ts";
import "./thread.css";
import { RecordIcon } from "./record-icon.tsx";
import { type Cover, ReplyCover } from "./reply-cover.tsx";
import { StateMark } from "./state-mark.tsx";
import { Act, ReplyHead } from "./thread.tsx";

export interface ReplyFormProps {
  /** Whom it goes to. */
  readonly to: string;
  /** Where the record stands, beside that. */
  readonly context: ReactNode;
  readonly text: string;
  /** Names the draft of the words, as `keep` of a `TextField` does. */
  readonly keep?: string | undefined;
  readonly onText: (text: string) => void;
  readonly onSend: () => void;
  /** It is being sent: nothing in the box changes until the server has answered. */
  readonly sending: boolean;
  /** Nothing can be sent now. What was written stays, and can be selected. */
  readonly off: boolean;
  /** What sending does, in a line at the foot. */
  readonly hint?: string | undefined;
  /** What is waited for elsewhere: it lies over the box, and nothing under it can be reached. */
  readonly cover?: Cover | undefined;
  /** Under the box's controls: why nothing can be sent, or what the server refused. */
  readonly children?: ReactNode;
}

export function ReplyForm(props: ReplyFormProps) {
  const { to, text, sending, off, onSend } = props;
  const ready = !off && !sending && text.trim() !== "";
  const draft = useDraft<HTMLTextAreaElement>(props.keep, (event) =>
    props.onText(event.target.value),
  );
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter that ends a word of an input method is not a send.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    if (ready) onSend();
  };
  return (
    <section className="ofs-composer ofs-reply" aria-label={`Reply to ${to}`}>
      <div inert={props.cover !== undefined}>
        <ReplyHead to={to}>{props.context}</ReplyHead>
        <textarea
          {...draft}
          className="ofs-reply-text"
          aria-label={`Message to ${to}`}
          placeholder={`Reply to ${to}…`}
          rows={2}
          value={text}
          readOnly={off || sending}
          aria-disabled={off || undefined}
          onKeyDown={onKeyDown}
        />
        <div className="ofs-reply-foot">
          <Act live={false}>
            <button
              type="button"
              className="ofs-reply-tool"
              aria-label="When you send while the agent is working"
            >
              <RecordIcon name="clock" />
            </button>
          </Act>
          <Act live={false}>
            <button
              type="button"
              className="ofs-reply-tool"
              aria-label="Add a file"
            >
              <RecordIcon name="add" />
            </button>
          </Act>
          <span className="ofs-reply-hint">{props.hint}</span>
          <button
            type="button"
            className="ofs-reply-send"
            aria-label={sending ? "Sending the message" : "Send the message"}
            aria-busy={sending || undefined}
            aria-disabled={ready ? undefined : true}
            onClick={ready ? onSend : undefined}
          >
            {sending ? (
              <StateMark state="run" live />
            ) : (
              <RecordIcon name="send" />
            )}
          </button>
        </div>
        {props.children !== undefined && (
          <div className="ofs-reply-under">{props.children}</div>
        )}
      </div>
      <ReplyCover cover={props.cover} />
    </section>
  );
}
