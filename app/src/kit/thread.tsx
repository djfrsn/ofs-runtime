/**
 * A task's thread with its worker: a message and what became of it, and the box of a reply as the
 * design has it, with what a reply does while a turn runs. The runtime cannot take a message back
 * or cancel a turn for one, so a control here is off with "Not built yet" unless `live` draws it
 * as it will be, which the workbench alone does. The box a person writes in today is `reply.tsx`.
 */
import { cloneElement, type ReactElement, type ReactNode } from "react";
import "./gate-card.css";
import "./thread.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { StageName } from "./stage-name.tsx";
import { Tooltip } from "./tooltip.tsx";

/** Text with the names in it that are code, a stage by its identifier. */
export type Said = readonly {
  readonly text: string;
  readonly code?: boolean | "stage";
}[];

export const SaidText = (props: { readonly said: Said }) => {
  // The pieces of one text never change places: each is keyed by where its words begin.
  let begins = 0;
  return props.said.map(({ text, code }) => {
    const key = `${begins}/${text}`;
    begins += text.length;
    if (code === "stage") return <StageName key={key} id={text} />;
    return code === true ? (
      <code key={key}>{text}</code>
    ) : (
      <span key={key}>{text}</span>
    );
  });
};

/** A control that acts once the runtime can: off, and saying so, until then. */
export function Act(props: {
  readonly live: boolean;
  readonly children: ReactElement<{ "aria-disabled"?: boolean }>;
}) {
  if (props.live) return props.children;
  return (
    <Tooltip text="Not built yet">
      {cloneElement(props.children, { "aria-disabled": true })}
    </Tooltip>
  );
}

/**
 * A message no completed turn has carried yet: what it says, when it is delivered, and the way back.
 * One the worker has already, in the turn that runs, is not queued and cannot be taken back.
 */
export const QueuedMessage = (props: {
  readonly text: string;
  /** Who it is from and when it is delivered: "delivers when turn 4 ends". */
  readonly when: string;
  /** The worker has it: `when` says since what. */
  readonly taken?: boolean | undefined;
  readonly live?: boolean | undefined;
}) => (
  <div className="ofs-queued" data-taken={props.taken}>
    <p className="ofs-queued-text">{props.text}</p>
    <p className="ofs-queued-line">
      <span className="ofs-queued-when">
        <RecordIcon name={props.taken === true ? "check" : "clock"} />
        {props.taken === true ? "Received" : "Queued"} · {props.when}
      </span>
      {props.taken !== true && (
        <>
          <span aria-hidden="true">·</span>
          <Act live={props.live === true}>
            <button type="button" className="ofs-queued-cancel">
              Cancel
            </button>
          </Act>
        </>
      )}
    </p>
  </div>
);

/** A message that is settled: a turn carried it, or the task ended before one did. */
export const SentMessage = (props: {
  readonly text: string;
  readonly delivered: boolean;
  /** Who sent it to whom, and what became of it. */
  readonly note: string;
}) => (
  <li className="ofs-sent" data-delivered={props.delivered}>
    <p className="ofs-queued-text">{props.text}</p>
    <ThreadNote icon={props.delivered ? "check" : "cross"} text={props.note} />
  </li>
);

/** What became of a message, in a line at the person's side. */
export const ThreadNote = (props: {
  readonly icon: RecordIconName;
  readonly text: string;
}) => (
  <p className="ofs-thread-note">
    <RecordIcon name={props.icon} />
    {props.text}
  </p>
);

const WAYS = [
  {
    id: "wait",
    icon: "clock",
    name: "Wait for the turn to end",
    what: "Your message is sent when the agent finishes its current turn.",
  },
  {
    id: "interrupt",
    icon: "hand",
    name: "Interrupt the turn",
    what: "Cancels the running turn and sends now. Doesn't use an attempt.",
  },
] as const;

/** What a reply does while a turn runs: the two ways, the one the factory uses marked. */
const SendMode = (props: {
  readonly way: "wait" | "interrupt";
  readonly live: boolean;
}) => (
  <div
    className="ofs-reply-menu"
    role="menu"
    aria-label="When you send while the agent is working"
  >
    <p className="ofs-reply-menu-title" aria-hidden="true">
      When you send while the agent is working
    </p>
    {WAYS.map(({ id, icon, name, what }) => (
      <Act key={id} live={props.live}>
        <button
          type="button"
          className="ofs-reply-way"
          role="menuitemradio"
          aria-checked={props.way === id}
        >
          <RecordIcon name={icon} />
          <span className="ofs-reply-way-words">
            <span className="ofs-reply-way-name">{name}</span>
            <span className="ofs-reply-way-what">{what}</span>
          </span>
          {props.way === id ? (
            <RecordIcon name="check" />
          ) : (
            <span className="ofs-reply-way-unmarked" />
          )}
        </button>
      </Act>
    ))}
    <p className="ofs-reply-menu-foot">
      <span>Applies to every task</span>
      <span>Factory settings</span>
    </p>
  </div>
);

export interface ReplyBoxProps {
  /** Whom the reply goes to. */
  readonly to: string;
  /** Where that worker stands, beside its name: "at implement · turn 4 running". */
  readonly context: Said;
  /** `blocked`: the worker waits on this reply, and the box stands out. */
  readonly tone?: "blocked" | undefined;
  /** What stands written. Without it the box says what it is for. */
  readonly text?: string | undefined;
  /** Answers the worker offered, each a button that writes it; the one written is `chosen`. */
  readonly chips?: readonly string[] | undefined;
  readonly chosen?: string | undefined;
  /** What sending does, in a line at the foot. */
  readonly hint?: string | undefined;
  /** A turn is running, so the reply can cancel it: "Interrupt now" stands before the send button. */
  readonly interrupt?: boolean | undefined;
  /** The menu of what a reply does while a turn runs, open, with the way in use. */
  readonly menu?: "wait" | "interrupt" | undefined;
  /** The question before the turn is cancelled. */
  readonly confirm?:
    | { readonly title: string; readonly words: string }
    | undefined;
  /** What became of the turn, under the box. */
  readonly note?: string | undefined;
  /** Drawn as it will be once replies are sent. The workbench alone sets it. */
  readonly live?: boolean | undefined;
}

/** The head of the box of a reply: whom it goes to, and where that worker stands. */
export const ReplyHead = (props: {
  readonly to: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-composer-head">
    <span className="ofs-composer-to">
      <span className="ofs-composer-tile">
        <RecordIcon name="worker" />
      </span>
      Replying to <code>{props.to}</code>
      <RecordIcon name="unfold" />
    </span>
    <span className="ofs-composer-context">{props.children}</span>
  </div>
);

/** The box of a reply to the worker of a task, as the design has it: nothing is written in it. */
export function ReplyBox(props: ReplyBoxProps) {
  const { to, text, chips = [], confirm } = props;
  const live = props.live === true;
  const written = text !== undefined && text !== "";
  return (
    <div
      role="group"
      className="ofs-composer ofs-reply"
      aria-label={`Reply to ${to}`}
      data-tone={props.tone}
      data-ringed={props.tone === "blocked" ? "" : undefined}
    >
      <ReplyHead to={to}>
        <SaidText said={props.context} />
      </ReplyHead>
      {chips.length > 0 && (
        <ul className="ofs-reply-chips" aria-label="Answers the worker offers">
          {chips.map((chip) => (
            <li key={chip}>
              <Act live={live}>
                <button
                  type="button"
                  className="ofs-reply-chip"
                  aria-pressed={props.chosen === chip}
                  title={chip}
                >
                  {chip}
                </button>
              </Act>
            </li>
          ))}
        </ul>
      )}
      <p className="ofs-reply-text" data-empty={written ? undefined : ""}>
        {written ? text : `Reply to ${to}…`}
      </p>
      <div className="ofs-reply-foot">
        <span className="ofs-reply-mode">
          <Act live={live}>
            <button
              type="button"
              className="ofs-reply-tool"
              aria-label="When you send while the agent is working"
              aria-expanded={props.menu !== undefined}
            >
              <RecordIcon name="clock" />
            </button>
          </Act>
          {props.menu !== undefined && (
            <SendMode way={props.menu} live={live} />
          )}
        </span>
        <Act live={live}>
          <button
            type="button"
            className="ofs-reply-tool"
            aria-label="Add a file"
          >
            <RecordIcon name="add" />
          </button>
        </Act>
        <span className="ofs-reply-hint">{props.hint}</span>
        {props.interrupt === true && (
          <Act live={live}>
            <button type="button" className="ofs-reply-interrupt">
              <RecordIcon name="cross" />
              Interrupt now
            </button>
          </Act>
        )}
        <Act live={live}>
          <button
            type="button"
            className="ofs-reply-send"
            aria-label="Send the reply"
            data-idle={written ? undefined : ""}
          >
            <RecordIcon name="send" />
          </button>
        </Act>
      </div>
      {confirm !== undefined && (
        <div
          className="ofs-reply-confirm"
          role="group"
          aria-label={confirm.title}
        >
          <p className="ofs-reply-confirm-title">{confirm.title}</p>
          <p className="ofs-reply-confirm-words">{confirm.words}</p>
          <div className="ofs-reply-confirm-acts">
            <Act live={live}>
              <button type="button">Keep waiting</button>
            </Act>
            <Act live={live}>
              <button type="button">Interrupt and send</button>
            </Act>
          </div>
        </div>
      )}
      {props.note !== undefined && (
        <p className="ofs-reply-note">{props.note}</p>
      )}
    </div>
  );
}
