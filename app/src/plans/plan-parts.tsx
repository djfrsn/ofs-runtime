/** The small parts the list of plans and the Dashboard's row share: marks, bars, counts, tags. */
import type { ReactNode } from "react";
import { numberText } from "../kit/format.ts";
import {
  isDone,
  MARK_NAMES,
  type MarkId,
  type Tally,
  VERSION_NAMES,
  type Version,
  type VersionId,
} from "./model.ts";
import "./plans.css";

const Drawn = ({ d }: { readonly d: string }) => (
  <svg className="ofs-plans-line" viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

const PAUSE = "M8.5 6v12M15.5 6v12";

const LINES: ReadonlyMap<MarkId, string> = new Map([
  ["done", "m5 12.5 4.5 4.5L19 7.5"],
  ["dropped", "M5 12h14"],
  ["paused", PAUSE],
]);

/** Before the words that the runner is stopped. */
export const PauseLine = () => <Drawn d={PAUSE} />;

export function Mark(props: {
  readonly of: MarkId;
  /** What it says in the place of the name of the state. */
  readonly says?: string | undefined;
}) {
  const { of, says = MARK_NAMES[of] } = props;
  const line = LINES.get(of);
  return (
    <span
      className="ofs-plans-mark"
      data-mark={of}
      role="img"
      aria-label={says}
    >
      {line !== undefined && <Drawn d={line} />}
    </span>
  );
}

/** Before words that say what is wrong. */
export const FailMark = () => (
  <span className="ofs-plans-mark" data-mark="failed" aria-hidden="true">
    <Drawn d="m7 7 10 10M17 7 7 17" />
  </span>
);

/** A file that cannot be read, and why. */
export const Unread = (props: {
  readonly file: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-plans-card">
    <FailMark />
    <div>
      <b>
        <code>{props.file}</code> can’t be read
      </b>
      <p>{props.children}</p>
    </div>
  </div>
);

const JUMPS = {
  plan: {
    tip: "Show in plan",
    line: "M4 6h11M4 12h7M4 18h7M17.5 11v8M14 15.5l3.5 3.5 3.5-3.5",
  },
  queue: {
    tip: "Show in Queue",
    line: "M4 18h11M4 12h7M4 6h7M17.5 13V5M14 8.5 17.5 5 21 8.5",
  },
};

/** The way from a task to its other row on the page. */
export const Jump = (props: {
  readonly to: keyof typeof JUMPS;
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <button
    type="button"
    className="ofs-plans-jump"
    aria-label={props.label}
    onClick={props.onPress}
  >
    <Drawn d={JUMPS[props.to].line} />
    <span className="ofs-plans-tip" aria-hidden="true">
      {JUMPS[props.to].tip}
    </span>
  </button>
);

export const Chevron = () => (
  <span className="ofs-plans-chevron" aria-hidden="true">
    <Drawn d="m9.5 6 6 6-6 6" />
  </span>
);

const shareOf = ({ done, total }: Tally) =>
  `${total === 0 ? 0 : (100 * done) / total}%`;

/** How much is done; the words beside it say the same. */
export const Bar = ({ tally }: { readonly tally: Tally }) => (
  <span className="ofs-plans-bar" aria-hidden="true">
    <span style={{ width: shareOf(tally) }} />
  </span>
);

/** The progress of every plan in one line, each as long as it has tasks. */
export const Progress = (props: {
  readonly plans: readonly { readonly file: string; readonly tally: Tally }[];
}) => (
  <span className="ofs-plans-progress" aria-hidden="true">
    {props.plans.map(({ file, tally }) => (
      <span key={file} style={{ flexGrow: tally.total }}>
        <span style={{ width: shareOf(tally) }} />
      </span>
    ))}
  </span>
);

/** `8 of 13`, and the number alone once all are done. */
export const Of = ({ tally }: { readonly tally: Tally }) => (
  <span className="ofs-plans-of">
    {isDone(tally)
      ? numberText(tally.total)
      : `${numberText(tally.done)} of ${numberText(tally.total)}`}
  </span>
);

/** How many run and how many need a person; nothing where none does. */
export function Dots({ tally }: { readonly tally: Tally }) {
  const { running, person } = tally;
  if (running + person === 0) return null;
  return (
    <span className="ofs-plans-dots">
      {running > 0 && (
        <span data-of="running">
          {numberText(running)}
          <span className="kit-spoken"> running</span>
        </span>
      )}
      {person > 0 && (
        <span data-of="person">
          {numberText(person)}
          <span className="kit-spoken">
            {person === 1 ? " needs you" : " need you"}
          </span>
        </span>
      )}
    </span>
  );
}

/** A tag: full for a major version, half for a minor one, an outline for a patch. */
export const VersionIcon = ({ kind }: { readonly kind: VersionId }) => (
  <svg
    className="ofs-plans-tag-icon"
    viewBox="0 0 18 16"
    data-version={kind}
    aria-hidden="true"
  >
    <path className="ofs-plans-tag-edge" d="M2 7.6V2.2h5.4l6.4 6.4-5.4 5.4z" />
    {kind === "minor" && (
      <path className="ofs-plans-tag-half" d="M2 7.6h10.8l1 1-5.4 5.4z" />
    )}
    <circle className="ofs-plans-tag-hole" cx="5.2" cy="5.2" r="1" />
  </svg>
);

/** On a plan's row. Its name shows under the pointer, and while the row has the keyboard's focus. */
export function VersionTag({ version }: { readonly version: Version }) {
  const { kind, number } = version;
  const name = VERSION_NAMES[kind];
  return (
    <span
      className="ofs-plans-tag"
      role="img"
      aria-label={number === undefined ? name : `${name} ${number}`}
    >
      <VersionIcon kind={kind} />
      {number !== undefined && (
        <span className="ofs-plans-tag-number">{number}</span>
      )}
      <span className="ofs-plans-tip" aria-hidden="true">
        {name}
      </span>
    </span>
  );
}
