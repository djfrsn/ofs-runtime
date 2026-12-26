/**
 * What happened in a stage, opened in place under its row: one look for every kind of stage. What
 * came of it stands first, then a row for each fact, then who did it. With `to` the whole of it is
 * one link to the stage's page; without it, on that page, it is the same block and no link.
 */
import { type MouseEvent, type ReactNode, useId, useState } from "react";
import { ModelName, RanOn } from "./agent-mark.tsx";
import { MoreBetween } from "./more-between.tsx";
import { type PullState, PullSign } from "./pull-mark.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./stage-open.css";
import { stageName, workerName } from "./stage-words.ts";
import { Tooltip } from "./tooltip.tsx";
import { isRobot, WorkerIcon, type WorkerLook } from "./worker-icon.tsx";

type BlockMark = "ok" | "fail";

/** One row: its label, and what is said beside it. */
export interface BlockFact {
  readonly label: string;
  /** Tells it from another row with the same label. */
  readonly id?: string;
  readonly value: ReactNode;
  /** Before the value: whether it is well. */
  readonly mark?: BlockMark | undefined;
}

/** One finding of a review, as a line. */
export interface BlockFinding {
  readonly id: string;
  readonly title: string;
  /** `index.ts:42`. */
  readonly place: string;
  /** It stands in the way of the change. */
  readonly blocks: boolean;
}

/** Who did it, and for how much; what is not known is left out. */
interface BlockBy {
  readonly model?: ReactNode;
  readonly worker?: ReactNode;
  readonly person?: ReactNode;
  readonly cost?: string | undefined;
}

const BY = ["model", "worker", "person", "cost"] as const;

export interface StageBlockProps {
  /** The stage's identifier: the link is named after it. */
  readonly name: string;
  /** The stage's page. */
  readonly to?: string | undefined;
  /** What came of it: before it whether that is well, or how its pull request stands. */
  readonly lead?: ReactNode;
  readonly mark?: BlockMark | undefined;
  readonly pull?: PullState | undefined;
  /** Under what came of it: what the agent of a stage that runs thought last. */
  readonly quote?: ReactNode;
  readonly facts?: readonly BlockFact[] | undefined;
  /** In the order they are to be read: those that block first. */
  readonly findings?: readonly BlockFinding[] | undefined;
  readonly by?: BlockBy | undefined;
}

const Mark = ({ mark }: { readonly mark: BlockMark }) => (
  <span className="ofs-block-mark" data-mark={mark}>
    <RecordIcon name={mark === "ok" ? "done" : "cross"} />
  </span>
);

/** More than these are the first and the last, and between them what opens the rest. */
const MOST = 4;

const Finding = ({ finding }: { readonly finding: BlockFinding }) => (
  <li className="ofs-block-finding">
    {finding.blocks ? (
      <>
        <Mark mark="fail" />
        <span className="kit-spoken">Blocks: </span>
      </>
    ) : (
      <span className="ofs-block-ring" aria-hidden="true" />
    )}
    <span className="ofs-block-finding-title">{finding.title}</span>{" "}
    {finding.place !== "" && <code>{finding.place}</code>}
  </li>
);

const listed = (findings: readonly BlockFinding[]) =>
  findings.map((finding) => <Finding key={finding.id} finding={finding} />);

function Findings(props: { readonly findings: readonly BlockFinding[] }) {
  const { findings } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <ul className="ofs-block-findings" id={id} aria-label="Findings">
      {findings.length <= MOST ? (
        listed(findings)
      ) : (
        <>
          {listed(findings.slice(0, 1))}
          <li>
            <MoreBetween
              count={findings.length - 2}
              what="findings"
              open={open}
              controls={id}
              onPress={() => setOpen(!open)}
            />
          </li>
          {listed(findings.slice(open ? 1 : -1))}
        </>
      )}
    </ul>
  );
}

/** What does something by itself in the block; a press on any other part of it opens the page. */
const OWN = "a, button, [role=tooltip]";

/** An icon over the link takes the pointer for its words: a press on it is one on the block. */
function openFrom(event: MouseEvent<HTMLElement>) {
  if (event.target instanceof Element && event.target.closest(OWN) === null)
    event.currentTarget
      .querySelector<HTMLAnchorElement>(":scope > .ofs-block-link")
      ?.click();
}

const By = ({ by }: { readonly by: BlockBy }) => {
  const parts = BY.filter((part) => by[part] !== undefined);
  return parts.length === 0 ? null : (
    <p className="ofs-block-by">
      {parts.map((part, at) => (
        <span key={part}>
          {at > 0 && <span aria-hidden="true">· </span>}
          {by[part]}{" "}
        </span>
      ))}
    </p>
  );
};

export function StageBlock(props: StageBlockProps) {
  const { name, to, lead, mark, pull, facts = [], findings = [] } = props;
  const opens = to !== undefined;
  return (
    <div
      className="ofs-block"
      data-opens={opens || undefined}
      onClick={opens ? openFrom : undefined}
    >
      {opens && (
        <a
          className="ofs-block-link"
          href={to}
          aria-label={`Open ${stageName(name)}`}
        />
      )}
      {lead !== undefined && (
        <p className="ofs-block-lead">
          {mark !== undefined && <Mark mark={mark} />}
          {pull !== undefined && <PullSign state={pull} />}
          {lead}
        </p>
      )}
      {props.quote}
      {facts.length > 0 && (
        <dl className="ofs-block-facts">
          {facts.map((fact) => (
            <div key={fact.id ?? fact.label}>
              <dt>{fact.label}</dt>
              <dd>
                {fact.mark !== undefined && <Mark mark={fact.mark} />}
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {findings.length > 0 && <Findings findings={findings} />}
      {props.by !== undefined && <By by={props.by} />}
    </div>
  );
}

/** Under the row of a stage in the list of what happened. */
export const StageBlockRow = (props: StageBlockProps) => (
  <li className="ofs-block-row">
    <StageBlock {...props} />
  </li>
);

/** The model it ran on, with the mark of its agent where that is known. */
export const BlockModel = (props: {
  readonly adapter?: string | undefined;
  readonly model: string;
}) =>
  props.adapter === undefined ? (
    <ModelName id={props.model} />
  ) : (
    <RanOn adapter={props.adapter} model={props.model} />
  );

/**
 * The worker, by its icon alone, which says its name when it is pointed at or has the focus. One on
 * the robot, which many workers may have, keeps its name beside it.
 */
export function BlockWorker(props: {
  readonly id: string;
  readonly look: WorkerLook;
}) {
  const { id, look } = props;
  const name = workerName(id);
  if (isRobot(look))
    return (
      <span className="ofs-block-worker" title={id}>
        <WorkerIcon look={look} size={16} />
        {name}
      </span>
    );
  return (
    <Tooltip text={name} stays>
      <span
        className="ofs-block-worker"
        role="img"
        aria-label={name}
        tabIndex={0}
      >
        <WorkerIcon look={look} size={16} />
      </span>
    </Tooltip>
  );
}

export const BlockPerson = (props: { readonly name: string }) => (
  <span className="ofs-block-person">
    <RecordIcon name="person" />
    {props.name}
  </span>
);

/** The lines put in and taken out, after the count of the files. */
export const BlockSize = (props: {
  readonly added: number;
  readonly removed: number;
}) => (
  <>
    {" "}
    <span className="ofs-block-added">
      +{props.added.toLocaleString("en-US")}
      <span className="kit-spoken"> lines put in</span>
    </span>{" "}
    <span className="ofs-block-fail">
      −{props.removed.toLocaleString("en-US")}
      <span className="kit-spoken"> lines taken away</span>
    </span>
  </>
);

/** Words of a value that say something is wrong. */
export const BlockFail = (props: { readonly children: ReactNode }) => (
  <span className="ofs-block-fail">{props.children}</span>
);
