/**
 * A page whose list has nothing in it yet, and never had: a picture of the rows that will be there,
 * why there are none, what fills the list, and whether what fills it is ready.
 */
import type { ReactNode } from "react";
import "./first-use.css";
import { type State, StateMark } from "./state-mark.tsx";

const ROWS = [1, 2, 3] as const;

export function FirstUse(props: {
  /** What is so: "No tasks on this machine yet". */
  readonly title: string;
  /** What fills the list. */
  readonly text: string;
  /** The ways on, the main one last. */
  readonly actions?: ReactNode;
  /** One line about what will do the work, with the mark of its state. */
  readonly foot?: { readonly state: State; readonly text: string };
}) {
  const { title, text, actions, foot } = props;
  return (
    <div className="ofs-first">
      <div className="ofs-first-picture" aria-hidden="true">
        {ROWS.map((row) => (
          <div key={row} className="ofs-first-row">
            <span className="ofs-first-box" />
            <span className="ofs-first-bar" data-row={row} />
            <span className="ofs-first-gap" />
            <span className="ofs-first-end" />
          </div>
        ))}
      </div>
      <h2 className="ofs-first-title">{title}</h2>
      <p className="ofs-first-text">{text}</p>
      {actions !== undefined && (
        <div className="ofs-first-actions">{actions}</div>
      )}
      {foot !== undefined && (
        <p className="ofs-first-foot">
          <StateMark state={foot.state} />
          {foot.text}
        </p>
      )}
    </div>
  );
}
