/**
 * The stages of a record on one time axis, a row for each: every stretch of one kind in its colour
 * with the rest of the stage grey, or all kinds. A row's time stands at its end. One very long wait
 * is drawn shorter than it was, with a gap in it.
 */
import type { ReactNode } from "react";
import { IconButton } from "./button.tsx";
import { TimeArrow, type TimeKind, TimeSwatch } from "./elapsed.tsx";
import { spentText } from "./format.ts";
import { Icon } from "./icon.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { END_WORD, type StageEnd } from "./stage-list.tsx";
import { StageName } from "./stage-name.tsx";
import { StateMark } from "./state-mark.tsx";

/** A stretch on the axis; its places are shares of the axis, from 0 to 100. */
export interface FallPiece {
  readonly kind: TimeKind | "rest";
  readonly from: number;
  readonly width: number;
  /** It goes on now. */
  readonly live?: boolean;
  /** All of a stage too short to see: it stands as a mark. */
  readonly mark?: boolean;
}

export interface FallTrack {
  readonly pieces: readonly FallPiece[];
  /** Where a wait in it is drawn with a gap. */
  readonly cuts: readonly number[];
}

/** What one row says and draws. */
export interface FallTime extends FallTrack {
  readonly seconds: number;
  /** What the track shows, in words; none where the row's time says it. */
  readonly says?: string | undefined;
}

interface FallAttempt extends FallTime {
  readonly attempt: number;
  readonly end: StageEnd;
}

export interface FallRow extends FallTime {
  readonly id: string;
  /** The stage's identifier; the time before the first stage has none. */
  readonly stage?: string | undefined;
  readonly visit?: number | undefined;
  readonly end: StageEnd;
  /** Where there are several: the row opens to them. */
  readonly attempts: readonly FallAttempt[];
  readonly open: boolean;
  readonly onTurn: () => void;
}

/** So that a mark at the very end of the axis is still on it. */
const LAST_PLACE = 99.4;

const Track = ({ pieces, cuts, says }: FallTime) => (
  <span
    className="ofs-fall-track"
    {...(says === undefined
      ? { "aria-hidden": true }
      : { role: "img", "aria-label": says })}
  >
    {pieces.map(({ kind, from, width, live, mark }) => (
      <span
        key={`${kind}/${from}`}
        data-time={kind}
        data-mark={mark}
        className={live === true ? "kit-live" : undefined}
        style={{
          left: `${Math.min(from, LAST_PLACE)}%`,
          width: `${width}%`,
        }}
      />
    ))}
    {cuts.map((at) => (
      <span key={at} className="ofs-fall-cut" style={{ left: `${at}%` }} />
    ))}
  </span>
);

const STATE = {
  run: "run",
  paused: "none",
  wait: "warn",
  held: "held",
  stopped: "none",
  idle: "none",
} as const;

const EndMark = ({ end }: { readonly end: StageEnd }) => (
  <span className="ofs-fall-mark" data-end={end}>
    {end === "done" || end === "fail" ? (
      <RecordIcon name={end === "done" ? "done" : "wrong"} />
    ) : (
      <StateMark state={STATE[end]} live />
    )}
    <span className="kit-spoken">{END_WORD[end]}</span>
  </span>
);

const Name = (props: {
  readonly end: StageEnd;
  readonly children: ReactNode;
}) => (
  <span className="ofs-fall-name">
    <EndMark end={props.end} />
    {props.children}
  </span>
);

const Time = ({ seconds }: { readonly seconds: number }) => (
  <span className="ofs-fall-time">{spentText(seconds)}</span>
);

function Row({ row }: { readonly row: FallRow }) {
  const { stage, visit = 1, end, attempts, open } = row;
  const says = (
    <>
      <Name end={end}>
        {stage === undefined ? <code>Setup</code> : <StageName id={stage} />}{" "}
        {visit > 1 && <small>Visit {visit}</small>}{" "}
        {attempts.length > 0 && <small>{attempts.length} attempts</small>}
      </Name>{" "}
      <Track {...row} /> <Time seconds={row.seconds} />
    </>
  );
  if (attempts.length === 0)
    return (
      <li>
        <div className="ofs-fall-row">{says}</div>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        className="ofs-fall-row"
        aria-expanded={open}
        onClick={row.onTurn}
      >
        <TimeArrow />
        {says}
      </button>
      {open && (
        <ol className="ofs-fall-attempts">
          {attempts.map((one) => (
            <li key={one.attempt} className="ofs-fall-row">
              <Name end={one.end}>Attempt {one.attempt}</Name>{" "}
              <Track {...one} /> <Time seconds={one.seconds} />
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** The stages that have no row, in one: with `onPress` it brings all kinds back. */
export type FallRest =
  | { readonly text: string; readonly onPress: () => void }
  | { readonly text: string; readonly seconds: number };

const Rest = ({ rest }: { readonly rest: FallRest }) => (
  <li>
    {"onPress" in rest ? (
      <button
        type="button"
        className="ofs-fall-row ofs-fall-rest"
        onClick={rest.onPress}
      >
        <TimeArrow />
        <span className="ofs-fall-name">{rest.text}</span>
      </button>
    ) : (
      <div className="ofs-fall-row ofs-fall-rest">
        <span className="ofs-fall-name">{rest.text}</span>{" "}
        <Time seconds={rest.seconds} />
      </div>
    )}
  </li>
);

/** The rows of the stages under their axis. */
export const Waterfall = (props: {
  readonly label: string;
  /** Where the axis says a time, as shares of it. */
  readonly ticks: readonly { readonly at: number; readonly text: string }[];
  readonly rows: readonly FallRow[];
  readonly rest: FallRest | undefined;
}) => (
  <div>
    <div className="ofs-fall-row ofs-fall-axis" aria-hidden="true">
      <span className="ofs-fall-ticks">
        {props.ticks.map(({ at, text }) => (
          <span key={text} style={{ left: `${at}%` }}>
            {text}
          </span>
        ))}
      </span>
    </div>
    <ol className="ofs-fall" aria-label={props.label}>
      {props.rows.map((row) => (
        <Row key={row.id} row={row} />
      ))}
      {props.rest !== undefined && <Rest rest={props.rest} />}
    </ol>
  </div>
);

/** Over the rows: what is in colour and its time, and what takes the one step back. */
export const FallStrip = (props: {
  readonly id: string;
  /** Without it all kinds are shown. */
  readonly kind?: TimeKind | undefined;
  readonly name: string;
  readonly seconds: number;
  /** What the × does: "Show all areas". */
  readonly closes: string;
  readonly onClose: () => void;
}) => (
  <div
    id={props.id}
    className="ofs-fall-strip"
    role="group"
    aria-label={`${props.name}, ${spentText(props.seconds)}`}
    // What was pressed may be gone, or out of sight on a phone: the focus comes here.
    tabIndex={-1}
  >
    {props.kind !== undefined && <TimeSwatch kind={props.kind} />}
    <b>{props.name}</b> <span>{spentText(props.seconds)}</span>
    <IconButton
      label={props.closes}
      title={props.closes}
      icon={<Icon name="close" />}
      onClick={props.onClose}
    />
  </div>
);
