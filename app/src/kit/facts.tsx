/** Short facts side by side, with a mid dot between two of them; they wrap when they do not fit. */
import type { ReactNode } from "react";
import "./facts.css";
import { type State, StateMark } from "./state-mark.tsx";

/** The line. Each child is one fact. `mono` is for identifiers, `note` for what is said in passing. */
export const Facts = (props: {
  readonly look?: "lead" | "small" | "note" | "mono";
  readonly children: ReactNode;
}) => (
  <div className="ofs-facts" data-look={props.look ?? "lead"}>
    {props.children}
  </div>
);

/** One fact: what it is of, and what it is, which is set stronger; a state has its mark before it. */
export const Fact = (props: {
  readonly state?: State | "none";
  /** For the state `ok`: it is alive now, and its mark has a ring. */
  readonly alive?: boolean | undefined;
  readonly label?: string;
  readonly value?: string;
}) => {
  const { state, alive, label, value } = props;
  return (
    <span className="ofs-fact">
      {state !== undefined && <StateMark state={state} ring={alive} />}
      <span>
        {label}
        {label !== undefined && value !== undefined && " "}
        {value !== undefined && <span className="ofs-fact-value">{value}</span>}
      </span>
    </span>
  );
};

/** With more, they are no quicker to read than the number. */
const MOST_PIPS = 8;

/** How many of a few are in use: a pip for each, and the words. Over eight there are only the words. */
export const SlotsFact = (props: {
  readonly used: number;
  readonly of: number;
}) => {
  const { used, of } = props;
  return (
    <span className="ofs-fact">
      {of <= MOST_PIPS && (
        <span className="ofs-pips" aria-hidden="true">
          {Array.from({ length: of }, (_, at) => at).map((at) => (
            <span key={at} className="ofs-pip" data-used={at < used} />
          ))}
        </span>
      )}
      <span>{`${used} of ${of} slots in use`}</span>
    </span>
  );
};
