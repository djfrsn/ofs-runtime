/**
 * A question over a record: something elsewhere is very like its work, and a person says whether it
 * is the same (`MatchCheck`). Under the question stands what it is about, how much is alike
 * (`MatchShare`), and what is not (`match-lines.tsx`). It says what was compared; it never says
 * that the two are the same, which nobody knows until a person does.
 */
import { type ReactNode, useId } from "react";
import { IconButton } from "./button.tsx";
import { ShareBar } from "./progress.tsx";
import { RecordIcon } from "./record-icon.tsx";
import "./match.css";

/** One of several questions, and the way to the ones beside it. */
export interface MatchSteps {
  /** From 1. */
  readonly at: number;
  readonly of: number;
  readonly before: () => void;
  readonly after: () => void;
}

/** Which of several it is, and the ways to the ones beside it. */
export const Steps = ({ steps }: { readonly steps: MatchSteps }) => (
  <span className="ofs-match-steps" role="group" aria-label="One by one">
    <span>
      {steps.at} of {steps.of}
    </span>
    <IconButton
      label="The one before"
      icon={<RecordIcon name="back" />}
      onClick={steps.before}
    />
    <IconButton
      label="The next one"
      icon={<RecordIcon name="more" />}
      onClick={steps.after}
    />
  </span>
);

export function MatchCheck(props: {
  readonly title: string;
  /** Where else the question stands, beside its title. */
  readonly mark?: ReactNode;
  readonly steps?: MatchSteps | undefined;
  readonly text: string;
  /** The answers. */
  readonly actions: ReactNode;
  readonly children: ReactNode;
  /** What each answer does. */
  readonly foot: ReactNode;
}) {
  const { title, mark, steps, text, actions, children, foot } = props;
  const id = useId();
  return (
    <section className="ofs-match" aria-labelledby={id}>
      <span className="ofs-match-tile">
        <RecordIcon name="done" />
      </span>
      <div className="ofs-match-head">
        <div className="ofs-match-words">
          <div className="ofs-match-line">
            <h2 id={id}>{title}</h2>
            {mark}
            {steps !== undefined && <Steps steps={steps} />}
          </div>
          <p>{text}</p>
        </div>
        <div className="ofs-match-acts">{actions}</div>
      </div>
      <div className="ofs-match-body">
        {children}
        <div className="ofs-match-foot">{foot}</div>
      </div>
    </section>
  );
}

/** What it is compared with: where it is, its short id and its title, and what else is known of it. */
export const MatchWith = (props: {
  readonly where: ReactNode;
  readonly code: string;
  readonly title: string;
  readonly about: string;
  /** The way to it. */
  readonly action?: ReactNode;
}) => (
  <div className="ofs-match-with">
    <span className="ofs-match-with-tile">
      <RecordIcon name="trigger" />
    </span>
    <div className="ofs-match-with-words">
      <span>{props.where}</span>
      <b>
        <code>{props.code}</code> {props.title}
      </b>
      <span>{props.about}</span>
    </div>
    {props.action}
  </div>
);

/** How much of the work is there: in words, in figures, and as a bar. */
export const MatchShare = (props: {
  readonly text: string;
  readonly said: string;
  readonly share: number;
}) => (
  <div className="ofs-match-share">
    <h3>{props.text}</h3>
    <span>{props.said}</span>
    <ShareBar share={props.share} />
  </div>
);

/** The same question alone on a narrow page: what it is about first, and the answers at its foot. */
export function MatchAlone(props: {
  readonly marks: ReactNode;
  readonly steps?: MatchSteps | undefined;
  readonly title: string;
  readonly text: ReactNode;
  /** What it is compared with, and how much of it is there: one card. */
  readonly about: ReactNode;
  readonly share: ReactNode;
  readonly children: ReactNode;
  /** What the server said of an answer it did not take: over the answers, so it is seen. */
  readonly refused: ReactNode;
  /** The way past it, to the record. */
  readonly past: { readonly text: string; readonly go: () => void };
  readonly foot: ReactNode;
  readonly actions: ReactNode;
}) {
  const { marks, steps, title, text, past } = props;
  const id = useId();
  return (
    <section className="ofs-match-alone" aria-labelledby={id}>
      <div className="ofs-match-line">
        {marks}
        {steps !== undefined && <Steps steps={steps} />}
      </div>
      <h1 id={id}>{title}</h1>
      <p>{text}</p>
      <h2 className="kit-spoken">What was found</h2>
      <div className="ofs-match-alone-parts">
        <div className="ofs-match-alone-card">
          {props.about}
          {props.share}
        </div>
        {props.children}
      </div>
      <div className="ofs-match-foot">{props.foot}</div>
      <button type="button" className="ofs-match-past" onClick={past.go}>
        {past.text}
        <RecordIcon name="more" />
      </button>
      <div className="ofs-match-bar">
        {props.refused}
        {props.actions}
      </div>
    </section>
  );
}

/** That it was answered, alone on a narrow page, and the ways on from there. */
export const MatchDone = (props: {
  readonly title: string;
  readonly good: boolean;
  readonly children: ReactNode;
  /** What else waits. */
  readonly more?: string | undefined;
  readonly actions: ReactNode;
}) => (
  <section className="ofs-match-done" aria-label={props.title}>
    <div role="status">
      <span className="ofs-match-done-tile" data-good={props.good}>
        <RecordIcon name={props.good ? "check" : "minus"} />
      </span>
      <h1>{props.title}</h1>
      <p>{props.children}</p>
      {props.more !== undefined && <small>{props.more}</small>}
    </div>
    <div className="ofs-match-bar">{props.actions}</div>
  </section>
);

/** What became of the question, as a line among the rows of what happened (`StageList`). */
export const MatchRow = (props: {
  readonly good: boolean;
  readonly children: ReactNode;
  readonly when: string;
  /** The whole time, for the title of `when`. */
  readonly at: string;
  /** The words that were left with it. */
  readonly note?: string | undefined;
}) => (
  <li className="ofs-match-row" data-good={props.good}>
    <span className="ofs-match-row-tile">
      <RecordIcon name={props.good ? "done" : "minus"} />
    </span>
    <span>
      {props.children}
      {props.note !== undefined && `: ${props.note}`}{" "}
      <time title={props.at}>{props.when}</time>
    </span>
  </li>
);

/** A record whose question waits elsewhere, with the line that says so over it. */
export const MatchPassed = (props: { readonly children: ReactNode }) => (
  <div className="ofs-match-passed">{props.children}</div>
);

/** That one or more of them wait, in a line over a record. */
export const MatchMore = (props: {
  readonly text: string;
  /** The one way on from it. */
  readonly action: ReactNode;
}) => (
  <div className="ofs-match-more">
    <span>{props.text}</span>
    {props.action}
  </div>
);
