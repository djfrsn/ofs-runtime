/** The small parts the list of plans and the Dashboard's row share: marks, bars, counts, tags. */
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

const LINES: ReadonlyMap<MarkId, string> = new Map([
  ["done", "m5 12.5 4.5 4.5L19 7.5"],
  ["dropped", "M5 12h14"],
  ["paused", "M8.5 6v12M15.5 6v12"],
]);

export function Mark({ of }: { readonly of: MarkId }) {
  const line = LINES.get(of);
  return (
    <span
      className="ofs-plans-mark"
      data-mark={of}
      role="img"
      aria-label={MARK_NAMES[of]}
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

/** How many run and how many wait on a person; nothing where none does. */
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
          <span className="kit-spoken"> waiting on you</span>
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
