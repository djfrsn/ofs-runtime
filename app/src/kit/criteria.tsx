/**
 * The acceptance criteria of a task: a card with a row for each, saying whether it is met and by
 * what, and a line of what happened that opens to the same card in place.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import "./criteria.css";
import { AgentText } from "./agent-text.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";

/**
 * What is so of one criterion: a review found it `met` or `unmet`, nothing has judged it yet
 * (`open`), it is `proposed` and not in force, or an answer `removed` it.
 */
export type CriterionMark = "met" | "unmet" | "open" | "proposed" | "removed";

const MARK_ICON = {
  met: "done",
  unmet: "cross",
  open: undefined,
  proposed: "clock",
  removed: "cross",
} satisfies Record<CriterionMark, RecordIconName | undefined>;

const MARK_WORD = {
  met: "met",
  unmet: "not met",
  open: "not judged yet",
  proposed: "proposed, not in force",
  removed: "removed",
} satisfies Record<CriterionMark, string>;

/** One criterion: its mark, its id and words, and under them what is known of it. */
export function CriterionRow(props: {
  readonly id: string;
  /** Its words: Markdown the page has read. */
  readonly text: ReactNode;
  readonly mark: CriterionMark;
  /** What shows it, or what happened to it: quiet, and Markdown where an agent wrote it. */
  readonly under?: string | undefined;
  /** What a review said of it: the words before, and the Markdown it wrote. */
  readonly said?:
    | { readonly words: string; readonly text: ReactNode }
    | undefined;
  /** A word that something about its proof needs a look. */
  readonly flag?: string | undefined;
  /** A link at the end of its first line. */
  readonly end?: ReactNode;
}) {
  const { mark, under, said, flag } = props;
  const icon = MARK_ICON[mark];
  return (
    <li className="ofs-acceptance-row" data-mark={mark}>
      {icon === undefined ? (
        <span className="ofs-acceptance-open-mark" />
      ) : (
        <RecordIcon name={icon} />
      )}
      <div className="ofs-acceptance-text">
        <code className="ofs-acceptance-id">{props.id}</code>
        <AgentText>{props.text}</AgentText>
        <span className="kit-spoken">: {MARK_WORD[mark]}</span>
      </div>
      <span className="ofs-acceptance-end">{props.end}</span>
      {(under ?? said ?? flag) !== undefined && (
        <div className="ofs-acceptance-under">
          {said !== undefined && (
            <div className="ofs-acceptance-said">
              {said.words} <AgentText>{said.text}</AgentText>
            </div>
          )}
          {under}
          {flag !== undefined && (
            <span className="ofs-acceptance-flag">{flag}</span>
          )}
        </div>
      )}
    </li>
  );
}

/** The criteria of a task as one card. With no row it says `none` in their place. */
export function CriteriaCard(props: {
  readonly title?: string;
  /** How many are met, right after the title, in the colour of what that means. */
  readonly tally?: string | undefined;
  readonly tone?: "ok" | "fail" | "wait" | undefined;
  /** Where the list is from, at the end of the head; cut when it is long. */
  readonly source?: string | undefined;
  /** What stands in place of the rows of a task that has none. */
  readonly none?: string | undefined;
  /** The depth of its heading in the page. */
  readonly level?: 2 | 3 | 4 | undefined;
  readonly children?: ReactNode;
}) {
  const { title = "Acceptance criteria", tally, source, none } = props;
  const Heading = `h${props.level ?? 3}` as const;
  return (
    <div className="ofs-acceptance">
      <div className="ofs-acceptance-head">
        <Heading className="ofs-acceptance-title">{title}</Heading>
        {tally !== undefined && (
          <span className="ofs-acceptance-tally" data-tone={props.tone}>
            {tally}
          </span>
        )}
        {source !== undefined && (
          <span className="ofs-acceptance-source" title={source}>
            {source}
          </span>
        )}
      </div>
      {none === undefined ? (
        <ul className="ofs-acceptance-rows">{props.children}</ul>
      ) : (
        <p className="ofs-acceptance-none">{none}</p>
      )}
    </div>
  );
}

/** What is under an opened line, while it closes: it leaves, and is then gone. */
function Leaving(props: {
  readonly open: boolean;
  readonly children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const [was, setWas] = useState(props.open);
  const body = useRef<HTMLDivElement>(null);
  if (was !== props.open) {
    setWas(props.open);
    setLeaving(!props.open);
  }
  // Where nothing moves (reduced motion, no stylesheet) there is no end of a movement to wait for.
  useEffect(() => {
    if (!leaving || body.current === null) return;
    const { animationName, animationDuration } = getComputedStyle(body.current);
    if (animationName === "none" || Number.parseFloat(animationDuration) === 0)
      setLeaving(false);
  }, [leaving]);
  if (!props.open && !leaving) return null;
  return (
    <div
      ref={body}
      className="ofs-acceptance-opened"
      data-leaving={leaving || undefined}
      onAnimationEnd={() => setLeaving(false)}
    >
      {props.children}
    </div>
  );
}

/**
 * A line of what happened that opens to the criteria in place: under the stage that proposed them,
 * under the gate that approved or changed them, or where the task began with them.
 */
export function CriteriaOpener(props: {
  readonly text: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: ReactNode;
}) {
  const id = useId();
  const { open } = props;
  return (
    <li className="ofs-acceptance-opener">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => props.onOpenChange(!open)}
      >
        <RecordIcon name="check" />
        {props.text}
        <RecordIcon name="unfold" />
        <span className="kit-spoken">: the criteria</span>
      </button>
      <div id={id}>
        <Leaving open={open}>{props.children}</Leaving>
      </div>
    </li>
  );
}
