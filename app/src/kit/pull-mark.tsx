/**
 * A pull request wherever it is named: a mark whose shape and colour say how it stands, with its
 * number, and beside it its checks as a ring and a count. Each says more in a card while it is
 * pointed at or has the keyboard's focus. A finger opens the pull request, or the list of checks.
 */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useId,
  useRef,
  useState,
} from "react";
import { numberText } from "./format.ts";
import { addressOf } from "./place.ts";
import "./pull-mark.css";
import { RecordIcon } from "./record-icon.tsx";

/** How it stands, in the words of the card. */
const STATES = {
  draft: "Draft",
  open: "Open",
  running: "Checks running",
  failed: "Checks failed",
  ready: "Ready to merge",
  merged: "Merged",
  closed: "Closed",
};

export type PullState = keyof typeof STATES;

/** How a check stands, the worst first. A `none` ended without a verdict, or was not to run. */
const LOOKS = ["fail", "run", "none", "wait", "ok"] as const;

export type CheckLook = (typeof LOOKS)[number];

export interface ShownCheck {
  /** What tells it from the others of the list, which may have its name. */
  readonly id: string;
  readonly name: string;
  readonly look: CheckLook;
  /** How it stands, in a word: `Passed`. */
  readonly word: string;
  /** How long it took, or has taken; empty where nothing says. */
  readonly time: string;
  /** It was not to run: it is listed, and not counted. */
  readonly skipped?: boolean;
}

export interface ShownChecks {
  readonly list: readonly ShownCheck[];
  /** How many more there are, of which nothing is known. */
  readonly unread?: number | undefined;
}

/** What a page knows of a pull request. What it does not know is left out of the card. */
export interface ShownPull {
  readonly number: number;
  readonly state: PullState;
  /** Its address on the forge. */
  readonly url?: string | undefined;
  readonly title?: string | undefined;
  /** Its branch, and the one it is to go into. */
  readonly head?: string | undefined;
  readonly base?: string | undefined;
  readonly size?:
    | {
        readonly added: number;
        readonly removed: number;
        readonly files: number;
      }
    | undefined;
  readonly checks?: ShownChecks | undefined;
  /** How old this is, where it may stand otherwise by now: `As of 3h ago`. */
  readonly age?: string | undefined;
}

/** The two ends of a pull request, on a grid of 24; each state joins them in its own way. */
const ENDS =
  "M3.2 6a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0M15.2 18a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0";
const STEM = "M6 8.8V21";
const JOINED = `${ENDS}${STEM}M12.5 6H16a2 2 0 0 1 2 2v7.2`;

const PATHS = {
  draft: `${ENDS}${STEM}M18 5v1M18 10.5v1`,
  open: JOINED,
  running: JOINED,
  failed: JOINED,
  ready: JOINED,
  merged: `${ENDS}${STEM}M6 9a9 9 0 0 0 9.2 9`,
  closed: `${ENDS}${STEM}M15 3l6 6M21 3l-6 6M18 12v3.2`,
} satisfies Record<PullState, string>;

/** What the states of one shape are told apart by, at its corner. */
const SIGNS = {
  draft: null,
  open: null,
  running: <span className="ofs-pull-mark-live kit-live" data-state="run" />,
  failed: <RecordIcon name="cross" />,
  ready: <RecordIcon name="check" />,
  merged: null,
  closed: null,
} satisfies Record<PullState, ReactNode>;

/** The mark alone, on a line that says in words how it stands. */
export const PullSign = ({ state }: { readonly state: PullState }) => (
  <span className="ofs-pull-mark-sign" data-state={state} aria-hidden="true">
    <svg className="kit-icon" viewBox="0 0 24 24">
      <path d={PATHS[state]} />
    </svg>
    {SIGNS[state] !== null && (
      <span className="ofs-pull-mark-corner">{SIGNS[state]}</span>
    )}
  </span>
);

/** The way around the ring, and the most of it that is left free between two checks. */
const AROUND = 2 * Math.PI * 6;
const MOST_FREE = 1.6;

/** A part of the ring for each check, those that stand alike beside each other. */
function Ring({ looks }: { readonly looks: readonly CheckLook[] }) {
  const part = AROUND / looks.length;
  const free = looks.length === 1 ? 0 : Math.min(MOST_FREE, part / 5);
  const order: readonly CheckLook[] = ["ok", "fail", "run", "none", "wait"];
  const parts = order
    .flatMap((look) => looks.filter((one) => one === look))
    .map((look, at) => ({ look, turn: (360 * at) / looks.length - 90 }));
  return (
    <svg className="ofs-pull-ring" viewBox="0 0 16 16" aria-hidden="true">
      {parts.map(({ look, turn }) => (
        <circle
          key={turn}
          data-look={look}
          cx="8"
          cy="8"
          r="6"
          transform={`rotate(${turn} 8 8)`}
          strokeDasharray={`${part - free} ${AROUND}`}
        />
      ))}
    </svg>
  );
}

/** Those that count, each by how it stands; what was not read may yet stand in any way. */
const counted = ({ list, unread = 0 }: ShownChecks): CheckLook[] => [
  ...list.filter(({ skipped }) => skipped !== true).map(({ look }) => look),
  ...Array.from({ length: unread }, () => "wait" as const),
];

/** The ring and the count, in the colour of the worst check. */
function Tally({ looks }: { readonly looks: readonly CheckLook[] }) {
  const passed = looks.filter((look) => look === "ok").length;
  return (
    <span
      className="ofs-pull-tally"
      data-look={LOOKS.find((look) => looks.includes(look))}
    >
      <Ring looks={looks} />
      <span>
        {passed}/{looks.length}
        <span className="kit-spoken"> checks passed</span>
      </span>
    </span>
  );
}

/** The ring and the count by themselves, on a line that opens to the checks; none where none count. */
export function ChecksCount({ checks }: { readonly checks: ShownChecks }) {
  const looks = counted(checks);
  return looks.length === 0 ? null : <Tally looks={looks} />;
}

/** How long the pointer rests on a mark before it says more, in thousandths of a second. */
const REST = 200;
/** How far one press of an arrow key moves a list that is longer than the window. */
const STEP = 48;
/** What a card keeps from the edge of the window. */
const EDGE = 8;

/** What is pointed at, and its card, which is drawn over the page so that no list cuts it. */
function WithCard(props: {
  readonly trigger: ReactElement;
  readonly look: "pull" | "checks";
  /** A press leaves it shown: showing it is all the trigger does. */
  readonly stays: boolean;
  /** Keeps it shown, for the workbench. */
  readonly open: boolean;
  readonly children: ReactNode;
}) {
  const { trigger, look, stays, open, children } = props;
  const [shown, setShown] = useState(false);
  const id = useId();
  const card = useRef<HTMLDivElement>(null);
  const visible = open || shown;
  // One that is kept shown is drawn in its place, so that several of them scroll with the page.
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const scroll = (event: KeyboardEvent) => {
    const drawn = card.current;
    const way = { ArrowDown: STEP, ArrowUp: -STEP }[event.key];
    if (way === undefined || drawn === null) return;
    if (drawn.scrollHeight <= drawn.clientHeight) return;
    event.preventDefault();
    drawn.scrollTop += way;
  };
  return (
    <Base.Root open={visible} onOpenChange={setShown}>
      <Base.Trigger
        render={trigger}
        delay={REST}
        closeOnClick={!stays}
        onClick={stays ? () => setShown(true) : undefined}
        onKeyDown={scroll}
        aria-describedby={visible ? id : undefined}
      />
      {open && <span ref={setPlace} className="ofs-pull-kept" />}
      <Base.Portal container={open ? place : undefined}>
        <Base.Positioner
          className="kit-place"
          positionMethod={open ? "absolute" : "fixed"}
          side="bottom"
          align="start"
          collisionPadding={EDGE}
          {...(open && { collisionAvoidance: { side: "none" } })}
        >
          <Base.Popup
            ref={card}
            id={id}
            role="tooltip"
            className="kit-popup ofs-pull-pop"
            data-look={look}
          >
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

const Size = ({ size }: { readonly size: NonNullable<ShownPull["size"]> }) => (
  <>
    <span className="ofs-pull-pop-added">
      +{numberText(size.added)}
      <span className="kit-spoken"> lines added</span>
    </span>{" "}
    <span className="ofs-pull-pop-removed">
      −{numberText(size.removed)}
      <span className="kit-spoken"> lines removed</span>
    </span>{" "}
    <span>
      {numberText(size.files)} {size.files === 1 ? "file" : "files"}
    </span>{" "}
  </>
);

function PullWords({ pull }: { readonly pull: ShownPull }) {
  const { number, state, title, head, base, size, checks, age } = pull;
  const looks = checks === undefined ? [] : counted(checks);
  return (
    <>
      <span className="ofs-pull-pop-head">
        <PullSign state={state} />
        <b>{STATES[state]}</b> <span>#{number}</span>{" "}
        {looks.length > 0 && <Tally looks={looks} />}
      </span>{" "}
      {title !== undefined && title.trim() !== "" && (
        <span className="ofs-pull-pop-title">{title} </span>
      )}
      {(head ?? base) !== undefined && (
        <span className="ofs-pull-pop-way">
          {head !== undefined && <code>{head}</code>}{" "}
          {base !== undefined && (
            <span>
              <span aria-hidden="true">→ </span>
              <span className="kit-spoken">into </span>
              {base}
            </span>
          )}{" "}
        </span>
      )}
      {(size !== undefined || age !== undefined) && (
        <span className="ofs-pull-pop-size">
          {size !== undefined && <Size size={size} />}
          {age !== undefined && <span className="ofs-pull-pop-age">{age}</span>}
        </span>
      )}
    </>
  );
}

/** The mark with the number: the way to the pull request, where its address is known. */
export function PullMark(props: {
  readonly pull: ShownPull;
  /** Keeps its card shown, for the workbench. */
  readonly open?: boolean;
}) {
  const { pull, open = false } = props;
  const { number, state, url } = pull;
  const address =
    url === undefined ? undefined : addressOf({ kind: "outside", url });
  const name = `Pull request ${number}, ${STATES[state]}`;
  const drawn = (
    <>
      <PullSign state={state} />
      <span>#{number}</span>
    </>
  );
  return (
    <WithCard
      look="pull"
      stays={address === undefined}
      open={open}
      trigger={
        address === undefined ? (
          <button type="button" className="ofs-pull-named" aria-label={name}>
            {drawn}
          </button>
        ) : (
          <a
            className="ofs-pull-named"
            href={address}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${name} (opens in a new tab)`}
          >
            {drawn}
          </a>
        )
      }
    >
      <PullWords pull={pull} />
    </WithCard>
  );
}

const CHECK_MARKS = {
  fail: <RecordIcon name="cross" />,
  run: <span className="ofs-pull-mark-live kit-live" data-state="run" />,
  none: <RecordIcon name="minus" />,
  wait: <RecordIcon name="clock" />,
  ok: <RecordIcon name="done" />,
} satisfies Record<CheckLook, ReactNode>;

/** The checks: a ring and a count of one size, however many there are, and a card that lists them. */
export function PullTally(props: {
  readonly checks: ShownChecks;
  readonly open?: boolean;
}) {
  const { checks, open = false } = props;
  const { list, unread = 0 } = checks;
  const looks = counted(checks);
  // Nothing was to run, so there is nothing to count.
  if (looks.length === 0) return null;
  return (
    <WithCard
      look="checks"
      stays
      open={open}
      trigger={
        <button type="button" className="ofs-pull-named ofs-pull-count">
          <Tally looks={looks} />
        </button>
      }
    >
      {list.map(({ id, name, look, word, time }) => (
        <span key={id} className="ofs-pull-pop-check" data-look={look}>
          <span className="ofs-pull-pop-mark" aria-hidden="true">
            {CHECK_MARKS[look]}
          </span>
          <code>{name}</code>
          <span className="kit-spoken"> {word} </span>
          <span>{time}</span>{" "}
        </span>
      ))}
      {unread > 0 && (
        <span className="ofs-pull-pop-more">
          {numberText(unread)}
          {list.length > 0 && " more"} not read
        </span>
      )}
    </WithCard>
  );
}

/** Both, side by side, as a list names a pull request. */
export const PullNamed = ({ pull }: { readonly pull: ShownPull }) => (
  <span className="ofs-pull-both">
    <PullMark pull={pull} />
    {pull.checks !== undefined && <PullTally checks={pull.checks} />}
  </span>
);
