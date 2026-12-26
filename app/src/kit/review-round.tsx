/**
 * A review among what happened to a task: the line over each round of it, the card of what the
 * reviewer found, which says on one line how it ended, how risky the change is and who reviewed it,
 * and opens to a line for each finding, and the place of what the reviewer was shown.
 */
import { createContext, type ReactNode, useContext } from "react";
import { RanOn } from "./agent-mark.tsx";
import { AgentText } from "./agent-text.tsx";
import { FoldEnd, FoldFail, LineFold } from "./line-fold.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./review-round.css";
import { RiskMark, type ShownRisk } from "./risk-mark.tsx";
import { Tooltip } from "./tooltip.tsx";

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

const sentence = (words: string) =>
  words.slice(0, 1).toUpperCase() + words.slice(1);

/** The line over a round: which it is, and when it began. */
export const RoundLine = (props: {
  readonly text: string;
  readonly when: string;
}) => (
  <li className="ofs-round-line">
    <b>{props.text}</b>
    <span>{props.when}</span>
    <span aria-hidden="true" />
  </li>
);

/** How a review ended, in the colour of that. */
export const ReviewVerdict = (props: {
  /** Its word as the reviewer's output has it: `changes_requested` reads "Changes requested". */
  readonly text: string;
  readonly tone: "ok" | "fail";
}) => (
  <span className="ofs-round-verdict" data-tone={props.tone}>
    {sentence(props.text.replaceAll("_", " "))}
  </span>
);

/** What a review came to, as a card of one line, which opens to what it found. */
export const ReviewCard = (props: {
  readonly verdict?:
    | { readonly text: string; readonly tone: "ok" | "fail" }
    | undefined;
  readonly risk?: ShownRisk | undefined;
  /** Who reviewed: the agent and its model. */
  readonly by?:
    | { readonly adapter: string; readonly model: string }
    | undefined;
  /** How many findings stand in the way, and how many there are with them. */
  readonly blockers: number;
  readonly findings: number;
  /** Open at first. */
  readonly open?: boolean | undefined;
  readonly children: ReactNode;
}) => {
  const { verdict, risk, by, blockers, findings } = props;
  return (
    <li className="ofs-round-card">
      <LineFold
        look="card"
        title="Review"
        open={props.open === true}
        says={
          <>
            {verdict !== undefined && <ReviewVerdict {...verdict} />}
            {risk !== undefined && <RiskMark risk={risk} />}
            {by !== undefined && <RanOn {...by} />}
            <FoldEnd>
              {blockers > 0 && (
                <FoldFail>{plural(blockers, "blocker")}</FoldFail>
              )}
              <span>{plural(findings, "finding")}</span>
            </FoldEnd>
          </>
        }
      >
        {props.children}
      </LineFold>
    </li>
  );
};

/** A review nobody made, and why not. */
export const ReviewSkipped = (props: { readonly why: string }) => (
  <li className="ofs-round-card ofs-round-skipped">
    <b>Review skipped</b>
    <p className="ofs-round-text">{props.why}</p>
  </li>
);

/** A line of the card: what else is known of the review. */
export const ReviewLine = (props: { readonly children: ReactNode }) => (
  <p className="ofs-round-text">{props.children}</p>
);

/** Whether findings that stand in the way are closed at first too. */
const Closed = createContext(false);

/** Findings on a page where every line is closed until it is opened. */
export const FindingsClosed = (props: { readonly children: ReactNode }) => (
  <Closed value>{props.children}</Closed>
);

/** One finding: a line with what it is and where, which opens to all of its words. */
export function ReviewFinding(props: {
  readonly title: string;
  /** The file's own name and the line: `index.ts:42`. */
  readonly place: string;
  /** The file and the line, as text or as the way to them (`file-name.tsx`). */
  readonly at: ReactNode;
  readonly severity: string;
  /** It stands in the way of the change, so it is open from the start (but see `FindingsClosed`). */
  readonly blocks: boolean;
  /** What it stands in the way as, and how grave it is. */
  readonly about?: string | undefined;
  /** What the reviewer wrote beyond the title, as Markdown. */
  readonly text?: ReactNode;
}) {
  const closed = useContext(Closed);
  return (
    <div className="ofs-round-finding">
      <LineFold
        cut
        open={props.blocks && !closed}
        title={props.title}
        lead={
          <span
            className="ofs-round-severity"
            data-blocks={props.blocks || undefined}
          >
            {props.blocks ? "Blocks" : sentence(props.severity)}
          </span>
        }
        says={<code>{props.place}</code>}
      >
        {props.text !== undefined && (
          <div className="ofs-round-words">
            <AgentText>{props.text}</AgentText>
          </div>
        )}
        <p className="ofs-round-at">
          <code>{props.at}</code>
          {props.about !== undefined && <span>{props.about}</span>}
        </p>
      </LineFold>
    </div>
  );
}

/** The criteria the review was held against: each met or not, with the evidence it gave. */
export const ReviewCriteria = (props: {
  readonly text: string;
  readonly rows: readonly {
    readonly id: string;
    readonly met: boolean;
    readonly evidence: ReactNode;
  }[];
}) => (
  <div className="ofs-round-criteria">
    <LineFold title={props.text}>
      <ul>
        {props.rows.map((row) => (
          <li key={row.id} data-met={row.met}>
            <RecordIcon name={row.met ? "check" : "cross"} />
            <code>{row.id}</code>
            <span className="kit-spoken">
              {row.met ? ": met." : ": not met."}
            </span>
            <AgentText>{row.evidence}</AgentText>
          </li>
        ))}
      </ul>
    </LineFold>
  </div>
);

/** The place of what the reviewer was shown, which the control room does not read yet. */
export const ReviewSeen = (props: {
  readonly title: string;
  readonly tabs: readonly string[];
  readonly text: string;
}) => (
  <li className="ofs-round-seen">
    <div className="ofs-round-seen-head">
      <b>{props.title}</b>
      <span className="ofs-round-seen-tabs">
        {props.tabs.map((tab) => (
          <Tooltip key={tab} text="Not built yet">
            <button type="button" aria-disabled="true">
              {tab}
              <span className="kit-spoken">: {props.title}</span>
            </button>
          </Tooltip>
        ))}
      </span>
    </div>
    <p>{props.text}</p>
  </li>
);
