/**
 * What a record waits for a person to say, in the place where a message is written: the question,
 * what is known about it as rows that open, and at its foot the answers. The head and the foot are
 * always in sight. An opened row makes the box higher, up to a part of the window; then the rows
 * scroll between the two. On a phone the rows are behind one press, so that what the question is
 * about has room over it.
 */
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useDraft } from "./draft.ts";
import { FoldEnd, LineFold } from "./line-fold.tsx";
import { type MatchSteps, Steps } from "./match.tsx";
import "./question.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";

/** A person is asked, the record failed, or it stopped at a checkpoint. */
export type QuestionTone = "ask" | "fail" | "stop";

const ICON = {
  ask: "hand",
  fail: "cross",
  stop: "flag",
} satisfies Record<QuestionTone, RecordIconName>;

/** Brings what a press opened into sight, as far as it has room under the top of the rows. */
function showOpened(area: HTMLElement, pressed: EventTarget) {
  if (!(pressed instanceof Element)) return;
  const row = pressed.closest('.ofs-line-fold[data-open="true"]');
  if (row === null) return;
  const at = row.getBoundingClientRect();
  const { top, bottom } = area.getBoundingClientRect();
  const under = Math.min(at.bottom - bottom, at.top - top);
  if (under > 0) area.scrollTop += under;
}

export function Question(props: {
  /** Its name among the parts of the page. */
  readonly label: string;
  readonly tone: QuestionTone;
  readonly title: ReactNode;
  /** Since when, in a few words: `Waiting 12m`; and the time itself, as the title of that. */
  readonly when?: string | undefined;
  readonly since?: string | undefined;
  /** The way to the other questions that wait. */
  readonly steps?: MatchSteps | undefined;
  /** Another one of them is shown. What was written in this one stays. */
  readonly hidden?: boolean | undefined;
  /**
   * A press brought it here, and what was pressed is gone: it takes the focus when it is shown. One
   * that comes by itself takes none.
   */
  readonly focused?: boolean | undefined;
  /** The rows: what is known about it. */
  readonly children?: ReactNode;
  /** Over the foot: what the server said of an answer it did not take. */
  readonly refused?: ReactNode;
  /** Why it cannot be answered here, or as whom it is. */
  readonly said?: ReactNode;
  readonly note?: ReactNode;
  /** The answers, the main one last. */
  readonly actions: ReactNode;
}) {
  const id = useId();
  const { hidden = false, focused = false } = props;
  const box = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState(false);
  useEffect(() => {
    if (focused && !hidden) box.current?.focus({ preventScroll: true });
  }, [focused, hidden]);
  const press = ({ target }: MouseEvent) =>
    // After the row is drawn open.
    requestAnimationFrame(() => {
      if (area.current !== null) showOpened(area.current, target);
    });
  return (
    <section
      ref={box}
      tabIndex={-1}
      className="ofs-question"
      data-tone={props.tone}
      aria-label={props.label}
      aria-describedby={id}
      hidden={hidden}
    >
      <div className="ofs-question-head">
        <RecordIcon name={ICON[props.tone]} />
        <h2 id={id}>{props.title}</h2>
        {props.steps !== undefined && <Steps steps={props.steps} />}
        {props.when !== undefined && (
          <span className="ofs-question-when" title={props.since}>
            {props.when}
          </span>
        )}
      </div>
      <button
        type="button"
        className="ofs-question-details"
        aria-expanded={details}
        aria-controls={`${id}-rows`}
        onClick={() => setDetails(!details)}
      >
        <RecordIcon name="more" />
        Details
      </button>
      <div
        ref={area}
        id={`${id}-rows`}
        className="ofs-question-rows"
        data-open={details || undefined}
        onClick={press}
      >
        {props.children}
      </div>
      {props.refused !== undefined && (
        <div className="ofs-question-refused">{props.refused}</div>
      )}
      <div className="ofs-question-foot">
        {props.said !== undefined && (
          <div className="ofs-question-said">{props.said}</div>
        )}
        {props.note}
        <div className="ofs-question-answers">{props.actions}</div>
      </div>
    </section>
  );
}

/** One thing that is known: its name, what it is on one line, and all of it once it is open. */
export function QuestionRow(props: {
  readonly label: string;
  /** What it is, in words that are cut at the end of the line. */
  readonly text?: ReactNode;
  /** Before the words, and never cut: marks, a count. */
  readonly marks?: ReactNode;
  /** At the end of the line, in a quieter voice. */
  readonly end?: string | undefined;
  /** All of it. A row without it says all there is on its line. */
  readonly children?: ReactNode;
}) {
  const { label, text, marks, end, children } = props;
  const says = (
    <>
      {marks}
      {text !== undefined && <span className="ofs-question-text">{text}</span>}
      {end !== undefined && <FoldEnd>{end}</FoldEnd>}
    </>
  );
  if (children === undefined || children === false)
    return (
      <div className="ofs-question-row">
        <span>{label}</span>
        {says}
      </div>
    );
  return (
    <LineFold look="fact" title={label} says={says}>
      {children}
    </LineFold>
  );
}

/** Text of a question that is no row: it is read before the answer, so it is not closed. */
export const QuestionWords = (props: { readonly children: ReactNode }) => (
  <div className="ofs-question-words">{props.children}</div>
);

/** Plain words in an opened row, in the lines they were written in. */
export const QuestionText = (props: { readonly text: string }) => (
  <p className="ofs-question-plain">{props.text}</p>
);

/** Things of one kind in an opened row, one under the other. */
export const QuestionList = (props: {
  readonly items: readonly { readonly key: string; readonly text: ReactNode }[];
}) => (
  <ul className="ofs-question-list">
    {props.items.map(({ key, text }) => (
      <li key={key}>{text}</li>
    ))}
  </ul>
);

/** The words that go with an answer: one line, which grows with what is written. */
export function QuestionNote(props: {
  readonly label: string;
  readonly placeholder: string;
  /** Names its draft, as `keep` of a `TextField` does. */
  readonly keep: string;
  readonly value: string;
  readonly onText: (text: string) => void;
}) {
  const draft = useDraft<HTMLTextAreaElement>(props.keep, (event) =>
    props.onText(event.target.value),
  );
  return (
    <textarea
      {...draft}
      className="kit-input ofs-question-note"
      aria-label={props.label}
      placeholder={props.placeholder}
      rows={1}
      value={props.value}
    />
  );
}
