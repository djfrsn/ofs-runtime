/**
 * What an autonomy policy said of a gate. `AssessmentPanel` stands in a gate a person is still
 * asked at (the policy only records), `NoPersonCard` among the stages for a gate the policy kept
 * closed, and `DeliveryCard` for the pull request that followed. Each is in the colours of a
 * policy, so that none can be taken for a person's answer. What they would open is not built yet.
 */
import { type ReactNode, useId, useState } from "react";
import "./assessment.css";
import { Link } from "./link.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

const NOT_BUILT = "Not built yet";

/** What a step or a vote said: nobody is needed, or a person is. */
export type Says = "no-person" | "person";

export interface AssessFact {
  /** The fact or the rule, as the factory's file names it. */
  readonly name: string;
  /** What was found. */
  readonly words: string;
  /** It speaks for going on without a person. */
  readonly holds: boolean;
}

export interface AssessVote {
  readonly name: string;
  readonly says: Says;
  /** How long it took: "4.1s". */
  readonly took: string;
  readonly words: string;
  /** The model, and that it was asked in a conversation of its own. */
  readonly by: string;
}

export interface AssessStep {
  readonly name: string;
  /** How it decides, in a few words. */
  readonly how: string;
  /** `skipped`: an earlier step had already sent the change to a person. */
  readonly state: "pass" | "person" | "skipped";
  readonly facts: readonly AssessFact[];
  /** The count of votes, at the end of the step's line. */
  readonly chip?: { readonly text: string; readonly says: Says } | undefined;
  /** A line under the step's name. */
  readonly note?: string | undefined;
  /** The votes as cards, where the page shows each in full. */
  readonly votes?: readonly AssessVote[] | undefined;
}

const STATE_WORDS = {
  pass: "no person needed",
  person: "sent to a person",
  skipped: "not asked",
} as const;

const STATE_ICONS = { pass: "check", person: "hand", skipped: "more" } as const;

const Chip = (props: { readonly text: string; readonly says: Says }) => (
  <span className="ofs-assess-chip" data-says={props.says}>
    {props.text}
  </span>
);

/** The steps of an assessment in their order, each with what it read. */
export const AssessmentSteps = (props: {
  readonly steps: readonly AssessStep[];
}) => (
  <ol className="ofs-assess-steps">
    {props.steps.map((step, at) => (
      <li
        key={step.name}
        className="ofs-assess-step"
        data-votes={step.votes === undefined ? undefined : true}
      >
        <span className="ofs-assess-mark" data-state={step.state}>
          <RecordIcon name={STATE_ICONS[step.state]} />
        </span>
        <div className="ofs-assess-step-body">
          <div className="ofs-assess-step-head">
            <span className="ofs-assess-step-no">Step {at + 1}</span>
            <h4 className="ofs-assess-step-name">{step.name}</h4>
            <span className="kit-spoken">: {STATE_WORDS[step.state]}</span>
            <span>{step.how}</span>
            {step.chip !== undefined && (
              <span className="ofs-assess-step-chip">
                <Chip {...step.chip} />
              </span>
            )}
          </div>
          {step.note !== undefined && <div>{step.note}</div>}
          {step.facts.length > 0 && (
            <ul className="ofs-assess-facts">
              {step.facts.map((fact) => (
                <li
                  key={fact.name}
                  className="ofs-assess-fact"
                  data-holds={fact.holds}
                >
                  <RecordIcon name={fact.holds ? "check" : "hand"} />
                  <code>{fact.name}</code>
                  <span className="kit-spoken">
                    {fact.holds ? ": holds" : ": asks for a person"}
                  </span>
                  <span className="ofs-assess-fact-words" title={fact.words}>
                    {fact.words}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {step.votes !== undefined && step.votes.length > 0 && (
            <ul className="ofs-assess-votes">
              {step.votes.map((vote) => (
                <li key={vote.name} className="ofs-assess-vote">
                  <div className="ofs-assess-vote-head">
                    <span className="ofs-assess-vote-name">{vote.name}</span>
                    <Chip text={vote.says} says={vote.says} />
                    <span className="ofs-assess-vote-took">{vote.took}</span>
                  </div>
                  <p className="ofs-assess-vote-words">{vote.words}</p>
                  <div className="ofs-assess-vote-by">{vote.by}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </li>
    ))}
  </ol>
);

/** A policy that only records: what it would have done at this gate, over the gate's own form. */
export function AssessmentPanel(props: {
  /** The scorer that judges. */
  readonly scorer: string;
  readonly gate: string;
  readonly says: Says;
  /** One sentence under the verdict. */
  readonly note: string;
  readonly steps: readonly AssessStep[];
  /** Answers under this policy so far, and how many it needs before it may keep a gate closed. */
  readonly labelled: number;
  readonly needed: number;
  /** The share of misses it may have, in percent. */
  readonly missLimit: number;
  /** For the workbench: the reason shown from the start. */
  readonly firstOpen?: boolean;
}) {
  const [open, setOpen] = useState(props.firstOpen === true);
  const id = useId();
  return (
    <section className="ofs-assess" aria-labelledby={`${id}-title`}>
      <div className="ofs-assess-head">
        <span className="ofs-assess-tile">
          <RecordIcon name="security" />
        </span>
        <h3 id={`${id}-title`} className="ofs-assess-title">
          Autonomy assessment
        </h3>
        <span>shadow mode · records only</span>
        <Tooltip text={NOT_BUILT}>
          <button
            type="button"
            className="ofs-assess-scorer"
            aria-disabled="true"
          >
            {props.scorer}
            <RecordIcon name="outside" />
          </button>
        </Tooltip>
      </div>
      <div className="ofs-assess-body">
        <div className="ofs-assess-verdict">
          <span className="ofs-assess-verdict-mark" data-says={props.says}>
            <RecordIcon name={props.says === "person" ? "hand" : "check"} />
          </span>
          <div className="ofs-assess-verdict-words">
            <p className="ofs-assess-verdict-title">
              {props.says === "person"
                ? "Would have asked you"
                : "Would not have asked you"}
            </p>
            <p className="ofs-assess-verdict-note">{props.note}</p>
          </div>
        </div>
        <AssessmentSteps steps={props.steps} />
        <button
          type="button"
          className="ofs-assess-why"
          aria-expanded={open}
          aria-controls={`${id}-why`}
          onClick={() => setOpen(!open)}
        >
          <RecordIcon name="info" />
          Why is a person still asked?
        </button>
        {open && (
          <div id={`${id}-why`} className="ofs-assess-why-words">
            <p>
              This gate's policy runs in <b>shadow mode</b>: it records what it
              would have done, and the gate opens as before. It can keep{" "}
              <code>{props.gate}</code> closed only in enforce mode, and only
              while its record is valid: {props.needed} labelled answers under
              the current policy, with misses at or below {props.missLimit}%.
            </p>
            <p>
              Your answer below is the label. If you ship, the policy was right.
              If you ask for rework, its "no-person" counts as a <b>miss</b>.
            </p>
          </div>
        )}
        <p className="ofs-assess-count">
          <RecordIcon name="pin" />
          <span>
            Your answer here labels the policy:{" "}
            <b>
              {props.labelled} of {props.needed}
            </b>{" "}
            needed before enforce can unlock.
          </span>
        </p>
      </div>
    </section>
  );
}

/** A control of the design that the control room cannot work yet: drawn, off, and it says so. */
const OffLine = (props: {
  readonly icon?: "flag";
  readonly text: string;
  readonly after?: "outside";
}) => (
  <Tooltip text={NOT_BUILT}>
    <button
      type="button"
      className="ofs-noperson-off"
      data-icon={props.icon}
      aria-disabled="true"
    >
      {props.icon !== undefined && <RecordIcon name={props.icon} />}
      {props.text}
      {props.after !== undefined && <RecordIcon name={props.after} />}
    </button>
  </Tooltip>
);

/** A gate the policy kept closed, among the stages (`StageList`); it opens to say why. */
export function NoPersonCard(props: {
  readonly gate: string;
  readonly scorer: string;
  /** How the judge voted: "3 of 3 votes". */
  readonly votes: string;
  /** How long ago: "6m ago". */
  readonly ago: string;
  /** The policy's record when it decided. */
  readonly labelled: number;
  readonly misses: number;
  readonly digest: string;
  readonly steps: readonly AssessStep[];
  readonly firstOpen?: boolean;
}) {
  const [open, setOpen] = useState(props.firstOpen === true);
  const id = useId();
  return (
    <li className="ofs-noperson">
      <section aria-label={`Gate ${props.gate}: no person asked`}>
        <button
          type="button"
          className="ofs-noperson-head"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen(!open)}
        >
          <span className="ofs-noperson-tile">
            <RecordIcon name="security" />
          </span>
          <span className="ofs-noperson-title">No person asked</span>
          <span className="ofs-noperson-gate">{props.gate}</span>
          <span>
            Policy <code>{props.scorer}</code> · {props.votes} · enforce
          </span>
          <span className="ofs-noperson-when">
            kept closed {props.ago}
            <RecordIcon name={open ? "fold" : "unfold"} />
          </span>
        </button>
        {open && (
          <div id={`${id}-body`} className="ofs-noperson-body">
            <p className="ofs-noperson-words">
              The gate stayed closed because all three steps agreed and the
              policy's record is valid: <b>{props.labelled}</b> labelled answers
              under digest <code>{props.digest}</code>, <b>{props.misses}</b>{" "}
              {props.misses === 1 ? "miss" : "misses"}. Nothing in the log reads
              as a person's answer.
            </p>
            <AssessmentSteps steps={props.steps} />
            <div className="ofs-noperson-foot">
              <OffLine text="Open the policy record" after="outside" />
              <OffLine icon="flag" text="Disagree? Label this task" />
            </div>
          </div>
        )}
      </section>
    </li>
  );
}

/** The pull request of a task nobody was asked about, and whether the forge merges it by itself. */
export const DeliveryCard = (props: {
  readonly number: number;
  readonly head: string;
  readonly base: string;
  /** Its page on the forge, where the task's record has one. */
  readonly url?: string | undefined;
  /** What its description says of the policy. */
  readonly says: ReactNode;
  /** Whether the forge's own auto-merge was set, and its required checks: "3 of 4". */
  readonly autoMerge: boolean;
  readonly checks?: string | undefined;
}) => (
  <li className="ofs-delivered">
    <div className="ofs-delivered-head">
      <span className="ofs-delivered-tile">
        <RecordIcon name="trigger" />
      </span>
      <span className="ofs-delivered-title">#{props.number} opened</span>
      <span className="ofs-delivered-branches">
        {props.head} → {props.base}
      </span>
      {props.url !== undefined && (
        <span className="ofs-delivered-out">
          <Link
            small
            text="Open on GitHub"
            to={{ kind: "outside", url: props.url }}
          />
        </span>
      )}
    </div>
    <p className="ofs-delivered-says">
      <RecordIcon name="info" />
      <span>{props.says}</span>
    </p>
    <div className="ofs-delivered-merge">
      <span className="ofs-delivered-dot" data-on={props.autoMerge} />
      <span className="ofs-delivered-merge-name">
        Auto-merge {props.autoMerge ? "on" : "off"}
      </span>
      <span className="ofs-delivered-merge-words">
        {props.autoMerge
          ? "merges when required checks pass"
          : "a person merges it on the forge"}
      </span>
      {props.autoMerge && <span>(factory opted in)</span>}
      {props.checks !== undefined && (
        <span className="ofs-delivered-checks">
          checks {props.checks} passed
        </span>
      )}
    </div>
    <p className="ofs-delivered-note">
      The runtime never merges. GitHub merges once branch protection is
      satisfied.
    </p>
  </li>
);
