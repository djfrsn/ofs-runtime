/**
 * An autonomy policy as it is written in the factory's file: a card for each part of it, a row for
 * each setting with where it is set, and what a change to it does. It is read, never set, here.
 */
import type { ReactNode } from "react";
import { Off } from "./off.tsx";
import "./policy.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

const NOT_BUILT = "Not built yet";

/** Where a setting is written, or the key that sets it. */
export const PolicySource = (props: { readonly text: string }) => (
  <span className="ofs-policy-source">{props.text}</span>
);

/** One setting: what it is, what it is set to, and at its end where that is written. */
export const PolicyRow = (props: {
  readonly label: string;
  /** The label is an identifier: a fact of the log. */
  readonly mono?: boolean;
  readonly source?: string | undefined;
  readonly children: ReactNode;
}) => (
  <div className="ofs-policy-row">
    <div className="ofs-policy-row-label">
      {props.mono === true ? <code>{props.label}</code> : props.label}
    </div>
    <div className="ofs-policy-row-value">{props.children}</div>
    <div className="ofs-policy-row-end">
      {props.source !== undefined && <PolicySource text={props.source} />}
    </div>
  </div>
);

/** The rows of a card. */
export const PolicyRows = (props: { readonly children: ReactNode }) => (
  <div className="ofs-policy-rows">{props.children}</div>
);

/** A quiet line under a value. */
export const PolicyUnder = (props: { readonly children: ReactNode }) => (
  <p className="ofs-policy-under">{props.children}</p>
);

/** A value with its mark before it. */
export const PolicyMarked = (props: {
  readonly icon: RecordIconName;
  readonly tone?: "policy";
  readonly children: ReactNode;
}) => (
  <span className="ofs-policy-with-icon" data-tone={props.tone}>
    <RecordIcon name={props.icon} />
    <span>{props.children}</span>
  </span>
);

/** Patterns of paths, each in a box of its own. */
export const PolicyPaths = (props: { readonly paths: readonly string[] }) => (
  <ul className="ofs-policy-paths">
    {props.paths.map((path) => (
      <li key={path}>{path}</li>
    ))}
  </ul>
);

/** The first lines of the judge's rubric, as text. */
export const PolicyRubric = (props: { readonly text: string }) => (
  <p className="ofs-policy-rubric">{props.text}</p>
);

/** A way to another page that is not built yet, as the words of a link: drawn, off. */
export const PolicyOffLink = (props: {
  readonly text: string;
  readonly look?: "mono";
}) => (
  <Tooltip text={NOT_BUILT}>
    <button
      type="button"
      className="ofs-policy-off"
      data-look={props.look}
      aria-disabled="true"
    >
      {props.text}
      {props.look === undefined && <RecordIcon name="more" />}
    </button>
  </Tooltip>
);

/** What a change to the policy does to its record, and the ways to change and replay it. */
export const PolicyChange = (props: {
  readonly digest: string;
  /** How long ago it last changed: "12d ago". */
  readonly changed: string;
}) => (
  <div
    role="group"
    className="ofs-policy-change"
    aria-label="Changing the policy"
  >
    <span className="ofs-policy-tile">
      <RecordIcon name="info" />
    </span>
    <div className="ofs-policy-change-words">
      <h2 className="ofs-policy-change-title">Changing the policy</h2>
      <p className="ofs-policy-change-lead">
        Edit factory.yaml or the scorer file. Any change gets a new policy
        digest, voids the record, and drops the mode back to shadow until the
        record is valid again.
      </p>
      <div className="ofs-policy-change-facts">
        <span>
          Digest <code>{props.digest}</code> · changed {props.changed}
        </span>
        <span>
          Terminal: <code data-boxed>ofs autonomy replay</code>
        </span>
      </div>
      <div className="ofs-policy-change-acts">
        <Off text="Open in editor" about="the factory's file" icon="pencil" />
        <Off
          text="Replay over past tasks"
          about="what the policy would have done"
          icon="clock"
        />
        <span>steps 1–2, no model cost</span>
      </div>
    </div>
  </div>
);
