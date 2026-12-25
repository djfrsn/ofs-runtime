/**
 * The acceptance criteria of a task: a card with a row for each, saying whether it is met and
 * opening to what shows it, and a line of what happened that opens to the same card in place.
 */
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import "./criteria.css";
import { AgentText } from "./agent-text.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";

/**
 * What is so of one criterion: a review found it `met` or `unmet`, nothing shows it either way
 * (`unproven`), nothing has judged it yet (`open`), it is `proposed` and not in force, or an answer
 * `removed` it.
 */
export type CriterionMark =
  | "met"
  | "unmet"
  | "unproven"
  | "open"
  | "proposed"
  | "removed";

const MARK_ICON = {
  met: "done",
  unmet: "cross",
  unproven: undefined,
  open: undefined,
  proposed: "clock",
  removed: "cross",
} satisfies Record<CriterionMark, RecordIconName | undefined>;

/** The word of a mark; the row shows it where a person has to look, and else only says it. */
const MARK_WORD = {
  met: "Met",
  unmet: "Not met",
  unproven: "Not proven",
  open: "Not judged yet",
  proposed: "Proposed, not in force",
  removed: "Removed",
} satisfies Record<CriterionMark, string>;

const WORD_SHOWN: readonly CriterionMark[] = ["unmet", "unproven", "removed"];

function Mark({ mark }: { readonly mark: CriterionMark }) {
  const icon = MARK_ICON[mark];
  return icon === undefined ? (
    <span className="ofs-acceptance-ring" />
  ) : (
    <RecordIcon name={icon} />
  );
}

interface CriterionProps {
  /** Its title, for who was told only the id. */
  readonly id: string;
  /** Its first line, as inline text: the name of its row. */
  readonly line: ReactNode;
  /** All of its words: Markdown the page has read. */
  readonly text: ReactNode;
  /** Its first line is all of it. */
  readonly whole: boolean;
  readonly mark: CriterionMark;
  /** What shows it, or what happened to it: quiet. */
  readonly under?: string | undefined;
  /** What a review found, as Markdown the page has read. */
  readonly found?: ReactNode;
  /** The ways to the files and lines that show it, each with a key. */
  readonly places?: readonly ReactElement[] | undefined;
  /** A word that something about its proof needs a look. */
  readonly flag?: string | undefined;
}

/** What an opened row has under its first line. */
function CriterionBody(props: CriterionProps) {
  const { whole, under, found, places = [] } = props;
  return (
    <div className="ofs-acceptance-body">
      {!whole && <AgentText>{props.text}</AgentText>}
      {!whole && found !== undefined && (
        <p className="ofs-acceptance-label">Proof</p>
      )}
      {found !== undefined && <AgentText>{found}</AgentText>}
      {places.length > 0 && (
        <ul className="ofs-acceptance-places" aria-label="Where it is seen">
          {places.map((place) => (
            <li key={place.key}>{place}</li>
          ))}
        </ul>
      )}
      {under !== undefined && <p className="ofs-acceptance-under">{under}</p>}
    </div>
  );
}

/**
 * One criterion. One that was judged is its mark and its first line, and opens to the whole of it
 * and what shows it; what is not met or not proven is open from the start. One nothing has judged
 * has nothing to open: its words stand there whole.
 */
export function CriterionRow(props: CriterionProps) {
  const { id, mark, under, flag } = props;
  const word = MARK_WORD[mark];
  if (mark === "open" || mark === "proposed")
    return (
      <li className="ofs-acceptance-row" data-mark={mark} title={id}>
        <div className="ofs-acceptance-plain">
          <Mark mark={mark} />
          <span className="kit-spoken">{word}: </span>
          <div>
            <AgentText>{props.text}</AgentText>
            {under !== undefined && (
              <p className="ofs-acceptance-under">{under}</p>
            )}
          </div>
        </div>
      </li>
    );
  return (
    <li className="ofs-acceptance-row" data-mark={mark} title={id}>
      <details open={mark === "unmet" || mark === "unproven"}>
        <summary>
          <RecordIcon name="more" />
          <Mark mark={mark} />
          <span className="ofs-acceptance-line">{props.line}</span>
          {flag !== undefined && (
            <span className="ofs-acceptance-flag">{flag}</span>
          )}
          <span
            className={
              WORD_SHOWN.includes(mark) ? "ofs-acceptance-word" : "kit-spoken"
            }
          >
            {word}
          </span>
        </summary>
        <CriterionBody {...props} />
      </details>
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
  /** A link that ends the head. */
  readonly end?: ReactNode;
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
        {props.end}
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
        <RecordIcon name="more" />
        <span className="kit-spoken">: the criteria</span>
      </button>
      <div id={id}>
        <Leaving open={open}>{props.children}</Leaving>
      </div>
    </li>
  );
}
