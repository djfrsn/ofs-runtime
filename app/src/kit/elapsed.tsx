/**
 * Where the time of a record went, by kind: a bar divided by the kinds, the kinds with their times,
 * and the section at the end of a card that opens from the one to the other. Work is solid and
 * waiting is patterned, so a colour is never the only sign; work that cannot be split has upright
 * lines of its own. The rows on one axis are `waterfall.tsx`.
 */
import type { ReactNode } from "react";
import "./elapsed.css";
import { spentText } from "./format.ts";
import { RecordIcon } from "./record-icon.tsx";
import { StageName } from "./stage-name.tsx";
import { Tooltip } from "./tooltip.tsx";

/** What a time is drawn as. */
export type TimeKind =
  | "checks"
  | "commands"
  | "thinking"
  | "agent"
  | "machine-wait"
  | "forge-wait"
  | "approval"
  | "setup";

/** The time of one kind, in whole seconds. */
export interface TimePart {
  readonly kind: TimeKind;
  readonly name: string;
  readonly seconds: number;
}

/** Kinds that belong together, with their time. */
export interface TimeGroup {
  readonly name: string;
  readonly seconds: number;
  readonly parts: readonly TimePart[];
}

/** `Checks 38m 17s, Commands 21m 13s`: what a bar shows, in words. */
export const partsText = (parts: readonly TimePart[]) =>
  parts.map(({ name, seconds }) => `${name} ${spentText(seconds)}`).join(", ");

/** The share of a part, in words: `29%`. */
function shareText(seconds: number, parts: readonly TimePart[]): string {
  const share =
    (100 * seconds) / parts.reduce((sum, one) => sum + one.seconds, 0);
  return share < 1 ? "under 1%" : `${Math.round(share)}%`;
}

export const TimeSwatch = (props: { readonly kind: TimeKind }) => (
  <span className="ofs-time-swatch" data-time={props.kind} aria-hidden="true" />
);

/** The arrow of what opens: down while it is open. */
export const TimeArrow = () => (
  <span className="ofs-time-arrow">
    <RecordIcon name="more" />
  </span>
);

const width = (seconds: number) => ({ flexGrow: seconds, flexBasis: 0 });

/** One bar, divided by kind; with a `share`, that much of its place, from 0 to 100. */
const TimeBar = (props: {
  readonly parts: readonly TimePart[];
  readonly share?: number;
}) => (
  <span
    className="ofs-time-bar"
    role="img"
    aria-label={partsText(props.parts) || "No time"}
    style={{ width: `${props.share ?? 100}%` }}
  >
    {props.parts.map(({ kind, seconds }) => (
      <span key={kind} data-time={kind} style={width(seconds)} />
    ))}
  </span>
);

/** The kinds beside each other, each with its time. */
export const TimeKinds = (props: { readonly parts: readonly TimePart[] }) => (
  <ul className="ofs-time-kinds">
    {props.parts.map(({ kind, name, seconds }) => (
      <li key={kind}>
        <TimeSwatch kind={kind} />
        {name} <b>{spentText(seconds)}</b>
      </li>
    ))}
  </ul>
);

/** The time of a stage under its row, once it is open. */
export const StageTime = (props: {
  /** For who does not see the row over it: "Time of Plan". */
  readonly label: string;
  readonly parts: readonly TimePart[];
  /** The same kinds, the longest first. */
  readonly longest: readonly TimePart[];
}) => (
  <li className="ofs-time-stage" aria-label={props.label}>
    <TimeBar parts={props.parts} />
    <TimeKinds parts={props.longest} />
  </li>
);

/** The time of one attempt, as long as its share of the longest attempt beside it. */
export const AttemptTime = (props: {
  readonly parts: readonly TimePart[];
  /** From 0 to 100. */
  readonly share: number;
}) => (
  <span className="ofs-time-attempt">
    <TimeBar {...props} />
  </span>
);

/** What chooses a kind: the parts of the bar, and the rows under it. */
interface Choosing {
  readonly chosen: TimeKind | undefined;
  readonly onChoose: (kind: TimeKind) => void;
}

/** The bar whose parts are pressed: with one chosen the others fade. */
const TimeAreas = (
  props: Choosing & {
    readonly label: string;
    readonly parts: readonly TimePart[];
  },
) => (
  <div className="ofs-time-bar" role="group" aria-label={props.label}>
    {props.parts.map(({ kind, name, seconds }) => (
      <Tooltip
        key={kind}
        text={`${name} · ${spentText(seconds)} · ${shareText(seconds, props.parts)}`}
      >
        <button
          type="button"
          data-time={kind}
          data-faded={
            (props.chosen !== undefined && props.chosen !== kind) || undefined
          }
          aria-pressed={props.chosen === kind}
          aria-label={`${name}, ${spentText(seconds)}`}
          style={width(seconds)}
          onClick={() => props.onChoose(kind)}
        />
      </Tooltip>
    ))}
  </div>
);

const Line = (props: {
  readonly name: ReactNode;
  readonly value: string;
  readonly group?: boolean;
}) => (
  <div className={`ofs-time-line${props.group ? " ofs-time-group" : ""}`}>
    <span>{props.name}</span> <span>{props.value}</span>
  </div>
);

const KindLine = (props: Choosing & { readonly part: TimePart }) => {
  const { kind, name, seconds } = props.part;
  return (
    <button
      type="button"
      className="ofs-time-line"
      aria-pressed={props.chosen === kind}
      onClick={() => props.onChoose(kind)}
    >
      <TimeSwatch kind={kind} />
      <span>{name}</span> <span>{spentText(seconds)}</span>
    </button>
  );
};

/** The stage that took the longest: a press opens it. */
export interface LongestStage {
  readonly stage: string;
  readonly seconds: number;
  readonly onPress: () => void;
}

/**
 * The section at the end of a card. Closed it is its name, the time and the bar; opened it says
 * when the record started and finished, and each kind with its time under its group.
 */
export function ElapsedSection(
  props: Choosing & {
    readonly seconds: number;
    readonly parts: readonly TimePart[];
    readonly groups: readonly TimeGroup[];
    /** The part that is in no group. */
    readonly alone: readonly TimePart[];
    /** When it started and finished: a name with a time of day. */
    readonly times: readonly { readonly name: string; readonly text: string }[];
    readonly longest: LongestStage | undefined;
    readonly open: boolean;
    readonly onTurn: () => void;
  },
) {
  const { seconds, parts, groups, alone, times, longest, open } = props;
  const choosing = { chosen: props.chosen, onChoose: props.onChoose };
  return (
    <div className="ofs-time-section">
      <button
        type="button"
        className="ofs-time-line ofs-time-head"
        aria-expanded={open}
        onClick={props.onTurn}
      >
        <TimeArrow />
        <b>Elapsed time</b> <span>{spentText(seconds)}</span>
      </button>
      <TimeAreas label="Elapsed time by kind" parts={parts} {...choosing} />
      {open && (
        <div className="ofs-time-parts">
          <div>
            {times.map(({ name, text }) => (
              <Line key={name} name={name} value={text} />
            ))}
          </div>
          {groups.map((group) => (
            <div key={group.name} role="group" aria-label={group.name}>
              <Line group name={group.name} value={spentText(group.seconds)} />
              {group.parts.map((part) => (
                <KindLine key={part.kind} part={part} {...choosing} />
              ))}
            </div>
          ))}
          {alone.map((part) => (
            <div key={part.kind} role="group" aria-label={part.name}>
              <KindLine part={part} {...choosing} />
            </div>
          ))}
          {longest !== undefined && (
            <div data-longest>
              <Line name="Longest stage" value="" />
              <button
                type="button"
                className="ofs-time-line"
                onClick={longest.onPress}
              >
                <StageName id={longest.stage} />{" "}
                <span>{spentText(longest.seconds)}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
