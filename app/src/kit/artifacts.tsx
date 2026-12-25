/**
 * What a task was given and what it left, as one list in the column beside it: each kind under its
 * name with how many there are, and each thing one line that leads to it.
 */
import type { ReactNode } from "react";
import "./artifacts.css";
import { LineCounts, type Lines } from "./commits.tsx";
import { addressOf } from "./place.ts";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { StageName } from "./stage-name.tsx";
import { Tooltip } from "./tooltip.tsx";

/**
 * What a task left, in the column beside it: its entries, under them a note of the rest, and at
 * the foot the ways to what it changed.
 */
export const ArtifactList = (props: {
  readonly note?: string | undefined;
  readonly children?: ReactNode;
  readonly foot?: ReactNode;
}) => (
  <div className="ofs-artifacts">
    {props.children}
    {props.note !== undefined && <p>{props.note}</p>}
    {props.foot}
  </div>
);

/** The ways to what the task changed, under a line at the foot of the list: a group, and no landmark of the page. */
export const ArtifactWays = (props: { readonly children: ReactNode }) => (
  <div
    className="ofs-artifact-ways"
    role="group"
    aria-label="What the task changed"
  >
    {props.children}
  </div>
);

/** One of them: what it leads to, how many there are, and for files their lines where known. */
export const ArtifactWay = (props: {
  readonly text: string;
  /** How many, as it is to be read: `6`, or `50+` where not all were counted. Not said while unknown. */
  readonly count?: string | undefined;
  readonly lines?: Lines | undefined;
  /** It is what is open in the page. */
  readonly open?: boolean;
  /** Its address in the control room. */
  readonly to: string;
}) => (
  <a
    className="ofs-artifact-way"
    aria-current={props.open === true ? "true" : undefined}
    href={addressOf({ kind: "inside", path: props.to })}
  >
    {props.text}
    {props.count !== undefined && <span>{props.count}</span>}
    {props.lines !== undefined && <LineCounts {...props.lines} />}
    <RecordIcon name="more" />
  </a>
);

/** The name of a group of them, and how many it has. */
export const ArtifactsHead = (props: {
  readonly text: string;
  readonly count: number;
}) => (
  <h2 className="ofs-artifacts-head">
    {props.text}
    <span>{props.count}</span>
  </h2>
);

/** How a document is drawn: a page or a text somebody wrote, or a page the runtime writes of the task. */
type DocumentLook = "page" | "text" | "review" | "sheet";

const LOOK_ICONS = {
  page: "grid",
  text: "file",
  review: "eye",
  sheet: "done",
} as const satisfies Record<DocumentLook, RecordIconName>;

/** A document among them: it opens in the page. */
export const DocumentEntry = (props: {
  readonly title: string;
  /** What it is and who gave it, in a line. */
  readonly text: string;
  /** The line's title, where that says more than the line. */
  readonly detail?: string | undefined;
  readonly look: DocumentLook;
  /** It is the one that is open in the page. */
  readonly open?: boolean;
  /** Its address in the control room. */
  readonly to: string;
}) => (
  <a
    className="ofs-artifact"
    aria-current={props.open === true ? "true" : undefined}
    href={addressOf({ kind: "inside", path: props.to })}
  >
    <span className="ofs-artifact-tile" data-look={props.look}>
      <RecordIcon name={LOOK_ICONS[props.look]} />
    </span>
    <span className="ofs-artifact-words">
      <span title={props.title}>{props.title}</span>
      <span title={props.detail ?? props.text}>{props.text}</span>
    </span>
  </a>
);

/** The pictures a task kept, side by side under their name: a group, and no landmark of the page. */
export const ArtifactShots = (props: { readonly children: ReactNode }) => (
  <div className="ofs-artifact-shots" role="group" aria-label="Screenshots">
    {props.children}
  </div>
);

/**
 * One of them: the place of the picture, and under it what it is of. The server serves no picture
 * by itself, so the place holds no picture: it leads to the page that holds it, and where there
 * is no such page it is drawn switched off and says so.
 */
export function ShotEntry(props: {
  /** What it is of, under its place: `Desktop`, or the file's name. */
  readonly label: string;
  /** The file, and the size of the screen it was taken at where that is known. */
  readonly about: string;
  /** The page that holds the picture is the one open in the page. */
  readonly open?: boolean;
  /** The address in the control room of the page that holds the picture. */
  readonly to?: string | undefined;
}) {
  const drawn = (
    <>
      <span className="ofs-artifact-shot-frame">
        <RecordIcon name="file" />
      </span>
      <span>{props.label}</span>
    </>
  );
  if (props.to === undefined)
    return (
      <Tooltip text="Not built yet">
        <button
          type="button"
          className="ofs-artifact-shot"
          aria-disabled="true"
        >
          {drawn}
          <span className="kit-spoken">: {props.about}</span>
        </button>
      </Tooltip>
    );
  return (
    <a
      className="ofs-artifact-shot"
      title={props.about}
      aria-current={props.open === true ? "true" : undefined}
      href={addressOf({ kind: "inside", path: props.to })}
    >
      {drawn}
      <span className="kit-spoken">: {props.about}, in the evidence sheet</span>
    </a>
  );
}

/** A file a stage listed that could not be kept: nothing to open, only why. */
export const LeftOutEntry = (props: {
  readonly path: string;
  readonly stage: string;
  readonly reason: string;
}) => (
  <div className="ofs-artifact-left-out">
    <span>{props.path}</span>
    <span>
      not attached by <StageName plain id={props.stage} />: {props.reason}
    </span>
  </div>
);

/** The pull request among what a task left: one link. */
export function PullEntry(props: {
  readonly number: number;
  readonly title: string;
  /** Its state and its checks, in a line. */
  readonly text: string;
  readonly url: string;
}) {
  const address = addressOf({ kind: "outside", url: props.url });
  const words = (
    <>
      <span className="ofs-artifact-tile">
        <RecordIcon name="trigger" />
      </span>
      <span className="ofs-artifact-words">
        <span title={props.title}>
          #{props.number} {props.title}
        </span>
        <span>{props.text}</span>
      </span>
    </>
  );
  if (address === undefined) return <div className="ofs-artifact">{words}</div>;
  return (
    <a
      className="ofs-artifact"
      href={address}
      target="_blank"
      rel="noopener noreferrer"
    >
      {words}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
}
