/**
 * A stage opened in place, under its workers (`StageWorkers` of `stage-list.tsx`): the visit at a
 * glance, one fact in a line, and the way to the stage's own page. A line whose fact is still asked
 * for has its place from the start, so nothing under it moves when the fact arrives.
 */
import type { ReactNode } from "react";
import { RecordIcon } from "./record-icon.tsx";
import "./stage-open.css";
import { Tooltip } from "./tooltip.tsx";

export const StageGlance = (props: { readonly children: ReactNode }) => (
  <div className="ofs-glance">{props.children}</div>
);

/** What arrived after the line was drawn: it fades in where it has its place. */
export const GlanceLate = (props: { readonly children: ReactNode }) => (
  <span className="ofs-glance-late">{props.children}</span>
);

const MARKS = { ok: "check", fail: "cross", lock: "lock" } as const;

/**
 * One line: a mark, an identifier, and words. `more` is what the words count, a line each: it is
 * shown while the pointer or the focus is on them, and after a press. Without `text` the line waits
 * for what it will say.
 */
export const GlanceLine = (props: {
  readonly mark?: keyof typeof MARKS | undefined;
  readonly code?: string | undefined;
  readonly text?: ReactNode;
  readonly more?: string | undefined;
  /** What the line will say, for who cannot see that it waits. */
  readonly waiting?: string | undefined;
}) => (
  <p
    className="ofs-glance-line"
    data-mark={props.mark}
    aria-busy={props.waiting !== undefined || undefined}
  >
    {props.waiting !== undefined && (
      <span className="kit-spoken">{props.waiting}</span>
    )}
    {props.mark !== undefined && <RecordIcon name={MARKS[props.mark]} />}
    {props.code !== undefined && <code>{props.code}</code>}
    {props.text !== undefined &&
      (props.more === undefined ? (
        <span>{props.text}</span>
      ) : (
        <Tooltip text={props.more} stays>
          <button type="button" className="ofs-glance-more">
            {props.text}
          </button>
        </Tooltip>
      ))}
  </p>
);

/** The last line: what the visit took, and the link to its own page. */
export const GlanceTotals = (props: {
  readonly text: ReactNode;
  readonly link: string;
  readonly to: string;
}) => (
  <p className="ofs-glance-totals">
    <span>{props.text}</span>
    <a href={props.to}>
      {props.link}
      <RecordIcon name="more" />
    </a>
  </p>
);
