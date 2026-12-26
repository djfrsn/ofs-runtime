/**
 * A message between a person and a worker, as a row of what happened to a record (`StageList`):
 * its text, which the page gives as Markdown, folded when it is long, and whether it arrived. It
 * is open while it is the newest row, and one line after that, which opens to the text again.
 */
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AgentText } from "./agent-text.tsx";
import { firstWords } from "./first-words.ts";
import "./message.css";
import { RecordIcon } from "./record-icon.tsx";

/** `missed`: the record ended before anything carried it. */
type MessageStand = "waits" | "arrived" | "missed";

const ICON = { waits: "clock", arrived: "check", missed: "cross" } as const;

export interface MessageProps {
  /** As it was written, for the line it closes to. */
  readonly text: string;
  readonly from: string;
  readonly to: string;
  readonly stand: MessageStand;
  /** Where it stands, in words that say so by themselves: "delivered 16m ago", "waiting". */
  readonly state: string;
  /** The rest of that sentence, where there is room for it: " for the turn to end". */
  readonly more?: string | undefined;
  /** Nothing happened since. */
  readonly newest: boolean;
  /** The text as it is to be read. */
  readonly children: ReactNode;
}

/** The text, down to about six lines; where there are more, a button opens the rest. */
function Words({ text, children }: Pick<MessageProps, "text" | "children">) {
  const [long, setLong] = useState(false);
  const [whole, setWhole] = useState(false);
  const words = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const drawn = words.current;
    if (drawn === null || whole) return;
    const measure = () => setLong(drawn.scrollHeight > drawn.clientHeight + 1);
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(drawn);
    return () => sizes.disconnect();
  }, [text, whole]);
  return (
    <>
      <div
        ref={words}
        id={id}
        className="ofs-message-words"
        data-long={long || undefined}
        data-whole={whole || undefined}
        // A link past the fold that the keyboard comes to is not left out of sight.
        onFocus={() => setWhole(long)}
      >
        <AgentText>{children}</AgentText>
      </div>
      {long && (
        <button
          type="button"
          className="ofs-message-more"
          aria-expanded={whole}
          aria-controls={id}
          onClick={() => setWhole(!whole)}
        >
          {whole ? "Show less" : "Show all"}
        </button>
      )}
    </>
  );
}

/** What was said to a worker, by itself: the bubble, without where it stands. */
export const MessageBubble = (
  props: Pick<MessageProps, "text" | "children">,
) => (
  <div className="ofs-message-box">
    <Words text={props.text}>{props.children}</Words>
  </div>
);

const Who = ({ from, to }: Pick<MessageProps, "from" | "to">) => (
  <span className="ofs-message-who">
    {from} <span aria-hidden="true">→</span>
    <span className="kit-spoken">to</span> {to}
  </span>
);

export function Message(props: MessageProps) {
  const { text, stand, state, more = "", newest, children } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  if (newest)
    return (
      <li className="ofs-message" data-stand={stand}>
        <div className="ofs-message-box">
          <Words text={text}>{children}</Words>
        </div>
        <p className="ofs-message-note">
          <RecordIcon name={ICON[stand]} />
          <span>
            <Who {...props} /> · {state}
            {more}
          </span>
        </p>
      </li>
    );
  return (
    <li className="ofs-message" data-stand={stand} data-older="">
      <div className="ofs-message-box">
        <button
          type="button"
          className="ofs-message-row"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          <RecordIcon name="more" />
          <Who {...props} />{" "}
          {!open && (
            <span className="ofs-message-first">{firstWords(text)}</span>
          )}{" "}
          <span className="ofs-message-stand" title={state + more}>
            <RecordIcon name={ICON[stand]} />
            <span>
              {state}
              {open && more}
            </span>
          </span>
        </button>
        {open && (
          <div id={id} className="ofs-message-under">
            <Words text={text}>{children}</Words>
          </div>
        )}
      </div>
    </li>
  );
}
