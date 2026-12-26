/**
 * The box a message to a worker of a task is written in: whom it goes to over the words
 * (`reply-to.tsx`), and under them a switch for when it is sent. Enter sends and Shift+Enter breaks
 * the line. What the design has in it and the runtime cannot do yet is drawn where it will be, off.
 */
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { useDraft } from "./draft.ts";
import "./gate-card.css";
import "./thread.css";
import "./reply.css";
import { RecordIcon } from "./record-icon.tsx";
import { replyName, ReplyTo, type ReplyToProps } from "./reply-to.tsx";
import { StateMark } from "./state-mark.tsx";
import { Act } from "./thread.tsx";
import { Tooltip } from "./tooltip.tsx";

/** Whether the message goes into the turn that runs, or waits. */
interface ReplyWhen {
  readonly into: boolean;
  /** When the message is sent, and why that cannot be chosen where it cannot. */
  readonly words: string;
  /** Without it there is nothing to choose: the switch is off. */
  readonly onChange?: ((into: boolean) => void) | undefined;
}

interface ReplyFormProps extends ReplyToProps {
  /** Left out where it is not known what the worker is doing. */
  readonly when?: ReplyWhen | undefined;
  readonly text: string;
  /** Names the draft of the words, as `keep` of a `TextField` does. */
  readonly keep?: string | undefined;
  readonly onText: (text: string) => void;
  readonly onSend: () => void;
  /** It is being sent: nothing in the box changes until the server has answered. */
  readonly sending: boolean;
  /** Nothing can be sent now. What was written stays, and can be selected. */
  readonly off: boolean;
  /** Under the box's controls: why nothing can be sent, or what the server refused. */
  readonly children?: ReactNode;
}

/** Its words stay after a press, which changes them, and say on a phone what a hover does elsewhere. */
function WhenSwitch(props: {
  readonly when: ReplyWhen;
  readonly sending: boolean;
}) {
  const { into, words, onChange } = props.when;
  const change = props.sending ? undefined : onChange;
  return (
    <Tooltip text={words} stays>
      <button
        type="button"
        role="switch"
        className="ofs-reply-tool ofs-reply-when"
        aria-label="Send during the turn"
        aria-checked={into}
        aria-disabled={change === undefined || undefined}
        onClick={() => change?.(!into)}
      >
        <RecordIcon name={into ? "hand" : "clock"} />
      </button>
    </Tooltip>
  );
}

export function ReplyForm(props: ReplyFormProps) {
  const { to, when, text, sending, off, onSend } = props;
  const name = replyName(to);
  const box = useRef<HTMLElement>(null);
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
    <section
      ref={box}
      className="ofs-composer ofs-reply"
      aria-label={`Reply to ${name}`}
    >
      <ReplyTo
        to={to}
        workers={props.workers}
        lookOf={props.lookOf}
        onTo={props.onTo}
        sending={sending}
        box={box}
        words={draft.ref}
      />
      <textarea
        {...draft}
        className="ofs-reply-text"
        aria-label={`Message to ${name}`}
        placeholder={`Message ${name}…`}
        rows={2}
        value={text}
        readOnly={off || sending}
        aria-disabled={off || undefined}
        onKeyDown={onKeyDown}
      />
      <div className="ofs-reply-foot">
        {when !== undefined && <WhenSwitch when={when} sending={sending} />}
        <Act live={false}>
          <button
            type="button"
            className="ofs-reply-tool"
            aria-label="Add a file"
          >
            <RecordIcon name="add" />
          </button>
        </Act>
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
    </section>
  );
}
