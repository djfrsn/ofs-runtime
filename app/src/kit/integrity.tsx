/**
 * The card that says whether a task's tables are what its log says: a tile, the answer with its
 * pill, what was compared, the way to ask again, and a line that opens to what the comparison found.
 */
import type { ReactNode } from "react";
import "./integrity.css";
import { ProofPill, type ProofTone } from "./proofs.tsx";
import { RecordIcon } from "./record-icon.tsx";

/**
 * Whether the task's tables are what its log says: a tile in the colour of the answer, the answer
 * with its pill, what was compared, and the button that compares again. `children` is its foot.
 */
export const IntegrityCard = (props: {
  readonly tone: ProofTone;
  readonly title: string;
  readonly pill?: string | undefined;
  readonly text: string;
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-integrity" data-tone={props.tone}>
    <div className="ofs-integrity-head">
      <span className="ofs-integrity-tile">
        <RecordIcon name={props.tone === "fail" ? "warning" : "security"} />
      </span>
      <div>
        <p className="ofs-integrity-title">
          <b>{props.title}</b>
          {props.pill !== undefined && (
            <ProofPill tone={props.tone} text={props.pill} />
          )}
        </p>
        <p className="ofs-integrity-text">{props.text}</p>
      </div>
      {props.action}
    </div>
    {props.children}
  </div>
);

/** The last comparison as a line that opens to what it found, and the command that does the same. */
export const IntegrityFoot = (props: {
  readonly label: string;
  readonly count: string;
  readonly command: string;
  readonly children: ReactNode;
}) => (
  <details className="ofs-integrity-foot">
    <summary>
      <RecordIcon name="more" />
      <span>
        {props.label} <b>{props.count}</b>
      </span>
      <code>{props.command}</code>
    </summary>
    <div>{props.children}</div>
  </details>
);

/** One difference the comparison found: its kind, and what differs. */
export const IntegrityDifference = (props: {
  readonly kind: string;
  readonly text: string;
}) => (
  <li>
    <code>{props.kind}</code>
    {props.text}
  </li>
);
