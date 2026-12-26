/**
 * What an agent thought, the highlight of its conversation: open text in its place, larger than what
 * stands around it, with a bulb and how long it took. A long one stops after seven lines, and a
 * button opens the rest. While the agent is at it the bulb is blue and the newest lines are in view.
 */
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { AgentText } from "./agent-text.tsx";
import { EntryJson, type EntryShown } from "./entry-row.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./thought.css";

/** How many lines are in sight (`--ofs-size-thought-fold`). */
const LINES = 7;
/** Hiding no more than this would hide little. */
const FEW = 2;
/** How high a line is, where the browser does not say. */
const LINE = 24;

function Words(props: { readonly now: boolean; readonly children: ReactNode }) {
  const { now, children } = props;
  const [long, setLong] = useState(false);
  const [whole, setWhole] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const id = useId();
  const stops = long && !whole;
  useLayoutEffect(() => {
    const drawn = words.current;
    if (drawn === null) return;
    const measure = () => {
      const line = Number.parseFloat(getComputedStyle(drawn).lineHeight);
      // A pixel is what browsers round by.
      const most = (LINES + FEW) * (line || LINE) + 1;
      setLong(drawn.scrollHeight > most);
    };
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(drawn);
    return () => sizes.disconnect();
  }, [children]);
  // After each change of the words: they grow while the agent thinks.
  useEffect(() => {
    if (box.current !== null)
      box.current.scrollTop = now && stops ? box.current.scrollHeight : 0;
  }, [now, stops, children]);
  const turn = () => {
    flushSync(() => setWhole(!whole));
    // Closed from its end, it would else be above what is in view.
    if (whole) box.current?.closest("li")?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div className="ofs-thought-words">
      <div
        ref={box}
        id={id}
        className="ofs-thought-box"
        data-stops={stops}
        // A link out of sight that the keyboard comes to is not left there.
        onFocus={() => setWhole(long)}
      >
        <div ref={words}>
          <AgentText>{children}</AgentText>
        </div>
      </div>
      {long && (
        <button
          type="button"
          className="ofs-thought-more"
          aria-expanded={whole}
          aria-controls={id}
          onClick={turn}
        >
          <RecordIcon name={whole ? "gather" : "spread"} />
          {whole ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function Thought(props: {
  /** What it is gone to by. */
  readonly id?: string;
  /** `9s`; absent where nothing says it. */
  readonly time?: ReactNode;
  /** The agent is at it. */
  readonly now?: boolean;
  /** The words are a summary its agent gave of it. */
  readonly summary?: boolean;
  /** Before the first words of one the agent is at. */
  readonly waits?: boolean;
  readonly json?: EntryShown;
  /** Under the words while its JSON is open. */
  readonly body?: ReactNode;
  readonly ref?: Ref<HTMLLIElement>;
  readonly children?: ReactNode;
}) {
  const { time, now = false, summary = false, waits = false, json } = props;
  return (
    <li ref={props.ref} id={props.id} className="ofs-thought" data-now={now}>
      <div className="ofs-thought-in" data-waits={waits}>
        <span className="ofs-thought-mark">
          <RecordIcon name="think" />
        </span>
        <span className="ofs-thought-time">
          {!waits && (
            <span className="kit-spoken">
              {now ? "The agent is thinking " : "The agent thought "}
            </span>
          )}
          {summary && "Summary"}
          {summary && time !== undefined && " · "}
          {time !== undefined && <span className="kit-spoken">for </span>}
          {time}
        </span>
        {waits ? (
          <span className="ofs-thought-words">Thinking</span>
        ) : (
          <Words now={now}>{props.children}</Words>
        )}
        {json !== undefined && (
          <span className="ofs-thought-act">
            <EntryJson title="Thought" json={json} />
          </span>
        )}
        {json?.open === true && (
          <div className="ofs-thought-body">{props.body}</div>
        )}
      </div>
    </li>
  );
}
