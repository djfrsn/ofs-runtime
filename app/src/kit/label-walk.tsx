/**
 * The parts of a label walk, as the design's board has it: how far the person is, one sample with
 * what the judge was shown, and beside it the question with the labels to choose among, each by a
 * key. What the judge said stands in the question's card only once the person has answered.
 */
import { type ReactNode, useEffect, useId } from "react";
import { Icon } from "./icon.tsx";
import "./label-walk.css";

/** How far the walk is, and the state the scorer is in. */
export function WalkMeter(props: {
  readonly done: number;
  readonly total: number;
  /** What the scorer is while it is labelled: `validating`, `validated`. */
  readonly state: string;
  /** More of how far, beside the bar. */
  readonly children?: ReactNode;
}) {
  const { done, total, state } = props;
  const id = useId();
  return (
    <div className="ofs-walk-meter">
      <div className="ofs-walk-meter-bar">
        <span id={id}>{`${done} of ${total} labelled`}</span>
        <span className="ofs-walk-meter-state">
          <Icon name="clock" size="small" />
          {state}
        </span>
        <progress
          className="ofs-walk-meter-track"
          aria-labelledby={id}
          max={Math.max(total, 1)}
          value={Math.min(done, total)}
        />
      </div>
      {props.children !== undefined && <span>{props.children}</span>}
    </div>
  );
}

/** The sample beside the question. */
export const Walk = (props: {
  readonly side: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="ofs-walk">
    <div className="ofs-walk-main">{props.children}</div>
    <div className="ofs-walk-side">{props.side}</div>
  </div>
);

export interface WalkCheck {
  readonly name: string;
  readonly command: string;
  readonly passed: boolean;
}

/** One sample: which it is, the task's request, its checks, and all the judge was shown. */
export function WalkSample(props: {
  /** `Task 15 of 20`. */
  readonly title: string;
  readonly request: string;
  readonly checks: readonly WalkCheck[];
  /** What the judge read, as it was written for the judge: shown as text, never as markup. */
  readonly evidence: string;
}) {
  const id = useId();
  return (
    <div className="kit-box ofs-walk-card" role="group" aria-labelledby={id}>
      <div className="ofs-walk-head">
        <h2 id={id} className="ofs-walk-title">
          {props.title}
        </h2>
        <span className="ofs-walk-note">What the judge was shown</span>
      </div>
      <p className="ofs-walk-request">{props.request}</p>
      {props.checks.length > 0 && (
        <>
          <h3 className="ofs-walk-part">Checks</h3>
          <ul className="ofs-walk-checks">
            {props.checks.map((check) => (
              <li
                key={`${check.name} ${check.command}`}
                className="ofs-walk-check"
                data-passed={check.passed}
              >
                <Icon name={check.passed ? "check" : "close"} size="small" />
                <code title={check.command}>{check.command}</code>
                {check.passed ? "passed" : "failed"}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="ofs-walk-part">Everything the judge read</h3>
      {/* What scrolls is reached by keyboard. */}
      <pre className="ofs-walk-evidence" tabIndex={0}>
        {props.evidence}
      </pre>
    </div>
  );
}

export interface WalkOption {
  readonly value: string;
  readonly label: string;
  /** What the label means, as the scorer's file says it. */
  readonly detail?: string | undefined;
}

/** The most labels a key chooses: the digits 1 to 9. */
const MOST_KEYS = 9;

/** Whether a key press belongs to something the reader is writing in or choosing from. */
const elsewhere = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * The question and the labels that answer it. A digit chooses the label it stands before, from
 * anywhere on the page, while `onChoose` is given; without it the labels are shown and not chosen
 * (the answer is in, or the page may not label).
 */
export function WalkQuestion(props: {
  readonly question: string;
  readonly options: readonly WalkOption[];
  /** The label the person chose; null before. */
  readonly chosen: string | null;
  readonly onChoose?: ((value: string) => void) | undefined;
  /** Under the labels: the note and Skip before the answer, the judge's verdict after. */
  readonly children: ReactNode;
}) {
  const { question, options, chosen, onChoose } = props;
  const id = useId();
  useEffect(() => {
    if (onChoose === undefined) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (elsewhere(event.target)) return;
      const option = /^[1-9]$/.test(event.key)
        ? options[Number(event.key) - 1]
        : undefined;
      if (option === undefined) return;
      event.preventDefault();
      onChoose(option.value);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onChoose, options]);
  return (
    <div className="kit-box ofs-walk-card" role="group" aria-labelledby={id}>
      <h2 id={id} className="ofs-walk-title">
        {question}
      </h2>
      <div
        className="ofs-walk-options"
        role="radiogroup"
        aria-label="Your label"
      >
        {options.map((option, at) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            className="ofs-walk-option"
            aria-checked={chosen === option.value}
            disabled={onChoose === undefined}
            onClick={() => onChoose?.(option.value)}
          >
            {at < MOST_KEYS && (
              <span className="ofs-walk-key" aria-hidden="true">
                {at + 1}
              </span>
            )}
            <span className="ofs-walk-option-words">
              {option.label}
              {option.detail !== undefined && (
                <span className="ofs-walk-option-detail">{option.detail}</span>
              )}
            </span>
          </button>
        ))}
      </div>
      {props.children}
    </div>
  );
}

/** Before the answer: why the verdict is not shown yet. */
export const WalkLocked = (props: { readonly text: string }) => (
  <p className="ofs-walk-locked">
    <Icon name="lock" size="small" />
    <span>{props.text}</span>
  </p>
);

/** Under the labels before the answer: what else can be done, and which keys answer. */
export const WalkFoot = (props: {
  readonly action: ReactNode;
  readonly hint: string;
}) => (
  <div className="ofs-walk-foot">
    {props.action}
    <span>{props.hint}</span>
  </div>
);

/** After the answer: what the judge said of the same sample, and the way on. */
export const WalkSaid = (props: {
  readonly label: string;
  /** `score 0.38`. */
  readonly score: string;
  readonly agrees: boolean;
  readonly reason: string;
  /** How the label was saved, under the verdict. */
  readonly saved: string;
  /** The way on: the next sample, the task. */
  readonly children: ReactNode;
}) => (
  <>
    <div className="ofs-walk-said" role="status">
      <div className="ofs-walk-said-over">The judge said</div>
      <div className="ofs-walk-said-line">
        {props.label}
        <span className="ofs-walk-said-score">{props.score}</span>
        <span className="ofs-walk-said-chip">
          {props.agrees ? "You agree" : "You disagree"}
        </span>
      </div>
      <p className="ofs-walk-said-reason">{props.reason}</p>
      <div className="ofs-walk-said-next">{props.children}</div>
    </div>
    <p className="ofs-walk-saved">{props.saved}</p>
  </>
);
